import { NextRequest } from 'next/server';
import { createLoginLimiter, loginIp, tooManyAttempts } from '../../../../lib/loginLimit';
import { originBlocked, withCookies } from '../../../../lib/adminAuth';
import { sendWelcomeEmail } from '../../../../lib/email';
import { authenticateStudent, clearStudentCookies, operatorPreview, STUDENT_ACCESS, studentCookies, studentSessionAvailable } from '../../../../lib/studentAuth';
import { normalizeEmail, passwordLogin, signOut } from '../../../../lib/supabaseAuth';
import { linkStudent, studentByEmail } from '../../../../lib/students';
import { recordActivity } from '../../../../lib/studentActivity';
import { getReminderPref } from '../../../../lib/emailFlowStore';
import { quoteSeedFor } from '../../../../lib/dailyQuote';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const noStore = { 'Cache-Control': 'no-store' };

const previewSession = (preview: { email: string }) => ({
  configured: true, authenticated: true, preview: true, email: preview.email,
  quoteSeed: quoteSeedFor(`preview:${preview.email}`), reminder_opted_in: false, reminder_prefs_available: true,
});

export async function GET(request: NextRequest) {
  // Vista previa del panel: sin sesión de alumna, un operador válido ve el portal como una alumna nueva.
  if (!studentSessionAvailable()) {
    const preview = await operatorPreview(request);
    if (preview) return Response.json(previewSession(preview), { headers: noStore });
    return Response.json({ configured: false, authenticated: false }, { headers: noStore });
  }
  const auth = await authenticateStudent(request);
  if (!auth.ok && auth.status === 401) {
    const preview = await operatorPreview(request);
    if (preview) return Response.json(previewSession(preview), { headers: noStore });
  }
  const pref = auth.ok ? await getReminderPref(auth.student.user_id).catch(() => null) : null;
  // `quoteSeed` es la semilla de la frase diaria derivada de la cuenta: permite que la misma alumna vea
  // la misma frase en cualquier navegador sin enviar su identificador. Sin sesión se omite y la vista usa la fija.
  return withCookies(Response.json(auth.ok
    ? { configured: true, authenticated: true, email: auth.student.email, quoteSeed: quoteSeedFor(auth.student.user_id), reminder_opted_in: pref?.opted_in ?? false, reminder_prefs_available: pref !== null }
    : { configured: true, authenticated: false }, { headers: noStore }), auth.ok ? auth.setCookies : []);
}

// Login con email y contraseña. Mensaje único ante cualquier fallo de credenciales.
// Intentos fallidos por origen (en memoria de la instancia, best-effort): ver lib/loginLimit.ts.
const limiter = createLoginLimiter();

export async function POST(request: NextRequest) {
  if (originBlocked(request)) return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  if (!studentSessionAvailable()) return Response.json({ detail: 'El acceso de alumnas no está configurado en este despliegue.' }, { status: 503 });
  const body = await request.json().catch(() => ({})) as { email?: unknown; password?: unknown };
  const email = normalizeEmail(body.email), password = typeof body.password === 'string' ? body.password : '';
  const invalid = Response.json({ detail: 'Email o contraseña incorrectos.' }, { status: 401 });
  if (!email || !password || password.length > 200) return invalid;
  const ip = loginIp(request.headers), wait = limiter.blockedFor(ip, email);
  if (wait !== null) return tooManyAttempts(wait);
  const session = await passwordLogin(email, password);
  if (!session) { limiter.fail(ip, email); return invalid; }
  limiter.succeed(ip, email);
  const row = await studentByEmail(session.user.email);
  if (!row || row.status === 'paused') return Response.json({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, { status: 403 });
  const firstAccess = row.status === 'invited';
  await linkStudent(row, session.user.id).catch(() => undefined);
  // La entrada cuenta como actividad; si la tabla aún no existe el login no se rompe.
  await recordActivity(row.id, { kind: 'session', ref: null, score: null, detail: {} }).catch(() => false);
  // Bienvenida solo en la primera entrada y solo si hay clave de Resend: un fallo aquí nunca impide entrar.
  if (firstAccess) await sendWelcomeEmail(session.user.email).catch(() => undefined);
  return withCookies(Response.json({ authenticated: true, email: session.user.email }), studentCookies(session.tokens));
}

export async function DELETE(request: NextRequest) {
  if (originBlocked(request)) return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  const access = request.cookies.get(STUDENT_ACCESS)?.value;
  if (access) await signOut(access);
  return withCookies(Response.json({ authenticated: false }), clearStudentCookies());
}
