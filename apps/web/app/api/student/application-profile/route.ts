import { NextRequest } from 'next/server';
import { noStoreJson, studentGate, type StudentAuthOk } from '../../../../lib/studentAuth';
import { AUTOFILL_CONSENT_VERSION, ANSWER_KEYS, CONTRACTS, LEVELS, WORK_AUTH, completeness, eraseAppProfile, getAppProfile, saveAppField, saveAppProfile, sanitizeAppProfile, type AppProfile, type SaveResult } from '../../../../lib/applicationProfile';
import { refreshDrafts } from '../../../../lib/applications';
import { jsonObject } from '../../../../lib/jsonBody';
import { getProfile } from '../../../../lib/students';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Formulario base de la alumna logueada. El user_id sale SIEMPRE de la sesión (nunca del cuerpo ni de la URL).
const options = { work_authorization: WORK_AUTH, levels: LEVELS, contracts: CONTRACTS, answers: ANSWER_KEYS };

export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ preview: true, profile: null, completeness: completeness(null, null), base_consent: false, autofill_consent_version: AUTOFILL_CONSENT_VERSION, options }, 200, gate.preview.setCookies);
  const uid = gate.auth.student.user_id;
  const [profile, base] = await Promise.all([getAppProfile(uid), getProfile(uid)]);
  return noStoreJson({ profile, completeness: completeness(profile, base?.video_url ?? null), base_consent: Boolean(base?.consent_at), autofill_consent_version: AUTOFILL_CONSENT_VERSION, options }, 200, gate.auth.setCookies);
}

async function saved(auth: StudentAuthOk, before: AppProfile | null, out: SaveResult) {
  if (!out.ok) return Response.json({ detail: out.detail }, { status: out.status });
  const uid = auth.student.user_id;
  const [base, drafts] = await Promise.all([getProfile(uid), refreshDrafts(uid, before, out.profile).catch(() => 0)]);
  return noStoreJson({ ok: true, profile: out.profile, completeness: completeness(out.profile, base?.video_url ?? null), drafts_updated: drafts }, 200, auth.setCookies);
}

export async function PUT(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const uid = gate.auth.student.user_id, before = await getAppProfile(uid);
  return saved(gate.auth, before, await saveAppProfile(uid, sanitizeAppProfile(await request.json().catch(() => null))));
}

// Un solo dato: { key, value }.
export async function PATCH(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const uid = gate.auth.student.user_id, body = await jsonObject(request) as { key?: unknown; value?: unknown };
  const before = await getAppProfile(uid);
  return saved(gate.auth, before, await saveAppField(uid, body.key, body.value));
}

export async function DELETE(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  return await eraseAppProfile(gate.auth.student.user_id) ? noStoreJson({ ok: true }, 200, gate.auth.setCookies) : Response.json({ detail: 'No se pudo borrar el formulario.' }, { status: 503 });
}
