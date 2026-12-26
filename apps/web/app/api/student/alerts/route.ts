import { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { ALERTS_CONSENT_TEXT } from '../../../../lib/legal';
import { ALERTS_CONSENT_VERSION, ALERT_CAP_PER_DAY } from '../../../../lib/studentAlerts';
import { getPrefs, setOptIn } from '../../../../lib/studentAlertsStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Consentimiento de avisos de la alumna logueada (casilla propia y revocable). El user_id sale SIEMPRE de la sesión.
const info = { consent_text: ALERTS_CONSENT_TEXT, version: ALERTS_CONSENT_VERSION, cap_per_day: ALERT_CAP_PER_DAY };

export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ ...info, preview: true, opted_in: false, at: null }, 200, gate.preview.setCookies);
  const prefs = await getPrefs(gate.auth.student.user_id);
  return noStoreJson(prefs ? { ...info, opted_in: prefs.opted_in, at: prefs.at } : { ...info, opted_in: null, at: null, error: 'No pudimos leer tu preferencia de avisos. Inténtalo de nuevo en unos minutos.' }, 200, gate.auth.setCookies);
}

export async function PUT(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const auth = gate.auth;
  const body = await request.json().catch(() => null) as { opt_in?: unknown } | null;
  if (typeof body?.opt_in !== 'boolean') return noStoreJson({ detail: 'Indica si quieres recibir avisos (opt_in: true o false).' }, 422);
  const saved = await setOptIn(auth.student.user_id, body.opt_in);
  if (!saved) return noStoreJson({ detail: 'No pudimos guardar tu preferencia. Inténtalo de nuevo en unos minutos.' }, 503);
  return noStoreJson({ ok: true, ...info, opted_in: saved.opted_in, at: saved.at }, 200, auth.setCookies);
}
