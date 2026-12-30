import { ORG, SOURCE_RE } from './external';
import { externalForStudent } from './externalSurface';
import { pagedRest, serviceRest, type PagedRows } from './supabaseAuth';
import { ANSWER_KEYS, CONTRACTS, LEVELS, WORK_AUTH, getAppProfile, type AppProfile } from './applicationProfile';
import { getProfile, type Profile } from './students';
import { displayTitle } from './offerText';

// Candidatura ASISTIDA (3.2): la app prepara un borrador y los datos para copiar; la alumna los revisa, los pega en la web
// de la empresa y envía ELLA. La app solo anota en qué punto está (borrador → abierta → enviada por ella → descartada).
// No hay ninguna ruta que envíe correos, rellene formularios ni contacte con la empresa.
// `responded`, `interview`, `offer` y `rejected` los declara la alumna cuando la empresa contesta (hoy nada lo detecta solo).
// Los estados y las transiciones viven en `applicationStages.ts` (sin dependencias de servidor) para
// que el tablero del navegador y la validación del servidor usen la MISMA tabla.
export { STATUSES, OUTCOMES, SENT } from './applicationStages';
import { OUTCOMES as OUTCOME_STATUSES, SENT as SENT_STATUSES, STATUSES as ALL_STATUSES, canMove, type AppStatus } from './applicationStages';
export type { AppStatus } from './applicationStages';
const STATUSES = ALL_STATUSES;
const OUTCOMES = OUTCOME_STATUSES;
export type Application = { id: string; offer_ref: string; offer_title: string; offer_company: string | null; offer_url: string; offer_source: string | null; status: AppStatus; cover_message: string | null; notes: string | null; created_at: string; updated_at: string; applied_at: string | null };
const COLS = 'id,offer_ref,offer_title,offer_company,offer_url,offer_source,status,cover_message,notes,created_at,updated_at,applied_at';
// Código de fuente del catálogo (mismo formato que external_offers.source). Lo demás se descarta.
const sourceOf = (value: unknown): string | null => typeof value === 'string' && SOURCE_RE.test(value) ? value : null;


// Borrador DETERMINISTA (sin IA): solo usa datos que ella ha escrito; lo que falta se omite, nunca se inventa.
export function buildCoverMessage(student: Pick<Profile, 'full_name'> | null, app: Partial<AppProfile> | null, opp: { title: string; company: string | null }): string {
  const name = student?.full_name?.trim(), company = opp.company && !/no indicada/i.test(opp.company) ? opp.company : null;
  const lines: string[] = [company ? `Hola, equipo de ${company}:` : 'Hola:'];
  lines.push('', `${name ? `Me llamo ${name} y me` : 'Me'} interesa el puesto de ${displayTitle(opp.title)}.`);
  if (app?.pitch) lines.push('', app.pitch);
  const exp: string[] = [];
  if (app?.years_sales != null) exp.push(`${app.years_sales} ${app.years_sales === 1 ? 'año' : 'años'} de experiencia en ventas${app.years_high_ticket ? ` (${app.years_high_ticket} en high ticket)` : ''}`);
  if (app?.available_from) exp.push(`disponibilidad desde el ${app.available_from.split('-').reverse().join('/')}`);
  if (exp.length) lines.push('', `Cuento con ${exp.join(' y ')}.`);
  if (app?.motivation) lines.push('', app.motivation);
  lines.push('', 'Quedo a vuestra disposición para una llamada.', '', name ? `Un saludo,\n${name}` : 'Un saludo,');
  return lines.join('\n').slice(0, 3000);
}

