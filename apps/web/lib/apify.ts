import { POST_TEXT_KEYS, JOB_KEYS, headline, offersSalesJob } from './socialPosts';
import { apifyRejection } from './apifyErrors';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { timeLeft, MIN_STEP_MS } from './cronBudget';
import { countExact, ingest, MAX_CANDIDATES, ORG, type Candidate } from './external';
import { getSecret } from './integrations';
import { accountOf, accountToken, listAccounts } from './apifyAccounts';
import { budgetLimitUsd } from './paidBudget';
import { usd } from './fmt';
import { pagedRest, serviceRest } from './supabaseAuth';
import { activeUrls } from './sourceTargetsStore';
import { TARGET_SOURCES, targetName } from './sourceTargets';

// Actores de Apify: el scraping corre en la infraestructura de Apify (con sus proxies), no en la nuestra, y los
// resultados se recogen por lotes en el catálogo externo. De pago por uso: desactivado por defecto, con límites por
// ejecución (memoria, tiempo, elementos) y un tope mensual. Aprobar lo recogido sigue siendo humano.
const base = () => (process.env.APIFY_API_BASE ?? 'https://api.apify.com').replace(/\/$/, '');
// Valor del entorno: es el respaldo cuando el propietario aún no ha guardado un límite en el panel. El
// límite que MANDA es el guardado (paid_budget, editable en Apify → «Límite de gasto del mes»).
export const MONTHLY_BUDGET_USD = () => Number(process.env.APIFY_MONTHLY_BUDGET_USD) > 0 ? Number(process.env.APIFY_MONTHLY_BUDGET_USD) : 10;
/** Quién lanza el barrido barato por países (`sweep.ts`): terminar con 0 ofertas es normal ahí, no un fallo del buscador. */
export const SWEEP_BY = 'barrido';
const RESERVE_USD = 1; // lo que se reserva por ejecución en curso hasta conocer su coste real

export type ActorRow = { id: string; label: string; actor: string; source: string; /** `inactive` = retirado de la cascada (a mano o por fallos repetidos); cualquier otro valor está en uso. */ status?: string; input_template: Record<string, unknown> | null; max_items: number; memory_mb: number; timeout_s: number; schedule_daily: boolean; created_by: string; created_at: string };
export type RunRow = { id: string; actor_id: string; run_id: string; dataset_id: string | null; status: string; started_at: string; finished_at: string | null; items_total: number | null; harvested: number; cost_usd: number | null; error: string | null; started_by?: string; /** Memoria de búsqueda (migración 20261129): término, ventana de fechas y ofertas nuevas; null = desconocido. */ query?: string | null; window_hours?: number | null; items_new?: number | null; /** Cuenta de Apify que la paga; null o ausente = la principal. */ account_id?: string | null };
export const PRESETS = [{ label: 'JobSpy (Indeed, LinkedIn, Glassdoor…)', actor: 'aakash19/jobspy', source: 'apify-jobspy' }];
export const ACTOR_RE = /^[A-Za-z0-9._-]+[/~][A-Za-z0-9._-]+$/;
const actorPath = (actor: string) => actor.replace('/', '~');
// 2026-12-05: fuera «asesor comercial», «ejecutivo comercial» (499 de 847 ofertas sin término atribuido eran account_executive en 5 días) y «closer high ticket»;
// entran «cerrador de ventas», «agendador de citas» (hueco setter) y «venta telefónica».
export const QUERIES = ['closer de ventas', 'cerrador de ventas', 'setter de ventas', 'televenta', 'agendador de citas', 'venta telefónica', 'cold caller'];

// ---- token de la clave de Apify y del webhook ----
export const apifyToken = () => getSecret('apify');
// Los avisos llegan siempre al dominio público (Cloudflare), pero las búsquedas diarias las lanza el despliegue de Vercel, que tiene otro
// CRON_SECRET: con esa firma el aviso se rechazaba y los resultados esperaban horas a la siguiente pasada (medido el 25-dic). Se firma
// con la clave de Apify guardada en la base, la misma para los dos; la firma del entorno se sigue aceptando para lo ya lanzado.
const envSecret = () => process.env.APIFY_WEBHOOK_SECRET ?? process.env.CRON_SECRET ?? process.env.INGEST_TOKEN ?? '';
const signed = (secret: string) => secret ? createHmac('sha256', secret).update('apify-webhook').digest('hex') : '';
export const webhookToken = async () => signed(await apifyToken() || envSecret());
export async function webhookTokenValid(given: string) {
  const a = Buffer.from(given), same = (token: string) => { const b = Buffer.from(token); return Boolean(token) && a.length === b.length && timingSafeEqual(a, b); };
  return same(signed(envSecret())) || same(await webhookToken());
}

const api = (path: string, token: string, init: RequestInit = {}) => fetch(`${base()}${path}`, { cache: 'no-store', signal: AbortSignal.timeout(25000), ...init, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) } });
const norm = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, '');
const first = (obj: Record<string, unknown>, names: string[]): unknown => { const idx = new Map(Object.keys(obj).map(k => [norm(k), k])); for (const n of names) { const k = idx.get(n); if (k && obj[k] != null && obj[k] !== '') return obj[k]; } return undefined; };

// ---- entrada del actor: se adapta a su esquema real o a una plantilla del propietario ----
type Prop = { type?: string; default?: unknown; items?: { type?: string }; enum?: unknown[]; maxLength?: number };
export async function fetchSchema(actor: string, token: string): Promise<{ properties: Record<string, Prop>; required: string[] } | null> {
  const response = await api(`/v2/acts/${actorPath(actor)}/builds/default`, token);
  if (!response.ok) return null;
  const data = (await response.json().catch(() => ({}))).data;
  let schema = data?.inputSchema; if (typeof schema === 'string') { try { schema = JSON.parse(schema); } catch { schema = null; } }
  return schema?.properties ? { properties: schema.properties, required: schema.required ?? [] } : null;
}

