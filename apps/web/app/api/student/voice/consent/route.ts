import type { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../../lib/studentAuth';
import { studentByEmail } from '../../../../../lib/students';
import { ORG } from '../../../../../lib/external';
import { serviceRest } from '../../../../../lib/supabaseAuth';
import { VOICE_CONSENT_VERSION, consentIsValid, readVoiceConsent } from '../../../../../lib/voice';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Consentimiento PROPIO de voz (ADR-015): la alumna lo da con su casilla (no se marca por ella) y lo retira cuando quiera.
// POST acepta la versión vigente del texto; DELETE lo retira (queda `revoked_at`, el historial no se borra).
export async function POST(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const row = await studentByEmail(gate.auth.student.email);
  if (!row) return noStoreJson({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403, gate.auth.setCookies);
  const r = await serviceRest('student_voice_consent?on_conflict=org_id,student_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ org_id: ORG, student_id: row.id, version: VOICE_CONSENT_VERSION, accepted_at: new Date().toISOString(), revoked_at: null }),
  }).catch(() => null);
  return r?.ok ? noStoreJson({ ok: true, version: VOICE_CONSENT_VERSION }, 200, gate.auth.setCookies)
    : noStoreJson({ detail: 'No se pudo guardar tu consentimiento. Inténtalo de nuevo.' }, 503, gate.auth.setCookies);
}

export async function DELETE(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const row = await studentByEmail(gate.auth.student.email);
  if (!row) return noStoreJson({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403, gate.auth.setCookies);
  const r = await serviceRest(`student_voice_consent?org_id=eq.${ORG}&student_id=eq.${row.id}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ revoked_at: new Date().toISOString() }),
  }).catch(() => null);
  return r?.ok ? noStoreJson({ ok: true }, 200, gate.auth.setCookies)
    : noStoreJson({ detail: 'No se pudo retirar el consentimiento. Inténtalo de nuevo.' }, 503, gate.auth.setCookies);
}

export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ preview: true, accepted: false, version: VOICE_CONSENT_VERSION }, 200, gate.preview.setCookies);
  const row = await studentByEmail(gate.auth.student.email);
  if (!row) return noStoreJson({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403, gate.auth.setCookies);
  const consent = await readVoiceConsent(row.id);
  return consent === null ? noStoreJson({ detail: 'No se pudo leer tu consentimiento.' }, 503, gate.auth.setCookies)
    : noStoreJson({ accepted: consentIsValid(consent), version: VOICE_CONSENT_VERSION }, 200, gate.auth.setCookies);
}