// Datos listos para copiar en cualquier formulario, en el orden en que suelen pedirse. Solo lo que ella ha rellenado.
export type CopyField = { key: string; label: string; value: string };
export function buildCopyData(student: Pick<Profile, 'full_name' | 'city' | 'video_url' | 'languages'> | null, app: Partial<AppProfile> | null): CopyField[] {
  const out: CopyField[] = [];
  const add = (key: string, label: string, value: string | number | null | undefined) => { if (value !== null && value !== undefined && String(value).trim() !== '') out.push({ key, label, value: String(value) }); };
  add('full_name', 'Nombre y apellidos', student?.full_name); add('contact_email', 'Email', app?.contact_email); add('phone', 'Teléfono', app?.phone);
  add('city', 'Ciudad', student?.city); add('country_residence', 'País de residencia', app?.country_residence);
  add('work_authorization', 'Situación laboral / permiso', app?.work_authorization ? WORK_AUTH[app.work_authorization] : null);
  add('linkedin_url', 'LinkedIn', app?.linkedin_url); add('cv_url', 'CV (enlace)', app?.cv_url); add('video_url', 'Vídeo de presentación (enlace)', student?.video_url);
  const langs = Object.entries(app?.language_levels ?? {}).map(([c, l]) => `${c.toUpperCase()}: ${LEVELS[l]}`).join(', ');
  add('languages', 'Idiomas y nivel', langs);
  add('years_sales', 'Años de experiencia en ventas', app?.years_sales); add('years_high_ticket', 'Años en high ticket', app?.years_high_ticket);
  add('sales_experience', 'Experiencia en ventas', app?.sales_experience); add('tools', 'Herramientas / CRM', app?.tools?.join(', '));
  add('available_from', 'Disponible desde', app?.available_from ? app.available_from.split('-').reverse().join('/') : null); add('hours_per_week', 'Horas por semana', app?.hours_per_week);
  add('contract_preferences', 'Tipo de contrato', app?.contract_preferences?.map(c => CONTRACTS[c]).join(', '));
  add('salary_expectation', 'Expectativa salarial', app?.salary_expectation); add('notice_period', 'Preaviso', app?.notice_period);
  add('pitch', 'Presentación breve', app?.pitch); add('motivation', 'Motivación', app?.motivation);
  for (const [k, label] of Object.entries(ANSWER_KEYS)) add(`answer_${k}`, label, app?.answers?.[k as keyof typeof ANSWER_KEYS]);
  return out;
}

const uuid = /^[0-9a-f-]{36}$/;
const message = (v: unknown, max: number) => typeof v === 'string' ? v.replace(/<[^>]+>/g, ' ').replace(/\r/g, '').trim().slice(0, max) : null; // su propio texto: se conservan sus datos de contacto

// Lectura por PÁGINAS (ver `pagedRest`): una sola petición se cortaba en `db-max-rows` sin decirlo, así que el XP,
// el embudo y los recuentos por alumna del panel salían cortos y parecían exactos.
export async function listApplications(userId: string): Promise<PagedRows<Application> | null> {
  if (!uuid.test(userId)) return null;
  return pagedRest<Application>(`student_applications?org_id=eq.${ORG}&user_id=eq.${userId}&select=${COLS}`, 'updated_at.desc,id.desc');
}

// Recuentos por alumna del panel: mismo paginado, solo `user_id`, `status` y fecha de envío (sin textos ni borradores ajenos).
export async function listOrgApplicationStatuses(): Promise<PagedRows<{ user_id: string; status: string; applied_at: string | null }> | null> {
  return pagedRest<{ user_id: string; status: string; applied_at: string | null }>(`student_applications?org_id=eq.${ORG}&select=user_id,status,applied_at`, 'id.asc');
}

export type PrepareResult = { ok: true; application: Application; created: boolean } | { ok: false; status: number; detail: string };
type PrepareOffer = { id?: unknown; title?: unknown; company?: unknown; url?: unknown; source?: unknown };
// Prepara un borrador. En externas (`ext-…`) los datos salen del catálogo y debe estar visible hoy; en ofertas del motor
// no hay catálogo local que consultar, así que se usan el puesto, la empresa y el enlace que ella está viendo, validados.
export async function prepareApplication(userId: string, input: unknown, deps: { load?: typeof externalForStudent } = {}): Promise<PrepareResult> {
  const offer: PrepareOffer = typeof input === 'string' ? { id: input } : input && typeof input === 'object' ? input as PrepareOffer : {};
  const offerRef = offer.id;
  if (typeof offerRef !== 'string' || (offerRef.startsWith('ext-') && !/^ext-[0-9a-f-]{36}$/.test(offerRef)) || !/^[A-Za-z0-9._:-]{1,64}$/.test(offerRef) || !uuid.test(userId)) return { ok: false, status: 422, detail: 'Oferta no válida.' };
  const external = offerRef.startsWith('ext-');
  let motor: { title: string; company: string; url: string; source: string | null } | null = null;
  if (!external) {
    const url = typeof offer.url === 'string' ? offer.url.trim() : '';
    const title = displayTitle(message(offer.title, 300) ?? '', 'Puesto no especificado en el anuncio').slice(0, 200);
    const company = message(offer.company, 200) ?? '';
    if (!/^https?:\/\/[^\s]+$/.test(url) || url.length > 1000) return { ok: false, status: 422, detail: 'El enlace de la oferta no es válido.' };
    motor = { title, company: /no indicada/i.test(company) ? '' : company, url, source: sourceOf(offer.source) };
  }
  const [student, app] = await Promise.all([getProfile(userId), getAppProfile(userId)]);
  if (!student?.consent_at) return { ok: false, status: 422, detail: 'Guarda antes tu perfil y acepta el tratamiento de tus datos.' };
  const existing = (await listApplications(userId))?.rows.find(a => a.offer_ref === offerRef);
  if (existing) return { ok: true, application: existing, created: false };
  let title: string, company: string, url: string, source: string | null;
  if (motor) ({ title, company, url, source } = motor);
  else {
    const visible = await (deps.load ?? externalForStudent)({ role: null, market: 'any', days: 30, include_bilingual: true, starred_only: false }).catch(() => []);
    const opp = (visible as Array<{ id: string; original_title: string; company: string; source_url: string; source_code?: string }>).find(o => o.id === offerRef);
    if (!opp) return { ok: false, status: 404, detail: 'Esa oferta ya no está disponible.' };
    title = displayTitle(opp.original_title, 'Puesto no especificado en el anuncio');
    company = /no indicada/i.test(opp.company) ? '' : opp.company;
    url = opp.source_url;
    source = sourceOf(opp.source_code);
  }
  const cover = buildCoverMessage(student, app, { title, company: company || null });
  const r = await serviceRest('student_applications?on_conflict=user_id,offer_ref', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
    body: JSON.stringify({ user_id: userId, org_id: ORG, offer_ref: offerRef, offer_title: title.slice(0, 200), offer_company: company ? company.slice(0, 200) : null, offer_url: url, offer_source: source, cover_message: cover, status: 'draft' }) });
  const rows = r.ok ? await r.json().catch(() => null) : null;
  if (!Array.isArray(rows) || !rows[0]) {
    const again = (await listApplications(userId))?.rows.find(a => a.offer_ref === offerRef); // carrera: otra pestaña la creó antes
    return again ? { ok: true, application: again, created: false } : { ok: false, status: 503, detail: 'No se pudo preparar la candidatura.' };
  }
  return { ok: true, application: rows[0], created: true };
}

