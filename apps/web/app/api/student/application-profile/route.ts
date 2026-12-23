import type { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { AUTOFILL_CONSENT_VERSION, ANSWER_KEYS, CONTRACTS, LEVELS, WORK_AUTH, completeness, eraseAppProfile, getAppProfile, saveAppProfile, sanitizeAppProfile } from '../../../../lib/applicationProfile';
import { getProfile } from '../../../../lib/students';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Formulario base de la alumna logueada. El user_id sale SIEMPRE de la sesión (nunca del cuerpo ni de la URL).
const options = { work_authorization: WORK_AUTH, levels: LEVELS, contracts: CONTRACTS, answers: ANSWER_KEYS };

export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ preview: true, profile: null, completeness: completeness(null, null), base_consent: false, autofill_consent_version: AUTOFILL_CONSENT_VERSION, options });
  const uid = gate.auth.student.user_id;
  const [profile, base] = await Promise.all([getAppProfile(uid), getProfile(uid)]);
  return noStoreJson({ profile, completeness: completeness(profile, base?.video_url ?? null), base_consent: Boolean(base?.consent_at), autofill_consent_version: AUTOFILL_CONSENT_VERSION, options }, 200, gate.auth.setCookies);
}

export async function PUT(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const uid = gate.auth.student.user_id;
  const out = await saveAppProfile(uid, sanitizeAppProfile(await request.json().catch(() => null)));
  if (!out.ok) return Response.json({ detail: out.detail }, { status: out.status });
  const base = await getProfile(uid);
  return noStoreJson({ ok: true, profile: out.profile, completeness: completeness(out.profile, base?.video_url ?? null) }, 200, gate.auth.setCookies);
}

export async function DELETE(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  return await eraseAppProfile(gate.auth.student.user_id) ? noStoreJson({ ok: true }, 200, gate.auth.setCookies) : Response.json({ detail: 'No se pudo borrar el formulario.' }, { status: 503 });
}