type Vars = { query: string; location: string; country: string; max_items: number; hours_old: number; sites: string[]; /** Direcciones activas de la fuente (Búsqueda automática → «Direcciones a vigilar»). */ start_urls?: string[]; /** Su nombre corto (canal, grupo): lo que piden algunos actores en vez de una URL. */ target_names?: string[] };
const SYNONYMS: Record<keyof Vars, string[]> = {
  query: ['searchterm', 'searchterms', 'search', 'searchquery', 'query', 'keyword', 'keywords', 'jobtitle', 'jobtitles', 'position'],
  location: ['location', 'locations', 'city', 'where'],
  country: ['countryindeed', 'country', 'countrycode'],
  max_items: ['resultswanted', 'maxitems', 'maxresults', 'maxjobs', 'limit', 'numberofresults', 'resultslimit'],
  hours_old: ['hoursold', 'maxhoursold', 'hoursago'],
  sites: ['sitename', 'sitenames', 'sites', 'jobboards', 'boards', 'platforms'],
  start_urls: ['starturls', 'starturl', 'urls', 'directurls', 'pageurls', 'groupurls'],
  target_names: ['profiles', 'channels', 'usernames', 'handles'],
};
/** Campos del esquema de un actor que se rellenan con las direcciones a vigilar. */
const TARGET_FIELDS = new Set([...SYNONYMS.start_urls, ...SYNONYMS.target_names]);
export const targetFields = (missing: string[]): string[] => missing.filter(k => TARGET_FIELDS.has(norm(k)));
export const NO_TARGETS_MESSAGE = 'Esta fuente necesita direcciones: añádelas en Búsqueda automática → «Direcciones a vigilar» y vuelve a probar.';
/** ISO de dos letras → nombre en inglés (los buscadores con lista cerrada de países piden uno u otro). */
export const COUNTRY_NAMES: Record<string, string> = { ES: 'Spain', MX: 'Mexico', CO: 'Colombia', AR: 'Argentina', CL: 'Chile', PE: 'Peru', US: 'United States', VE: 'Venezuela', EC: 'Ecuador', PA: 'Panama', UY: 'Uruguay', CR: 'Costa Rica', DO: 'Dominican Republic' };
const NAME_TO_ISO = Object.fromEntries(Object.entries(COUNTRY_NAMES).map(([iso, name]) => [name.toLowerCase(), iso]));
/** Código ISO en mayúsculas de un valor que puede ser «Spain» o «es». */
export const isoOf = (value: string): string => (value.length === 2 ? value.toUpperCase() : NAME_TO_ISO[value.toLowerCase()] ?? value.slice(0, 2).toUpperCase());
/**
 * Valor que el esquema acepta para un campo de lista cerrada (`enum`): el mismo texto sin importar mayúsculas, el nombre o el
 * código ISO del país. `undefined` si ninguno vale: es mejor omitir el campo y dejar el valor por defecto del actor que mandar
 * «Spain» a un `countryCode` que solo admite «ar, mx, co…» (Apify responde HTTP 400 y la ejecución ni arranca).
 */
export function enumValue(options: unknown[], value: string): string | undefined {
  const list = options.filter((o): o is string => typeof o === 'string');
  const wanted = [value, isoOf(value), COUNTRY_NAMES[isoOf(value)] ?? ''].filter(Boolean).map(v => v.toLowerCase());
  return list.find(o => wanted.includes(o.toLowerCase()));
}
const coerce = (v: string | number | string[], p: Prop): unknown => {
  if (p.type === 'array') return Array.isArray(v) ? v : [String(v)];
  if (p.type === 'integer' || p.type === 'number') return Number(Array.isArray(v) ? v[0] : v);
  const text = Array.isArray(v) ? v.join(' OR ') : String(v);
  if (Array.isArray(p.enum) && p.enum.length) return enumValue(p.enum, text);
  return typeof p.maxLength === 'number' && p.maxLength > 0 ? fitText(text, p.maxLength) : text;
};
/**
 * Ajusta un texto al `maxLength` del esquema sin romperlo: una búsqueda con varios términos unidos por OR conserva los términos
 * COMPLETOS que caben (nunca queda una comilla abierta a medias); un texto sin OR se recorta en el último espacio.
 */
export function fitText(text: string, max: number): string {
  if (text.length <= max) return text;
  if (text.includes(' OR ')) {
    let out = '';
    for (const term of text.split(' OR ')) { const next = out ? `${out} OR ${term}` : term; if (next.length > max) break; out = next; }
    if (out) return out;
  }
  return text.slice(0, max).replace(/\s+\S*$/, '').trim() || text.slice(0, max);
}

export function adaptInput(schema: { properties: Record<string, Prop>; required: string[] }, vars: Vars): { input: Record<string, unknown>; missing: string[] } {
  const input: Record<string, unknown> = {}; const byNorm = new Map(Object.keys(schema.properties).map(k => [norm(k), k]));
  for (const [name, synonyms] of Object.entries(SYNONYMS) as Array<[keyof Vars, string[]]>) {
    const key = synonyms.map(s => byNorm.get(s)).find(Boolean); if (!key) continue;
    const raw = vars[name]; if (raw === undefined) continue; const prop = schema.properties[key];
    // Direcciones y nombres a vigilar: la forma la decide el esquema del actor (lista de objetos {url}, de textos o un solo valor).
    if (name === 'start_urls' || name === 'target_names') {
      const list = raw as string[]; if (!list.length) continue;
      input[key] = prop.type === 'array' ? (name === 'start_urls' && prop.items?.type !== 'string' ? list.map(url => ({ url })) : list) : list[0];
      continue;
    }
    const value = coerce(raw, prop); if (value !== undefined) input[key] = value;
  }
  const proxy = byNorm.get('proxyconfiguration'); if (proxy && schema.properties[proxy].type === 'object') input[proxy] = { useApifyProxy: true };
  const missing = schema.required.filter(k => input[k] === undefined && schema.properties[k]?.default === undefined);
  return { input, missing };
}

/** Países de la búsqueda de LinkedIn A (una URL por país); `{{max_items_per_geo}}` reparte el tope entre ellos: mismo coste.
 *  Tres desde el 2026-12-05: España, México y Colombia. El cuarto era EE. UU. y traía anuncios en inglés. */
const LINKEDIN_GEO_COUNT = 3;

