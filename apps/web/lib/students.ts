import { ORG, scrub } from './external';
import { ensureAuthUser, findAuthUserId, normalizeEmail, pagedRest, serviceAuth, serviceRest, type PagedRows } from './supabaseAuth';
import { sendStudentAccessEmail } from './email';
import { ROLE_LABELS } from './vocabulary';

// Alumnas: acceso solo por invitación (tabla `students`, igual que `admin_users` para el panel). Aquí viven la lista,
// la invitación y el perfil. Todo acceso a datos va por la service role Y filtrado por user_id/org (la RLS de BD es la
// segunda barrera). Los VÍDEOS no se guardan: solo el enlace a su propio Drive (`video_url`).
export type StudentStatus = 'invited' | 'active' | 'paused';
export type StudentRow = { id: string; email: string; user_id: string | null; status: StudentStatus; invited_by: string | null; created_at: string };
const json = async (r: Response) => r.json().catch(() => null);

export async function studentByEmail(email: string): Promise<StudentRow | null> {
  const r = await serviceRest(`students?org_id=eq.${ORG}&email=eq.${encodeURIComponent(email)}&select=id,email,user_id,status,invited_by,created_at&limit=1`);
  const rows = r.ok ? await json(r) : null;
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}
// Por PÁGINAS: una sola petición se cortaba en `db-max-rows` sin decirlo y el panel podía dejar
// alumnas fuera de la lista. `truncated` viaja al panel para no presentar una lista parcial como completa.
export async function listStudents(): Promise<PagedRows<StudentRow> | null> {
  return pagedRest<StudentRow>(
    `students?org_id=eq.${ORG}&select=id,email,user_id,status,invited_by,created_at`,
    'created_at.desc,id.desc',
  );
}
// Primer acceso: enlaza el usuario de Auth con su fila y la activa. Nunca reactiva a una pausada.
export async function linkStudent(s: StudentRow, userId: string): Promise<void> {
  if (s.user_id === userId && s.status !== 'invited') return;
  await serviceRest(`students?org_id=eq.${ORG}&id=eq.${s.id}&status=neq.paused`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ user_id: userId, status: 'active' }) });
}

export async function inviteStudent(emailIn: unknown, invitedBy: string, redirectTo: string): Promise<{ ok: boolean; detail?: string; emailSent?: boolean }> {
  const email = normalizeEmail(emailIn);
  if (!email) return { ok: false, detail: 'Email no válido.' };
  const added = await serviceRest('students', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ org_id: ORG, email, invited_by: invitedBy }) });
  if (!added.ok) return { ok: false, detail: added.status === 409 ? 'Esa alumna ya está en la lista.' : 'No se pudo guardar la alumna.' };
  // Usuario de Auth sin contraseña (la regla de BD solo lo permite porque ya está invitada) y correo para fijarla.
  if (!await ensureAuthUser(email)) {
    await serviceRest(`students?org_id=eq.${ORG}&email=eq.${encodeURIComponent(email)}`, { method: 'DELETE' });
    return { ok: false, detail: 'No se pudo crear el usuario en Auth.' };
  }
  const sent = await sendStudentAccessEmail({ email, purpose: 'access', redirectTo });
  return { ok: true, emailSent: sent.ok };
}