// Al completar sus datos, los borradores que ELLA no ha tocado se rehacen con lo nuevo; uno que editó (aunque sea una coma) se respeta.
export async function refreshDrafts(userId: string, before: Partial<AppProfile> | null, after: Partial<AppProfile> | null): Promise<number> {
  const [student, page] = await Promise.all([getProfile(userId), listApplications(userId)]);
  let done = 0;
  for (const app of page?.rows ?? []) {
    if (app.status !== 'draft' && app.status !== 'opened') continue;
    const offer = { title: app.offer_title, company: app.offer_company }, next = buildCoverMessage(student, after, offer);
    if (app.cover_message !== buildCoverMessage(student, before, offer) || next === app.cover_message) continue;
    if ((await updateApplication(userId, app.id, { cover_message: next })).ok) done++;
  }
  return done;
}

// Marca como ENVIADA una oferta que la alumna declara haber aplicado, cree o no un borrador antes. Sirve para
// ofertas del motor (su id no es `ext-…`) y para las externas: guarda el puesto, la empresa y el enlace que la
// alumna está viendo, con estado `applied` y `applied_at`, que es lo que leen el tablero, su progreso y los
// recuentos del panel. Nunca envía nada: solo anota su declaración.
export type MarkResult = { ok: true; application: Application; created: boolean } | { ok: false; status: number; detail: string };
export async function markApplied(userId: string, offer: { id?: unknown; title?: unknown; company?: unknown; url?: unknown; source?: unknown }): Promise<MarkResult> {
  if (!uuid.test(userId)) return { ok: false, status: 422, detail: 'Candidatura no válida.' };
  if (typeof offer.id !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(offer.id)) return { ok: false, status: 422, detail: 'Oferta no válida.' };
  const offerRef = offer.id, source = sourceOf(offer.source);
  const page = await listApplications(userId);
  if (!page) return { ok: false, status: 503, detail: 'No se pudieron leer tus candidaturas.' };
  let current = page.rows.find(a => a.offer_ref === offerRef) ?? null, created = false;
  if (!current) {
    const url = typeof offer.url === 'string' ? offer.url.trim() : '';
    if (!/^https?:\/\/[^\s]+$/.test(url) || url.length > 1000) return { ok: false, status: 422, detail: 'El enlace de la oferta no es válido.' };
    const title = displayTitle(message(offer.title, 300) ?? '', 'Puesto no especificado en el anuncio').slice(0, 200);
    const company = message(offer.company, 200);
    const now = new Date().toISOString();
    const r = await serviceRest('student_applications?on_conflict=user_id,offer_ref', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
      body: JSON.stringify({ user_id: userId, org_id: ORG, offer_ref: offerRef, offer_title: title, offer_company: company && !/no indicada/i.test(company) ? company : null, offer_url: url, offer_source: source, status: 'applied', applied_at: now, updated_at: now }) });
    const rows = r.ok ? await r.json().catch(() => null) : null;
    if (Array.isArray(rows) && rows[0]) { current = rows[0] as Application; created = true; }
    else {
      const again = (await listApplications(userId))?.rows.find(a => a.offer_ref === offerRef); // carrera: otra pestaña la creó antes
      if (!again) return { ok: false, status: 503, detail: 'No se pudo guardar la candidatura.' };
      current = again;
    }
  }
  if ((SENT_STATUSES as readonly string[]).includes(current.status)) {
    if (!source || current.offer_source) return { ok: true, application: current, created };
    // Fila antigua sin fuente: se completa sin tocar el estado ni la fecha de envío.
    const filled = await updateApplication(userId, current.id, { offer_source: source });
    return filled.ok ? { ok: true, application: filled.application, created } : filled;
  }
  if (current.status === 'discarded') {
    const back = await updateApplication(userId, current.id, { status: 'draft' });
    if (!back.ok) return back;
  }
  const out = await updateApplication(userId, current.id, { status: 'applied', ...(source && !current.offer_source ? { offer_source: source } : {}) });
  return out.ok ? { ok: true, application: out.application, created } : out;
}