export function fillTemplate(template: unknown, vars: Vars): unknown {
  if (typeof template === 'string') {
    // Direcciones a vigilar: lista de objetos {url} (startUrls de Apify), de textos o sus nombres cortos; vacía si no hay.
    if (template === '{{start_urls}}') return (vars.start_urls ?? []).map(url => ({ url }));
    if (template === '{{start_urls_text}}') return vars.start_urls ?? [];
    if (template === '{{target_names}}') return vars.target_names ?? [];
    const derived = (k: string): string | number | string[] | undefined => {
      const iso = isoOf(vars.country ?? 'Spain');
      return k === 'country_slug' ? (COUNTRY_NAMES[iso] ?? String(vars.country)).toLowerCase() : k === 'country_lc' ? iso.toLowerCase() : k === 'country_iso' ? iso : k === 'country_name' ? COUNTRY_NAMES[iso] ?? String(vars.country) : k === 'linkedin_window' ? (Number(vars.hours_old) === 24 ? 'r86400' : 'r604800') : k === 'query_url' ? encodeURIComponent(String(vars.query ?? '')) : k === 'max_items_per_geo' ? Math.max(1, Math.ceil(Number(vars.max_items) / LINKEDIN_GEO_COUNT)) : vars[k as keyof Vars];
    };
    const whole = /^\{\{(max_items_per_geo|query|location|country|country_lc|country_iso|country_name|country_slug|max_items|hours_old|linkedin_window|sites)\}\}$/.exec(template);
    if (whole) return derived(whole[1]);
    // `{{query_url}}`: el término codificado para ir dentro de una URL de búsqueda (LinkedIn A); un «&» no se come los filtros.
    return template.replace(/\{\{(max_items_per_geo|query|query_url|location|country|country_lc|country_iso|country_name|country_slug|max_items|hours_old|linkedin_window)\}\}/g, (_, k: string) => String(derived(k)));
  }
  if (Array.isArray(template)) return template.map(t => fillTemplate(t, vars));
  if (template && typeof template === 'object') return Object.fromEntries(Object.entries(template).map(([k, v]) => [k, fillTemplate(v, vars)]));
  return template;
}

// Una consulta combinada con OR (JobSpy/Indeed/LinkedIn la entienden): una ejecución cubre todos los perfiles y gasta menos.
export const varsFor = (actor: Pick<ActorRow, 'max_items'>, over: Partial<Vars> = {}): Vars => ({ query: QUERIES.map(q => `"${q}"`).join(' OR '), location: 'España', country: 'Spain', max_items: actor.max_items, hours_old: 240, sites: ['indeed', 'linkedin', 'glassdoor', 'google'], ...over });

/**
 * Ventanas de fechas (horas) que una plantilla permite VARIAR. Solo las que la plantilla declara con un hueco de fecha:
 * `{{linkedin_window}}` (formato `r<segundos>` de LinkedIn; solo 168 h y 24 h, las dos que el banco de búsqueda ya usa) y
 * `{{hours_old}}` (genérico). Sin hueco no se inventa ventana: el actor sigue con la suya. La primera es la de hoy, así que
 * el comportamiento actual no cambia.
 */
export function windowsFor(template: unknown): readonly number[] {
  const text = JSON.stringify(template ?? null);
  if (text.includes('{{linkedin_window}}')) return [168, 24];
  if (text.includes('{{hours_old}}')) return [168, 72, 24];
  return [];
}

// ---- presupuesto ----
// null = no se pudo leer el gasto. Quien lanza una ejecución de pago debe tratarlo como «no se sabe» y NO lanzar.
/** Gasto de Apify del mes. Sin `account`, el de todas las cuentas juntas; con `null`, solo la principal; con un id, el de esa cuenta. */
export async function monthSpent(account?: string | null): Promise<number | null> {
  const since = new Date(); since.setUTCDate(1); since.setUTCHours(0, 0, 0, 0);
  const page = await pagedRest<{ cost_usd: number | null; status: string }>(
    `apify_runs?org_id=eq.${ORG}&started_at=gte.${encodeURIComponent(since.toISOString())}${account === undefined ? '' : account === null ? '&account_id=is.null' : `&account_id=eq.${account}`}&select=cost_usd,status`, 'id.asc',
  ).catch(() => null);
  // Una lectura truncada no es el gasto total del mes: se trata como desconocida (no se autoriza gasto nuevo).
  if (!page || page.truncated) return null;
  return page.rows.reduce((sum, r) => sum + (r.cost_usd != null ? Number(r.cost_usd) : r.status === 'RUNNING' ? RESERVE_USD : 0), 0);
}

/** Gasto de la cuenta principal, que es el que se compara con el límite del mes guardado. Sin la tabla de cuentas, todo es suyo. */
export async function mainSpent(): Promise<number | null> {
  const accounts = await listAccounts();
  return accounts ? monthSpent(accounts.ready ? null : undefined) : null;
}

export async function listActors(): Promise<ActorRow[] | null> {
  const r = await serviceRest(`apify_actors?org_id=eq.${ORG}&select=*&order=created_at.asc`); const rows = r.ok ? await r.json().catch(() => null) : null; return Array.isArray(rows) ? rows : null;
}
/** Una ejecución por su identificador: el aviso de Apify la encuentra aunque el barrido haya lanzado decenas después. */
export async function findRun(runId: string): Promise<RunRow | null> {
  const r = await serviceRest(`apify_runs?org_id=eq.${ORG}&run_id=eq.${encodeURIComponent(runId)}&select=*&limit=1`).catch(() => null);
  const rows = r?.ok ? await r.json().catch(() => null) : null; return Array.isArray(rows) ? rows[0] ?? null : null;
}
/** Ejecuciones de UN actor en los últimos `days` días (la lectura global de 80 filas pierde las antiguas de un actor ocupado). */
export async function listRunsFor(actorId: string, days = 4): Promise<RunRow[] | null> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const r = await serviceRest(`apify_runs?org_id=eq.${ORG}&actor_id=eq.${encodeURIComponent(actorId)}&started_at=gte.${encodeURIComponent(since)}&select=*&order=started_at.desc&limit=200`);
  const rows = r.ok ? await r.json().catch(() => null) : null; return Array.isArray(rows) ? rows : null;
}

