import { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { getReminderPref, setReminderPref } from '../../../../lib/emailFlowStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Preferencia de recordatorios de práctica de la alumna logueada. El user_id sale SIEMPRE de la sesión.
export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ preview: true, opted_in: false, at: null }, 200, gate.preview.setCookies);
  const auth = gate.auth;
  const pref = await getReminderPref(auth.student.user_id);
  if (!pref) return Response.json({ detail: 'No se pudo leer tu preferencia de recordatorios.' }, { status: 503 });
  return noStoreJson({ opted_in: pref.opted_in, at: pref.at }, 200, auth.setCookies);
}

export async function POST(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const body = await request.json().catch(() => null) as { enabled?: unknown } | null;
  if (!body || typeof body.enabled !== 'boolean') return Response.json({ detail: 'Indica si quieres recibir recordatorios.' }, { status: 422 });
  const pref = await setReminderPref(gate.auth.student.user_id, body.enabled);
  if (!pref) return Response.json({ detail: 'No se pudo guardar tu preferencia. Inténtalo de nuevo en unos minutos.' }, { status: 503 });
  return noStoreJson({ ok: true, opted_in: pref.opted_in, at: pref.at }, 200, gate.auth.setCookies);
}