export type UpdateResult = { ok: true; application: Application } | { ok: false; status: number; detail: string };
export async function updateApplication(userId: string, id: unknown, patch: { status?: unknown; cover_message?: unknown; notes?: unknown; offer_source?: unknown }): Promise<UpdateResult> {
  if (typeof id !== 'string' || !uuid.test(id) || !uuid.test(userId)) return { ok: false, status: 422, detail: 'Candidatura no válida.' };
  const current = (await listApplications(userId))?.rows.find(a => a.id === id);
  if (!current) return { ok: false, status: 404, detail: 'Candidatura no encontrada.' };
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.status !== undefined) {
    if (typeof patch.status !== 'string' || !(STATUSES as readonly string[]).includes(patch.status)) return { ok: false, status: 422, detail: 'Estado no válido.' };
    const to = patch.status as AppStatus;
    if (!canMove(current.status, to)) return { ok: false, status: 409, detail: `No se puede pasar de «${current.status}» a «${to}».` };
    body.status = to; if (to === 'applied' && !current.applied_at) body.applied_at = new Date().toISOString();
  }
  if (patch.cover_message !== undefined) body.cover_message = message(patch.cover_message, 3000);
  if (patch.notes !== undefined) body.notes = message(patch.notes, 1000);
  if (patch.offer_source !== undefined) { const source = sourceOf(patch.offer_source); if (source) body.offer_source = source; }
  // Guarda: solo sus filas y solo si el estado no cambió entretanto (otra pestaña).
  const r = await serviceRest(`student_applications?org_id=eq.${ORG}&user_id=eq.${userId}&id=eq.${id}&status=eq.${current.status}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(body) });
  const rows = r.ok ? await r.json().catch(() => null) : null;
  // Estados de resultado antes de aplicar la migración (check_violation 23514): se dice, no se finge que se guardó.
  if (!r.ok && body.status && (OUTCOMES as readonly string[]).includes(body.status as string)) { const e = await r.json().catch(() => null) as { code?: string } | null; if (e?.code === '23514') return { ok: false, status: 503, detail: 'Anotar la respuesta de la empresa aún no está activado en la base de datos. Inténtalo más adelante.' }; }
  return Array.isArray(rows) && rows.length === 1 ? { ok: true, application: rows[0] } : { ok: false, status: 409, detail: 'La candidatura cambió mientras la editabas. Recarga e inténtalo de nuevo.' };
}

export async function deleteApplication(userId: string, id: unknown): Promise<boolean> {
  if (typeof id !== 'string' || !uuid.test(id) || !uuid.test(userId)) return false;
  const r = await serviceRest(`student_applications?org_id=eq.${ORG}&user_id=eq.${userId}&id=eq.${id}`, { method: 'DELETE', headers: { Prefer: 'return=representation' } });
  const rows = r.ok ? await r.json().catch(() => null) : null;
  return Array.isArray(rows) && rows.length === 1;
}

// Derecho de supresión: borra TODAS sus candidaturas (borradores, mensajes y notas).
export async function eraseApplications(userId: string): Promise<boolean> {
  if (!uuid.test(userId)) return false;
  return (await serviceRest(`student_applications?org_id=eq.${ORG}&user_id=eq.${userId}`, { method: 'DELETE' })).ok;
}