/** Todas las ejecuciones de los últimos `days` días: con las 15 últimas, un portal con historial parecía sin estrenar. */
export async function runsSince(days: number): Promise<RunRow[] | null> {
  const page = await pagedRest<RunRow>(`apify_runs?org_id=eq.${ORG}&started_at=gte.${encodeURIComponent(new Date(Date.now() - days * 86_400_000).toISOString())}&select=*`, 'started_at.desc').catch(() => null);
  return page && !page.truncated ? page.rows : null;
}
/** Últimas ejecuciones de la cascada. El barrido barato lanza decenas al día y taparía el historial de los demás portales: va aparte. */
export async function listRuns(limit = 15): Promise<RunRow[] | null> {
  const r = await serviceRest(`apify_runs?org_id=eq.${ORG}&started_by=neq.${SWEEP_BY}&select=*&order=started_at.desc&limit=${limit}`); const rows = r.ok ? await r.json().catch(() => null) : null; return Array.isArray(rows) ? rows : null;
}

/** Ejecuciones sin cerrar, sean de cuando sean: mirando solo las últimas, una antigua se quedaba abierta y reservando saldo para siempre. */
async function openRuns(): Promise<RunRow[] | null> {
  const r = await serviceRest(`apify_runs?org_id=eq.${ORG}&finished_at=is.null&status=in.(RUNNING,SUCCEEDED)&select=*&order=started_at.desc&limit=100`);
  const rows = r.ok ? await r.json().catch(() => null) : null; return Array.isArray(rows) ? rows : null;
}
const DAY_MS = 86_400_000;

export type StartResult = { ok: true; run_id: string } | { ok: false; error: string };
// Tope duro de gasto por ejecución que se le pide a Apify (`maxTotalChargeUsd`): vale para actores de pago por evento/resultado.
/** Opciones fijas por actor que la entrada adaptada no deduce del esquema. Talent: sin `includeDetails` devuelve una referencia en vez de la
 *  descripción (154 de 154 ofertas vacías, 2026-12-03) y todas acababan en revisión humana por `sin_descripcion`. Cobra por resultado
 *  (0,0015 US$/oferta, página pública leída el 2026-12-03), así que leer el detalle no sube el coste; `daysOld` evita pagar ofertas de > 10 días. */
const INPUT_EXTRAS: Record<string, Record<string, unknown>> = {
  'blackfalcondata/talent-com-jobs-scraper': { includeDetails: true, daysOld: 10 },
  // Infoempleo (esquema leído 05-dic): sin `publishedWithin` entraban 76 caducadas de 88 de perfil (algunas de 2025). Valores 1 · 7 · 15 · any.
  'bibian/infoempleo-jobs-scraper': { publishedWithin: '7', remoteMode: 'remote' },
  // 26-dic (esquemas leídos): estos buscadores descartan lo antiguo ANTES de cobrarlo, y no se les pedía. 10 días = la regla de frescura de la app.
  'bibian/trabajos-jobs-scraper': { publishedWithinDays: 10 }, // 124 caducadas de 401 en 30 días
  'santamaria-automations/computrabajo-scraper': { postedWithinDays: 10, sortBy: 'newest', includeContactData: false },
  'abotapi/computrabajo-jobs-scraper': { postedWithinDays: 7, sortBy: 'newest' },
  'blackfalcondata/upwork-scraper': { maxAgeMinutes: 14_400, excludeEmptyFields: true },
  // Milanuncios (esquema leído 26-dic): sin categoría busca en TODA la web y «setter» también es una raza de perro: 100 anuncios pagados con
  // cachorros, libros y cuchillos, y 4 o 5 de trabajo.
  'rastriq/milanuncios-scraper': { categorySlug: 'ofertas-de-empleo' },
  // Bumeran/Laborum (esquema leído 05-dic): `scrapeDetails` es false por defecto y sin él 100 % de las ofertas llegaba sin descripción.
  'memo23/bumeran-job-scraper': { scrapeDetails: true },
  // LinkedIn valig (experimento 05-dic, sin ejecutar aún por el límite del plan de Apify): LinkedIn trae «Account Executive/SDR» de software al buscar «closer».
  // Vuelta atrás: borrar esta línea (el actor de siempre, curious_coder, no se toca).
  'valig/linkedin-jobs-scraper': {
    titleInclude: ['closer', 'setter', 'cold call', 'cold caller', 'appointment', 'agendador', 'televenta', 'telemarketing', 'cerrador'],
    titleExclude: ['account executive', 'software', 'engineer', 'developer', 'ingeniero', 'desarrollador', 'director', 'manager'],
  },
};
export const inputExtrasFor = (actor: string): Record<string, unknown> => ({ ...(INPUT_EXTRAS[actor.toLowerCase()] ?? {}) });