// Alta por lotes (para pegar la lista de alumnas): valida, no duplica y NO envía correos; cada alumna
// puede pedir su enlace desde «¿Has olvidado tu contraseña?» o el panel se lo manda con «Enviar acceso».
export async function addStudents(
  emailsIn: unknown[], invitedBy: string,
): Promise<{ ok: boolean; detail?: string; added: string[]; duplicates: string[]; invalid: string[] }> {
  const raw = (Array.isArray(emailsIn) ? emailsIn : []).slice(0, 500);
  const valid: string[] = []; const invalid: string[] = [];
  for (const item of raw) {
    const email = normalizeEmail(item);
    if (!email) { if (typeof item === 'string' && item.trim()) invalid.push(item.trim().slice(0, 80)); continue; }
    if (!valid.includes(email)) valid.push(email);
  }
  if (!valid.length) return { ok: false, detail: 'No hay emails válidos.', added: [], duplicates: [], invalid };
  const existing = await pagedRest<{ email: string }>(`students?org_id=eq.${ORG}&select=email`, 'email.asc');
  if (!existing) return { ok: false, detail: 'No se pudo leer la lista de alumnas para comprobar duplicados.', added: [], duplicates: [], invalid };
  const have = new Set(existing.rows.map(row => row.email.toLowerCase()));
  const duplicates = valid.filter(email => have.has(email));
  const added = valid.filter(email => !have.has(email));
  if (!added.length) return { ok: true, added, duplicates, invalid };
  const rows = added.map(email => ({ org_id: ORG, email, invited_by: invitedBy }));
  const response = await serviceRest('students', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(rows) }).catch(() => null);
  if (!response?.ok) return { ok: false, detail: 'No se pudieron guardar las alumnas.', added: [], duplicates, invalid };
  return { ok: true, added, duplicates, invalid };
}

export async function getStudent(id: string): Promise<StudentRow | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const r = await serviceRest(`students?org_id=eq.${ORG}&id=eq.${id}&select=id,email,user_id,status,invited_by,created_at&limit=1`);
  const rows = r.ok ? await json(r) : null;
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

// «Enviar acceso» desde el panel: recrea el usuario si falta y manda el enlace con la plantilla editable.
export async function sendStudentAccess(id: string, redirectTo: string): Promise<{ ok: boolean; detail: string; missing?: boolean; paused?: boolean }> {
  const row = await getStudent(id);
  if (!row) return { ok: false, missing: true, detail: 'Esa alumna no existe.' };
  if (row.status === 'paused') return { ok: false, paused: true, detail: 'La alumna está pausada: reactívala antes de enviarle acceso.' };
  const sent = await sendStudentAccessEmail({ email: row.email, purpose: 'access', redirectTo });
  return { ok: sent.ok, detail: sent.detail };
}

