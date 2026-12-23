import { NextRequest } from 'next/server';
import { authenticate, originBlocked, publicBaseUrl, withCookies } from '../../../../lib/adminAuth';
import { jsonObject } from '../../../../lib/jsonBody';
import { addStudents, inviteStudent, listStudents, removeStudent, sendStudentAccess, setStudentStatus } from '../../../../lib/students';
import { listOrgApplicationStatuses } from '../../../../lib/applications';
import { periodDays, readActivity, summarize, type ActivityRow } from '../../../../lib/studentActivity';
import { directReview, idleNudge } from '../../../../lib/studentRetention';
import { applicationFunnel } from '../../../../lib/studentMetrics';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Alumnas desde el panel: cualquier operador lista, invita y pausa/reactiva (reversible); solo el propietario da de baja.
async function gate(request: NextRequest, write: boolean, ownerOnly = false) {
  if (write && originBlocked(request)) return { error: Response.json({ detail: 'Origen no permitido' }, { status: 403 }) };
  const auth = await authenticate(request);
  if (!auth.ok) return { error: Response.json({ detail: auth.detail }, { status: auth.status }) };
  if (ownerOnly && auth.admin.role !== 'owner') return { error: Response.json({ detail: 'Solo el propietario puede dar de baja a una alumna.' }, { status: 403 }) };
  return { auth };
}
const reply = (auth: { setCookies: string[] }, body: unknown, status = 200) => withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);

export async function GET(request: NextRequest) {
  const { auth, error } = await gate(request, false);
  if (error) return error;
  const studentPage = await listStudents();
  if (!studentPage) return Response.json({ detail: 'No se pudo leer la lista de alumnas.' }, { status: 503 });
  const students = studentPage.rows;
  // La lista de acceso se sirve aunque la actividad no se pueda leer: entonces se declara `activity_available: false`
  // (sin totales, que serían ceros falsos) en vez de tumbar el panel.
  const days = periodDays(request.nextUrl.searchParams.get('days'));
  const now = new Date();
  const read = await readActivity({ sinceIso: new Date(now.getTime() - days * 86_400_000).toISOString() });
  if (!read) return reply(auth!, { students, students_truncated: studentPage.truncated, days, activity_available: false, activity: [], totals: null, truncated: false });
  // Candidaturas por alumna (solo `user_id` y `status`). Si no se leen, `applications_available: false` y `apps: null`
  // (no ceros). La lectura va por PÁGINAS: PostgREST corta en `db-max-rows` y el recuento salía corto sin avisar.
  const appPage = await listOrgApplicationStatuses();
  const appRows = appPage?.rows ?? null;
  const statusesByUser = new Map<string, string[]>();
  for (const row of appRows ?? []) statusesByUser.set(row.user_id, [...(statusesByUser.get(row.user_id) ?? []), row.status]);
  const byStudent = new Map<string, ActivityRow[]>();
  for (const row of read.rows) if (row.student_id) byStudent.set(row.student_id, [...(byStudent.get(row.student_id) ?? []), row]);
  // Una alumna con candidaturas pero sin actividad en el periodo también aparece (si no, sus candidaturas no se verían).
  const activity = students.filter(student => byStudent.has(student.id) || (student.user_id && statusesByUser.has(student.user_id))).map(student => {
    const rows = byStudent.get(student.id) ?? [];
    const summary = summarize(rows, days, now);
    const { level, idleDays } = idleNudge(rows, now);
    const funnel = appRows ? applicationFunnel(student.user_id ? statusesByUser.get(student.user_id) ?? [] : []) : null;
    return { student: { id: student.id, email: student.email, status: student.status }, summary: { sessions: summary.sessions, last_seen: summary.last_seen, practice: summary.practice, training: summary.training, streak: summary.streak, idle: { level, idleDays }, review: directReview(rows).eligible, apps: funnel ? { sent: funnel.sent, responded: funnel.responded } : null } };
  });
  const sevenDaysAgo = now.getTime() - 7 * 86_400_000;
  const entered7 = new Set(read.rows.filter(row => row.kind === 'session' && new Date(row.created_at).getTime() >= sevenDaysAgo).map(row => row.student_id)).size;
  const totals = { entered7, active: students.filter(student => byStudent.has(student.id)).length, practices: activity.reduce((n, a) => n + a.summary.practice.count, 0), exams_passed: activity.filter(a => a.summary.training.examPassed).length };
  return reply(auth!, { students, students_truncated: studentPage.truncated, days, activity_available: true, applications_available: appRows !== null, applications_truncated: appPage?.truncated ?? null, activity, totals, truncated: read.truncated });
}
export async function POST(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const body = await jsonObject(request) as { email?: unknown; emails?: unknown; action?: unknown; id?: unknown };
  // «Enviar acceso» a una alumna que ya está en la lista (crea el usuario de Auth si falta y manda el enlace).
  if (body.action === 'send_access') {
    if (typeof body.id !== 'string') return Response.json({ detail: 'Falta la alumna.' }, { status: 422 });
    const out = await sendStudentAccess(body.id, `${publicBaseUrl(request)}/alumna/reset`);
    if (out.missing) return Response.json({ detail: out.detail }, { status: 404 });
    if (out.paused) return Response.json({ detail: out.detail }, { status: 409 });
    return reply(auth!, { ok: out.ok, email_sent: out.ok, detail: out.detail }, out.ok ? 200 : 502);
  }
  // Alta por lotes: solo crea los accesos (no envía correos; cada alumna puede pedir su enlace o el panel lo manda).
  if (Array.isArray(body.emails)) {
    const out = await addStudents(body.emails, auth!.admin.email);
    if (!out.ok) {
      const status = out.detail === 'No hay emails válidos.' ? 422 : 503;
      return Response.json({ detail: out.detail, ...out }, { status });
    }
    return reply(auth!, { ok: true, added: out.added, duplicates: out.duplicates, invalid: out.invalid }, 201);
  }
  const out = await inviteStudent(body.email, auth!.admin.email, `${publicBaseUrl(request)}/alumna/reset`);
  return out.ok ? reply(auth!, { ok: true, email_sent: out.emailSent === true }, 201) : Response.json({ detail: out.detail }, { status: out.detail?.includes('no válido') ? 422 : 409 });
}
export async function PATCH(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const body = await jsonObject(request) as { id?: unknown; status?: unknown };
  return typeof body.id === 'string' && typeof body.status === 'string' && await setStudentStatus(body.id, body.status) ? reply(auth!, { ok: true }) : Response.json({ detail: 'Alumna o estado no válidos.' }, { status: 422 });
}
export async function DELETE(request: NextRequest) {
  const { auth, error } = await gate(request, true, true);
  if (error) return error;
  const id = request.nextUrl.searchParams.get('id') ?? '';
  return await removeStudent(id) ? reply(auth!, { ok: true }) : Response.json({ detail: 'No se pudo dar de baja.' }, { status: 503 });
}