export const RUN_CAP_USD = 2, TEST_CAP_USD = 0.5;
export async function startRun(actor: ActorRow, by: string, publicBase: string, opts: { maxChargeUsd?: number; vars?: Partial<Vars>; /** Ventana de fechas pedida (h); solo se registra si la plantilla del actor la admite. */ window?: number } = {}): Promise<StartResult> {
  const accounts = await listAccounts();
  if (!accounts) return { ok: false, error: 'No se pudo leer la cuenta de Apify asignada a este portal; por seguridad no se lanza. Reintenta en un momento.' };
  const account = accountOf(accounts, actor.source);
  if (account && !account.enabled) return { ok: false, error: `La cuenta de Apify «${account.name}» está en pausa. Actívala o pasa el portal a otra cuenta.` };
  const token = account ? await accountToken(account.id) : await apifyToken();
  if (!token) return { ok: false, error: account ? `No se pudo leer la clave de la cuenta de Apify «${account.name}». Vuelve a pegarla.` : 'Guarda antes la clave de Apify en la pestaña APIs.' };
  const [spent, runs] = await Promise.all([monthSpent(account ? account.id : accounts.ready ? null : undefined), listRuns(30)]);
  if (spent === null) return { ok: false, error: 'No se pudo leer el gasto del mes en Apify; por seguridad no se lanza la ejecución. Reintenta en un momento.' };
  const limit = account ? account.monthly_usd : await budgetLimitUsd();
  if (spent + RESERVE_USD > limit) return { ok: false, error: account ? `Presupuesto mensual agotado en la cuenta «${account.name}» (${usd(spent)} de ${usd(limit)}). Súbelo en Búsqueda automática → «Cuentas de Apify».` : `Presupuesto mensual agotado (${usd(spent)} de ${usd(limit)}). Súbelo en Apify → «Límite de gasto del mes».` };
  if (runs?.some(r => r.actor_id === actor.id && r.status === 'RUNNING' && Date.now() - Date.parse(r.started_at) < 2 * 3600 * 1000)) return { ok: false, error: 'Ya hay una ejecución en curso de este actor.' };
  const vars = varsFor(actor, { ...opts.vars, ...(opts.window ? { hours_old: opts.window } : {}) }); let input: Record<string, unknown>;
  // Fuentes que esperan direcciones (Facebook, Skool, Telegram): se leen las activas; sin tabla o sin respuesta, «sin direcciones».
  const urls = TARGET_SOURCES[actor.source] ? await activeUrls(actor.source) : [];
  if (urls.length) { vars.start_urls = urls; vars.target_names = urls.map(targetName).filter(Boolean); }
  if (actor.input_template && /\{\{(start_urls|start_urls_text|target_names)\}\}/.test(JSON.stringify(actor.input_template)) && !urls.length) return { ok: false, error: NO_TARGETS_MESSAGE };
  if (actor.input_template) input = fillTemplate(actor.input_template, vars) as Record<string, unknown>;
  else {
    const schema = await fetchSchema(actor.actor, token); if (!schema) return { ok: false, error: 'No se pudo leer el esquema de entrada del actor. Pega una plantilla de entrada.' };
    const adapted = adaptInput(schema, vars);
    if (targetFields(adapted.missing).length && !urls.length) return { ok: false, error: NO_TARGETS_MESSAGE };
    if (adapted.missing.length) return { ok: false, error: `El actor exige campos que no sé rellenar (${adapted.missing.join(', ')}). Pega una plantilla de entrada con ellos.` };
    input = adapted.input;
  }
  input = { ...input, ...inputExtrasFor(actor.actor) };
  const params = new URLSearchParams({ memory: String(actor.memory_mb), timeout: String(actor.timeout_s), maxItems: String(actor.max_items), maxTotalChargeUsd: String(opts.maxChargeUsd ?? RUN_CAP_USD) });
  const hookToken = await webhookToken();
  const hook = hookToken ? Buffer.from(JSON.stringify([{ eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: `${publicBase}/api/apify/webhook?t=${hookToken}` }])).toString('base64') : '';
  if (hook) params.set('webhooks', hook);
  const response = await api(`/v2/acts/${actorPath(actor.actor)}/runs?${params}`, token, { method: 'POST', body: JSON.stringify(input) });
  if (!response.ok) return { ok: false, error: apifyRejection(response.status, await response.json().catch(() => null)) };
  const run = (await response.json().catch(() => ({}))).data as { id?: string; defaultDatasetId?: string } | undefined;
  if (!run?.id) return { ok: false, error: 'Apify no devolvió el identificador de la ejecución.' };
  // La ejecución ya está lanzada (y se paga): si no se puede registrar, se reintenta y, si sigue fallando, se DECLARA con su id
  // para recogerla a mano; nunca se devuelve éxito con una ejecución que la app no conoce (no se recogería ni contaría en el tope).
  // Memoria de búsqueda: el término pedido y, solo si la plantilla admite ventana, la ventana (si no, null = no se fijó).
  const windowApplied = opts.window && windowsFor(actor.input_template).includes(opts.window) ? opts.window : null;
  const row = JSON.stringify({ org_id: ORG, actor_id: actor.id, run_id: run.id, dataset_id: run.defaultDatasetId ?? null, status: 'RUNNING', started_by: by, ...(account ? { account_id: account.id } : {}), ...(opts.vars?.query ? { query: String(opts.vars.query).slice(0, 200) } : {}), ...(windowApplied ? { window_hours: windowApplied } : {}) });
  // Segundo intento SIN las columnas de memoria: si la migración aún no está aplicada, una ejecución ya pagada se registra igual.
  const plainRow = JSON.stringify({ org_id: ORG, actor_id: actor.id, run_id: run.id, dataset_id: run.defaultDatasetId ?? null, status: 'RUNNING', started_by: by, ...(account ? { account_id: account.id } : {}) });
  for (let attempt = 0; attempt < 2; attempt++) {
    const saved = await serviceRest('apify_runs', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: attempt === 0 ? row : plainRow }).catch(() => null);
    if (saved?.ok) return { ok: true, run_id: run.id };
  }
  return { ok: false, error: `Apify lanzó la ejecución ${run.id} pero no se pudo registrar en la base de datos: no se recogerá sola. Anótala y revisa la conexión a Supabase.` };
}

// ---- barrido barato: muchas búsquedas pequeñas de una vez ----
export type BatchItem = { actor: ActorRow; /** Etiqueta que se guarda como término: «closer · mx». */ label: string; vars: Partial<Vars>; capUsd: number };
/**
 * Lanza varias búsquedas de céntimos leyendo UNA vez la cuenta, el gasto del mes y la firma del aviso (`startRun` lo lee en cada una y no
 * cabrían en el reloj). Cada ejecución lleva su tope duro en Apify (`maxTotalChargeUsd`) y se anota con ese tope como coste provisional: así
 * el gasto del mes nunca se queda corto mientras corre; al recogerla se guarda el coste real. Lo que no cabe en el mes no se lanza.
 */