export async function setStudentStatus(id: string, status: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(id) || (status !== 'paused' && status !== 'active' && status !== 'invited')) return false;
  const patch = (body: object) => serviceRest(`students?org_id=eq.${ORG}&id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
  // Lo que decide el equipo a mano manda sobre la sincronización con Scalix (lib/accessPlan.ts).
  let r = await patch({ status, access_by: 'manual' });
  if (r.status === 400) r = await patch({ status }); // sin la migración 20261226 la columna no existe
  const rows = r.ok ? await json(r) : null;
  return Array.isArray(rows) && rows.length === 1;
}
// Baja: borra la fila y su usuario de Auth (el perfil cae por ON DELETE CASCADE). Irreversible: solo propietario.
export async function removeStudent(id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return false;
  const r = await serviceRest(`students?org_id=eq.${ORG}&id=eq.${id}&select=user_id,email`);
  const rows = r.ok ? await json(r) : null;
  const target = Array.isArray(rows) ? rows[0] as { user_id: string | null; email: string } | undefined : undefined;
  if (!target) return false;
  const authId = target.user_id ?? await findAuthUserId(target.email); // invitada que aún no entró: su usuario de Auth ya existe
  if (authId) {
    const gone = await serviceAuth(`/auth/v1/admin/users/${authId}`, { method: 'DELETE' });
    // Perfil, formulario base y candidaturas cuelgan de auth.users (ON DELETE CASCADE): si el usuario de Auth no se borra,
    // NO se declara la baja (un 404 es «ya no existe»). Antes se ignoraba el resultado y la baja salía «ok» con datos vivos.
    if (!gone.ok && gone.status !== 404) return false;
  }
  const del = await serviceRest(`students?org_id=eq.${ORG}&id=eq.${id}`, { method: 'DELETE' });
  return del.ok;
}

// ---- Perfil ----
export const CONSENT_VERSION = 'v3-borrador'; // texto legal pendiente de revisión (v3: declara que la sala de práctica usa IA y recoge los términos)
export const LANGUAGES = ['es', 'en', 'pt', 'fr', 'de', 'it', 'ca'] as const;
export type Profile = { full_name: string | null; city: string | null; target_roles: string[]; languages: string[]; availability: string | null; video_url: string | null; consent_at: string | null; consent_version: string | null };
const clip = (v: unknown, n: number) => typeof v === 'string' ? scrub(v).slice(0, n) || null : null;
const pick = (v: unknown, allowed: readonly string[], max: number) => Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && allowed.includes(x)))].slice(0, max) : [];

// Enlace al vídeo en SU Drive: https, sin credenciales ni IP literal ni host interno. Nunca se descarga ni se abre desde el servidor.
export function sanitizeVideoUrl(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  let u: URL; try { u = new URL(v.trim()); } catch { return null; }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[') || /(^|\.)(localhost|local|internal|intranet)$/.test(host)) return null;
  return u.href.length <= 1000 ? u.href : null;
}

export function sanitizeProfile(input: unknown): Omit<Profile, 'consent_at' | 'consent_version'> & { consent: boolean } | null {
  if (!input || typeof input !== 'object') return null;
  const c = input as Record<string, unknown>;
  return {
    full_name: clip(c.full_name, 120), city: clip(c.city, 80), availability: clip(c.availability, 200),
    target_roles: pick(c.target_roles, Object.keys(ROLE_LABELS), 8), languages: pick(c.languages, LANGUAGES, 8),
    video_url: sanitizeVideoUrl(c.video_url), consent: c.consent === true,
  };
}

const PCOLS = 'full_name,city,target_roles,languages,availability,video_url,consent_at,consent_version';
export async function getProfile(userId: string): Promise<Profile | null> {
  if (!/^[0-9a-f-]{36}$/.test(userId)) return null;
  const r = await serviceRest(`student_profiles?org_id=eq.${ORG}&user_id=eq.${userId}&select=${PCOLS}&limit=1`);
  const rows = r.ok ? await json(r) : null;
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}
// Guardar exige consentimiento (RGPD): se registra la fecha y versión la primera vez y no se sobreescribe.
export async function saveProfile(userId: string, input: ReturnType<typeof sanitizeProfile>): Promise<{ ok: true; profile: Profile } | { ok: false; status: number; detail: string }> {
  if (!input || !/^[0-9a-f-]{36}$/.test(userId)) return { ok: false, status: 422, detail: 'Perfil no válido.' };
  const current = await getProfile(userId);
  if (!current?.consent_at && !input.consent) return { ok: false, status: 422, detail: 'Debes aceptar el tratamiento de tus datos para guardar el perfil.' };
  const { consent, ...fields } = input;
  const body = { user_id: userId, org_id: ORG, ...fields, updated_at: new Date().toISOString(), ...(current?.consent_at ? {} : consent ? { consent_at: new Date().toISOString(), consent_version: CONSENT_VERSION } : {}) };
  const r = await serviceRest('student_profiles?on_conflict=user_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(body) });
  const rows = r.ok ? await json(r) : null;
  if (!Array.isArray(rows) || !rows[0]) return { ok: false, status: 503, detail: 'No se pudo guardar el perfil.' };
  const { user_id: _u, org_id: _o, updated_at: _t, ...profile } = rows[0]; void _u; void _o; void _t;
  return { ok: true, profile };
}
// Derecho de supresión: borra el perfil (incluido el enlace al vídeo). La cuenta la da de baja el equipo.
export async function eraseProfile(userId: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(userId)) return false;
  return (await serviceRest(`student_profiles?org_id=eq.${ORG}&user_id=eq.${userId}`, { method: 'DELETE' })).ok;
}
