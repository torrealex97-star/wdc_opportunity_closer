import { NextRequest } from 'next/server';
import { withCookies } from '../../../../../lib/adminAuth';
import { authenticateStudent, operatorPreview, previewReadOnly } from '../../../../../lib/studentAuth';
import { studentByEmail } from '../../../../../lib/students';
import { ORG } from '../../../../../lib/external';
import { serviceRest } from '../../../../../lib/supabaseAuth';
import { VOICE_CONSENT_VERSION, consentIsValid, readVoiceConsent } from '../../../../../lib/voice';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Consentimiento PROPIO de voz (ADR-015): la alumna lo da con su casilla (no se marca por ella) y lo retira cuando quiera.
// POST acepta la versión vigente del texto; DELETE lo retira (queda `revoked_at`, el historial no se borra).
async function who(request: NextRequest) {
  const auth = await authenticateStudent(request);
  if (!auth.ok) {
    if (auth.status === 401) {
      const preview = await operatorPreview(request);
      if (preview) return { preview };
    }
    return { error: Response.json({ detail: auth.detail }, { status: auth.status }) };
  }
  const row = await studentByEmail(auth.student.email);
  if (!row) return { error: withCookies(Response.json({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, { status: 403 }), auth.setCookies) };
  return { auth, id: row.id };
}
const reply = (auth: { setCookies: string[] }, body: unknown, status = 200) => withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);

export async function POST(request: NextRequest) {
  const w = await who(request); if ('error' in w) return w.error; if ('preview' in w) return previewReadOnly();
  const r = await serviceRest('student_voice_consent?on_conflict=org_id,student_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ org_id: ORG, student_id: w.id, version: VOICE_CONSENT_VERSION, accepted_at: new Date().toISOString(), revoked_at: null }),
  }).catch(() => null);
  return r?.ok ? reply(w.auth, { ok: true, version: VOICE_CONSENT_VERSION }) : reply(w.auth, { detail: 'No se pudo guardar tu consentimiento. Inténtalo de nuevo.' }, 503);
}

export async function DELETE(request: NextRequest) {
  const w = await who(request); if ('error' in w) return w.error; if ('preview' in w) return previewReadOnly();
  const r = await serviceRest(`student_voice_consent?org_id=eq.${ORG}&student_id=eq.${w.id}`, {
    method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ revoked_at: new Date().toISOString() }),
  }).catch(() => null);
  return r?.ok ? reply(w.auth, { ok: true }) : reply(w.auth, { detail: 'No se pudo retirar el consentimiento. Inténtalo de nuevo.' }, 503);
}

export async function GET(request: NextRequest) {
  const w = await who(request); if ('error' in w) return w.error;
  if ('preview' in w) return Response.json({ preview: true, accepted: false, version: VOICE_CONSENT_VERSION }, { headers: { 'Cache-Control': 'no-store' } });
  const row = await readVoiceConsent(w.id);
  return row === null ? reply(w.auth, { detail: 'No se pudo leer tu consentimiento.' }, 503) : reply(w.auth, { accepted: consentIsValid(row), version: VOICE_CONSENT_VERSION });
}