export async function startBatch(items: BatchItem[], publicBase: string, opts: { roomUsd: number; deadline?: number; concurrency?: number }): Promise<{ started: number; failed: Array<{ label: string; error: string }>; skipped: number; reserved_usd: number; error?: string }> {
  const out = { started: 0, failed: [] as Array<{ label: string; error: string }>, skipped: 0, reserved_usd: 0 };
  const accounts = await listAccounts();
  if (!accounts) return { ...out, skipped: items.length, error: 'No se pudieron leer las cuentas de Apify; por seguridad no se lanza.' };
  // Una cuenta puede tener varios portales: su hueco del mes se comparte.
  const ctx = new Map<string, { token: string | null; room: number; id: string | null }>();
  for (const source of new Set(items.map(i => i.actor.source))) {
    const account = accountOf(accounts, source), key = account?.id ?? '';
    if (ctx.has(key)) continue;
    const spent = await monthSpent(account ? account.id : accounts.ready ? null : undefined);
    const limit = account ? account.monthly_usd : await budgetLimitUsd();
    ctx.set(key, { id: account?.id ?? null, token: account && !account.enabled ? null : account ? await accountToken(account.id) : await apifyToken(), room: spent === null ? 0 : limit - spent });
  }
  const hookToken = await webhookToken();
  const hook = hookToken ? Buffer.from(JSON.stringify([{ eventTypes: ['ACTOR.RUN.SUCCEEDED', 'ACTOR.RUN.FAILED', 'ACTOR.RUN.TIMED_OUT', 'ACTOR.RUN.ABORTED'], requestUrl: `${publicBase}/api/apify/webhook?t=${hookToken}` }])).toString('base64') : '';
  if (![...ctx.values()].some(c => c.token)) return { ...out, skipped: items.length, error: 'No hay clave de Apify utilizable: guárdala en la pestaña APIs o activa su cuenta.' };
  let next = 0, stop: string | undefined;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++], c = ctx.get(accountOf(accounts, item.actor.source)?.id ?? '')!;
      if (stop || !c.token || c.room < item.capUsd || out.reserved_usd + item.capUsd > opts.roomUsd + 1e-9 || timeLeft(opts.deadline) < MIN_STEP_MS) { out.skipped++; continue; }
      c.room -= item.capUsd; out.reserved_usd += item.capUsd; // se aparta antes de esperar: dos trabajadores no gastan el mismo hueco
      const input = { ...(fillTemplate(item.actor.input_template, varsFor(item.actor, item.vars)) as Record<string, unknown>), ...inputExtrasFor(item.actor.actor) };
      const params = new URLSearchParams({ timeout: '300', maxItems: String(item.vars.max_items ?? item.actor.max_items), maxTotalChargeUsd: String(item.capUsd), ...(hook ? { webhooks: hook } : {}) });
      const response = await api(`/v2/acts/${actorPath(item.actor.actor)}/runs?${params}`, c.token, { method: 'POST', body: JSON.stringify(input) }).catch(() => null);
      const body = response ? await response.json().catch(() => null) : null;
      const run = response?.ok ? (body as { data?: { id?: string; defaultDatasetId?: string } } | null)?.data : undefined;
      if (!run?.id) {
        c.room += item.capUsd; out.reserved_usd -= item.capUsd;
        const error = response ? response.ok ? 'Apify no devolvió el identificador de la ejecución.' : apifyRejection(response.status, body) : 'Apify no respondió.';
        out.failed.push({ label: item.label, error });
        if (/HTTP 40[123]/.test(error)) stop = error; // cuenta sin saldo o clave rechazada: insistir no arregla nada
        continue;
      }
      const row = JSON.stringify({ org_id: ORG, actor_id: item.actor.id, run_id: run.id, dataset_id: run.defaultDatasetId ?? null, status: 'RUNNING', started_by: SWEEP_BY, query: item.label, cost_usd: item.capUsd, ...(c.id ? { account_id: c.id } : {}) });
      let saved = false;
      for (let attempt = 0; attempt < 2 && !saved; attempt++) saved = (await serviceRest('apify_runs', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: row }).catch(() => null))?.ok === true;
      if (saved) out.started++; else out.failed.push({ label: item.label, error: `Apify lanzó la ejecución ${run.id} pero no se pudo registrar.` });
    }
  };
  await Promise.all(Array.from({ length: Math.min(opts.concurrency ?? 6, items.length) }, worker));
  out.reserved_usd = Math.round(out.reserved_usd * 1e6) / 1e6;
  return { ...out, ...(stop ? { error: stop } : {}) };
}

