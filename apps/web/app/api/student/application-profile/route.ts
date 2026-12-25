import { NextRequest } from 'next/server';
import { originBlocked, withCookies } from '../../../../lib/adminAuth';
import { authenticateStudent } from '../../../../lib/studentAuth';
import { AUTOFILL_CONSENT_VERSION, ANSWER_KEYS, CONTRACTS, LEVELS, WORK_AUTH, completeness, eraseAppProfile, getAppProfile, saveAppField, saveAppProfile, sanitizeAppProfile, type AppProfile, type SaveResult } from '../../../../lib/applicationProfile';
import { refreshDrafts } from '../../../../lib/applications';
import { jsonObject } from '../../../../lib/jsonBody';
import { getProfile } from '../../../../lib/students';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Formulario base de la alumna logueada. El user_id sale SIEMPRE de la sesión (nunca del cuerpo ni de la URL).
async function gate(request: NextRequest, write: boolean) {
  if (write && originBlocked(request)) return { error: Response.json({ detail: 'Origen no permitido' }, { status: 403 }) };
  const auth = await authenticateStudent(request);
  if (!auth.ok) return { error: Response.json({ detail: auth.detail }, { status: auth.status }) };
  return { auth };
}
const reply = (auth: { setCookies: string[] }, body: unknown, status = 200) => withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
const options = { work_authorization: WORK_AUTH, levels: LEVELS, contracts: CONTRACTS, answers: ANSWER_KEYS };

export async function GET(request: NextRequest) {
  const { auth, error } = await gate(request, false);
  if (error) return error;
  const [profile, base] = await Promise.all([getAppProfile(auth!.student.user_id), getProfile(auth!.student.user_id)]);
  return reply(auth!, { profile, completeness: completeness(profile, base?.video_url ?? null), base_consent: Boolean(base?.consent_at), autofill_consent_version: AUTOFILL_CONSENT_VERSION, options });
}

async function saved(auth: { student: { user_id: string }; setCookies: string[] }, before: AppProfile | null, out: SaveResult) {
  if (!out.ok) return Response.json({ detail: out.detail }, { status: out.status });
  const uid = auth.student.user_id;
  const [base, drafts] = await Promise.all([getProfile(uid), refreshDrafts(uid, before, out.profile).catch(() => 0)]);
  return reply(auth, { ok: true, profile: out.profile, completeness: completeness(out.profile, base?.video_url ?? null), drafts_updated: drafts });
}

export async function PUT(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const uid = auth!.student.user_id, before = await getAppProfile(uid);
  return saved(auth!, before, await saveAppProfile(uid, sanitizeAppProfile(await request.json().catch(() => null))));
}

// Un solo dato: { key, value }.
export async function PATCH(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const uid = auth!.student.user_id, body = await jsonObject(request) as { key?: unknown; value?: unknown };
  const before = await getAppProfile(uid);
  return saved(auth!, before, await saveAppField(uid, body.key, body.value));
}

export async function DELETE(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  return await eraseAppProfile(auth!.student.user_id) ? reply(auth!, { ok: true }) : Response.json({ detail: 'No se pudo borrar el formulario.' }, { status: 503 });
}
