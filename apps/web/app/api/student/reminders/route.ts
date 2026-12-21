import { NextRequest } from 'next/server';
import { originBlocked, withCookies } from '../../../../lib/adminAuth';
import { authenticateStudent, operatorPreview, previewReadOnly } from '../../../../lib/studentAuth';
import { getReminderPref, setReminderPref } from '../../../../lib/emailFlowStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Preferencia de recordatorios de práctica de la alumna logueada. El user_id sale SIEMPRE de la sesión.
async function gate(request: NextRequest, write: boolean) {
  if (write && originBlocked(request)) return { error: Response.json({ detail: 'Origen no permitido' }, { status: 403 }) };
  const auth = await authenticateStudent(request);
  if (!auth.ok) {
    if (auth.status === 401) {
      const preview = await operatorPreview(request);
      if (preview) return write ? { error: previewReadOnly() } : { preview };
    }
    return { error: Response.json({ detail: auth.detail }, { status: auth.status }) };
  }
  return { auth };
}
const reply = (auth: { setCookies: string[] }, body: unknown, status = 200) =>
  withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);

export async function GET(request: NextRequest) {
  const { auth, error, preview } = await gate(request, false);
  if (error) return error;
  if (preview) return Response.json({ preview: true, opted_in: false, at: null }, { headers: { 'Cache-Control': 'no-store' } });
  const pref = await getReminderPref(auth!.student.user_id);
  if (!pref) return Response.json({ detail: 'No se pudo leer tu preferencia de recordatorios.' }, { status: 503 });
  return reply(auth!, { opted_in: pref.opted_in, at: pref.at });
}

export async function POST(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const body = await request.json().catch(() => null) as { enabled?: unknown } | null;
  if (!body || typeof body.enabled !== 'boolean') return Response.json({ detail: 'Indica si quieres recibir recordatorios.' }, { status: 422 });
  const pref = await setReminderPref(auth!.student.user_id, body.enabled);
  if (!pref) return Response.json({ detail: 'No se pudo guardar tu preferencia. Inténtalo de nuevo en unos minutos.' }, { status: 503 });
  return reply(auth!, { ok: true, opted_in: pref.opted_in, at: pref.at });
}