// ---- elementos del dataset -> candidatos ----
/** Campo que unos actores dan como texto y otros como objeto (`employer: {name…}`, `description: {text, html}`): se toma la parte que toca. */
const part = (v: unknown, keys: string[]): unknown => v && typeof v === 'object' && !Array.isArray(v) ? keys.map(k => (v as Record<string, unknown>)[k]).find(x => typeof x === 'string' && x) ?? v : v;
const place = (v: unknown): unknown => { if (!v || typeof v !== 'object' || Array.isArray(v)) return v; const o = v as Record<string, unknown>; return typeof o.countryName === 'string' ? [o.city, o.countryName].filter(x => typeof x === 'string' && x).join(', ') : v; };
const payRange = (v: unknown): unknown => { if (!v || typeof v !== 'object') return undefined; const o = v as Record<string, unknown>; return o.min || o.max ? `${[...new Set([o.min, o.max].filter(Boolean))].join('–')} ${o.currencyCode ?? ''}${o.unitOfWork ? ` / ${String(o.unitOfWork).toLowerCase()}` : ''}`.trim() : undefined; };
const text = (v: unknown): string | null => typeof v === 'string' ? v : typeof v === 'number' ? String(v) : v && typeof v === 'object' ? Object.values(v as Record<string, unknown>).filter(x => typeof x === 'string' && x).join(', ') || null : null;
export function mapItem(item: Record<string, unknown>): Candidate | null {
  // Publicación de una red (sin campos de oferta de empleo): solo vale si ofrece trabajo de ventas; el texto va tal cual.
  const body = first(item, POST_TEXT_KEYS), isPost = typeof body === 'string' && !first(item, JOB_KEYS);
  // En una publicación el enlace del POST (permalink…) va antes que `url`, que en algunos actores es el del grupo; el del grupo es el último recurso.
  const url = text(first(item, isPost ? ['posturl', 'permalink', 'postlink', 'messageurl', 'contenturl', 'url', 'link', 'facebookurl'] : ['joburldirect', 'jobdirecturl', 'applyurl', 'joburl', 'jobpostingurl', 'url', 'link']));
  if (isPost) {
    const given = text(first(item, ['title'])); // `name` suele ser el grupo o el autor, no el puesto
    const title = given && given.length >= 5 ? given : headline(body as string);
    if (!title || !url || !offersSalesJob(`${title}\n${body as string}`)) return null;
    const user = first(item, ['user', 'author']), author = text(first(item, ['authorname', 'username', 'pagename', 'channelname', 'channel'])) ?? (user && typeof user === 'object' ? text((user as Record<string, unknown>).name) : text(user));
    return {
      external_id: text(first(item, ['postid', 'messageid', 'legacyid', 'id'])) ?? url, title, url, salary: null, company: null, location: null,
      description: body as string, posted_at: text(first(item, ['posteddate', 'postedat', 'publishedat', 'createdat', 'time', 'timestamp', 'date', 'created', 'createdutc'])),
      raw: { site: text(first(item, ['site', 'source', 'platform'])) ?? '', job_type: '', is_remote: false, provider: 'apify', kind: 'social_post', ...(author ? { author } : {}), item_keys: Object.keys(item).slice(0, 40).join(',') },
    };
  }
  const title = text(first(item, ['title', 'jobtitle', 'positiontitle', 'positionname', 'position', 'jobname', 'name']));
  if (!title || !url) return null;
  // Proyecto de marketplace (Workana, Freelancer…): el importe es un PRESUPUESTO por proyecto, no un
  // sueldo. La spec P04B lo prohíbe («salario/potencial no se infiere de presupuesto»), así que no se
  // rellena `salary`; el texto literal del presupuesto queda en `raw` sin disfrazarse.
  const isProject = first(item, ['projectid', 'budgetcurrency', 'ishourly']) !== undefined;
  const min = first(item, ['minamount', 'salarymin']), max = first(item, ['maxamount', 'salarymax']), cur = text(first(item, ['currency'])) ?? '€', interval = text(first(item, ['interval']));
  const structured = text(first(item, ['salary', 'salaryrange', 'salarydescription', 'compensation', 'wage']) ?? payRange(first(item, ['basesalary'])))
    ?? (isProject ? null : (min || max ? `${[min, max].filter(Boolean).join('–')} ${cur}${interval ? ` / ${interval}` : ''}` : null));
  return {
    external_id: text(first(item, ['id', 'jobid', 'jobkey', 'key', 'externalid', 'projectid', 'projectslug', 'slug'])) ?? url, title, url, salary: structured,
    company: text(part(first(item, ['company', 'companyname', 'employer', 'organization', 'hiringorganization']), ['name'])),
    location: text(place(first(item, ['location', 'joblocation', 'city', 'clientcountry']))),
    description: text(part(first(item, ['description', 'jobdescription', 'descriptiontext', 'snippet']), ['text'])),
    posted_at: text(first(item, ['dateposted', 'postedat', 'publishedat', 'posteddate', 'datepublished', 'published', 'date', 'created', 'listeddate'])),
    raw: { site: text(first(item, ['site', 'source', 'platform'])) ?? '', job_type: text(first(item, ['jobtype', 'employmenttype'])) ?? '', is_remote: first(item, ['isremote', 'remote']) === true, provider: 'apify', item_keys: Object.keys(item).slice(0, 40).join(','),
      ...(isProject ? { kind: 'freelance_project', budget_text: text(first(item, ['budget', 'budgetrange'])) } : {}) },
  };
}

// ---- recoger resultados (reanudable: guarda cuántos elementos lleva) ----
const DONE = new Set(['SUCCEEDED']); const FAILED = new Set(['FAILED', 'TIMED-OUT', 'ABORTED', 'TIMED_OUT']);
/**
 * Ofertas de la fuente vistas por primera vez desde `since` (aproximado: cuenta todas las nuevas de la fuente en el intervalo,
 * no solo las de esta ejecución). `null` = no se pudo contar: nunca se convierte en 0 (un hueco no es un cero).
 */
export async function newOffersSince(source: string, since: string): Promise<number | null> {
  return countExact([`org_id=eq.${ORG}`, `source=eq.${encodeURIComponent(source)}`, `first_seen_at=gte.${encodeURIComponent(since)}`]).catch(() => null);
}

