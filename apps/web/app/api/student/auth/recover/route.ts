import { NextRequest } from 'next/server';
import { originBlocked, publicBaseUrl } from '../../../../../lib/adminAuth';
import { jsonObject } from '../../../../../lib/jsonBody';
import { sendStudentAccessEmail } from '../../../../../lib/email';
import { createLoginLimiter, loginIp } from '../../../../../lib/loginLimit';
import { studentSessionAvailable } from '../../../../../lib/studentAuth';
import { normalizeEmail } from '../../../../../lib/supabaseAuth';
import { studentByEmail } from '../../../../../lib/students';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// «Olvidé mi contraseña»: respuesta idéntica exista o no la alumna; el correo solo sale para alumnas de la lista no pausadas.
// Se manda con la plantilla editable del panel (Resend) y un enlace firmado por Supabase Auth; si no hay clave de
// Resend, la función de envío cae al correo propio de Supabase para no dejar a nadie fuera.
// Limitador en memoria por origen y email: evita bombardear correos con la misma cuenta sin revelar nada.
const limiter = createLoginLimiter();
const MESSAGE = 'Si el email tiene acceso, recibirás un enlace para crear una contraseña nueva.';

export async function POST(request: NextRequest) {
  if (originBlocked(request)) return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  if (!studentSessionAvailable()) return Response.json({ detail: 'El acceso de alumnas no está configurado en este despliegue.' }, { status: 503 });
  const body = await jsonObject(request) as { email?: unknown };
  const email = normalizeEmail(body.email);
  const row = email ? await studentByEmail(email) : null;
  if (email && row && row.status !== 'paused') {
    const ip = loginIp(request.headers);
    if (limiter.blockedFor(ip, email) === null) {
      limiter.fail(ip, email);
      await sendStudentAccessEmail({ email, purpose: 'recovery', redirectTo: `${publicBaseUrl(request)}/alumna/reset` }).catch(() => null);
    }
  }
  return Response.json({ ok: true, message: MESSAGE });
}