export async function harvestRun(run: RunRow, actor: ActorRow, budgetMs = 40000): Promise<{ status: string; harvested: number; done: boolean; error?: string }> {
  // Se recoge con la cuenta que la pagó, aunque el portal haya cambiado de cuenta después.
  const token = run.account_id ? await accountToken(run.account_id) : await apifyToken(); if (!token) return { status: run.status, harvested: run.harvested, done: false, error: 'Sin clave de Apify.' };
  const info = await api(`/v2/actor-runs/${run.run_id}`, token);
  const patch = async (body: Record<string, unknown>) => (await serviceRest(`apify_runs?run_id=eq.${encodeURIComponent(run.run_id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body) }).catch(() => null))?.ok === true;
  // Apify borra las búsquedas antiguas: pasada una semana, un 404 no se va a arreglar. Se cierra diciéndolo y con el coste desconocido.
  if (info.status === 404 && Date.now() - Date.parse(run.started_at) > 7 * DAY_MS) {
    const error = 'Apify ya no conserva esta búsqueda: no se pudieron recoger sus resultados ni saber su coste.';
    return { status: 'ABORTED', harvested: run.harvested, done: await patch({ status: 'ABORTED', finished_at: new Date().toISOString(), error }), error };
  }
  if (!info.ok) return { status: run.status, harvested: run.harvested, done: false, error: `HTTP ${info.status}` };
  const data = (await info.json().catch(() => ({}))).data as { status?: string; statusMessage?: string; defaultDatasetId?: string; usageTotalUsd?: number } | undefined; const status = data?.status ?? run.status;
  if (FAILED.has(status)) { await patch({ status, finished_at: new Date().toISOString(), cost_usd: data?.usageTotalUsd ?? null, error: failureText(status, data?.statusMessage) }); return { status, harvested: run.harvested, done: true, error: status }; }
  if (!DONE.has(status)) return { status, harvested: run.harvested, done: false };
  const dataset = run.dataset_id ?? data?.defaultDatasetId; if (!dataset) { await patch({ status, finished_at: new Date().toISOString(), cost_usd: data?.usageTotalUsd ?? null, error: 'Sin dataset.' }); return { status, harvested: run.harvested, done: true, error: 'Sin dataset' }; }
  const started = Date.now(); let offset = run.harvested, harvested = run.harvested, finished = false, kept = 0, sampleKeys = '';
  while (Date.now() - started < budgetMs) {
    const page = await api(`/v2/datasets/${dataset}/items?clean=true&format=json&offset=${offset}&limit=${MAX_CANDIDATES}`, token);
    if (!page.ok) return { status, harvested, done: false, error: `Dataset HTTP ${page.status}` };
    const items = await page.json().catch(() => []) as Array<Record<string, unknown>>;
    if (!Array.isArray(items) || !items.length) { finished = true; break; }
    // El término de la ejecución se copia a cada oferta (`raw.query`): es lo que permite, días después, decidir qué término
    // trae aprobadas y cuál retirar. Sin esto, en Apify no hay cruce término → aprobadas y el ciclo diario (B4) sale «—».
    // `external_upsert` no sobrescribe `raw` al volver a ver la oferta: queda el término que la trajo.
    const mapped = items.map(mapItem).filter((c): c is Candidate => c !== null)
      .map(c => run.query ? { ...c, raw: { ...(c.raw ?? {}), query: run.query } } : c);
    kept += mapped.length; if (!sampleKeys && items[0] && typeof items[0] === 'object') sampleKeys = Object.keys(items[0]).slice(0, 14).join(', ');
    await ingest(actor.source, 'apify', mapped, `Apify ${actor.actor} · ${run.run_id}`);
    offset += items.length; harvested += items.length;
    if (!await patch({ harvested, items_total: harvested })) return { status, harvested, done: false, error: 'No se pudo guardar el avance; se reanuda desde el último punto guardado (la entrada es idempotente).' };
    if (items.length < MAX_CANDIDATES) { finished = true; break; }
  }
  // Cerrar la ejecución guarda su coste real (alimenta el tope mensual): si no se pudo guardar, NO se da por terminada y se reintenta.
  if (finished && !await patch({ status, harvested, items_total: harvested, finished_at: new Date().toISOString(), cost_usd: data?.usageTotalUsd ?? null, error: noKeptText(harvested - run.harvested, kept, sampleKeys) })) return { status, harvested, done: false, error: 'No se pudo guardar el cierre y el coste de la ejecución; se reintentará.' };
  // `items_new` va en un PATCH APARTE y opcional: si la migración 20261129 aún no está aplicada (o falla la lectura), el cierre y el coste
  // de una ejecución ya pagada NO se bloquean. Solo se anota si ninguna otra ejecución de la misma fuente se solapó (si no, el recuento
  // por fuente no se puede atribuir a esta ejecución y queda en null = desconocido).
  if (finished && run.started_by !== SWEEP_BY) {
    const [all, recent] = [await listActors(), await listRuns(40)];
    const peers = new Set((all ?? []).filter(a => a.source === actor.source && a.id !== actor.id).map(a => a.id));
    const overlapped = !all || !recent || recent.some(r => peers.has(r.actor_id) && Date.parse(r.started_at) >= Date.parse(run.started_at) - 3_600_000);
    const itemsNew = overlapped ? null : await newOffersSince(actor.source, run.started_at);
    if (itemsNew !== null) await patch({ items_new: itemsNew });
  }
  return { status, harvested, done: finished };
}

/** Llegaron elementos pero ninguno tenía título y enlace: se dice y se enseñan los campos del primero (la entrada está bien, el mapeo no). */
export const noKeptText = (items: number, kept: number, keys: string): string | null =>
  items > 0 && kept === 0 ? `Llegaron ${items} elemento(s) pero ninguno tenía título y enlace reconocibles${keys ? `. Campos del primero: ${keys}` : ''}.` : null;

/** Motivo guardado de una ejecución fallida: el mensaje de estado de Apify (por qué falló) en vez de solo «FAILED». */
export const failureText = (status: string, message?: string | null) => {
  const why = (message ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
  return why ? `La ejecución terminó como ${status}: ${why}` : `La ejecución terminó como ${status}.`;
};

export type HarvestResult = { status: string; harvested: number; done: boolean; error?: string };
export type AfterHarvest = (run: RunRow, actor: ActorRow, result: HarvestResult) => Promise<unknown>;
export async function harvestPending(budgetMs = 40000, after?: AfterHarvest): Promise<Array<{ run_id: string; status: string; harvested: number; done: boolean; error?: string; recovery?: unknown }>> {
  const [runs, actors] = await Promise.all([openRuns(), listActors()]); const out = []; const started = Date.now();
  for (const run of runs ?? []) {
    const actor = actors?.find(a => a.id === run.actor_id); if (!actor) continue;
    const left = budgetMs - (Date.now() - started); if (left < 3000) break;
    const result = await harvestRun(run, actor, left);
    // Gancho de recuperación: si la ejecución terminó mal o sin ofertas, quien llama puede lanzar un buscador alternativo.
    // Solo para lo del último día: cerrar una búsqueda antigua no debe gastar en otra nueva.
    const recovery = after && result.done && Date.now() - Date.parse(run.started_at) < DAY_MS ? await after(run, actor, result).catch(() => undefined) : undefined;
    out.push({ run_id: run.run_id, ...result, ...(recovery ? { recovery } : {}) });
  }
  return out;
}

// Cron diario: lanza los actores marcados como diarios (si hace más de 20 h de la última ejecución y hay presupuesto) y recoge lo pendiente.
export async function dailyApify(publicBase: string, opts: { start?: boolean; deadline?: number; skip?: (a: ActorRow) => boolean; after?: AfterHarvest } = {}) {
  const [actors, runs] = await Promise.all([listActors(), listRuns(60)]); const started: Array<{ actor: string; ok: boolean; error?: string }> = [];
  for (const a of opts.start === false ? [] : (actors ?? []).filter(x => x.schedule_daily && !opts.skip?.(x))) {
    if (runs?.some(r => r.actor_id === a.id && Date.now() - Date.parse(r.started_at) < 20 * 3600 * 1000)) continue;
    if (timeLeft(opts.deadline) < MIN_STEP_MS * 2) { started.push({ actor: a.actor, ok: false, error: 'Sin tiempo en el presupuesto del cron: se lanzará en la próxima ejecución.' }); continue; }
    const r = await startRun(a, 'cron', publicBase); started.push({ actor: a.actor, ok: r.ok, error: r.ok ? undefined : r.error });
  }
  const harvested = await harvestPending(Math.max(0, Math.min(25000, timeLeft(opts.deadline))), opts.after);
  return { started, harvested, ...(timeLeft(opts.deadline) < MIN_STEP_MS ? { truncated: true } : {}) };
}
