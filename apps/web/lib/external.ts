import { CORE_ROLE_FILTER } from './spendPlan';
import { enrich } from './offerScore';
import { callTimeout, timeLeft } from './cronBudget';
import { salaryFromText } from './salary';
import { guardedGet } from './urlGuard';
import { pagedRest, serviceRest } from './supabaseAuth';
import { monthStart } from './providerBudget';

// Fuentes externas (APIs con clave y recolectores programados). Los candidatos llegan tal cual los da la fuente.
// El texto guardado va anonimizado; el contacto se guarda APARTE y solo si el anuncio lo publica literalmente
// (decisión del propietario, sesión 88), nunca deducido. Nada es visible para una alumna hasta que las reglas
// o una persona lo aprueban.
export const ORG = 'cloud-wdc';
export type Contact = { emails: string[]; phones: string[] };
export type Candidate = { external_id: string; title: string; company?: string | null; location?: string | null; url: string; salary?: string | null; description?: string | null; posted_at?: string | null; raw?: Record<string, unknown>; apply_url?: string | null; company_url?: string | null; contact?: Contact | null };
export type ExternalOffer = { role?: string | null; spain?: boolean | null; score?: number; market?: string | null; market_basis?: string | null; currency?: string | null; apply_url?: string | null; company_url?: string | null; contact?: Contact | null; auto_review?: Record<string, unknown> | null; also_seen?: string[]; raw?: Record<string, unknown>; id: string; source: string; external_id: string; title: string; company: string | null; location: string | null; url: string; salary: string | null; description: string | null; posted_at: string | null; first_seen_at: string; last_seen_at: string; expires_at: string; editorial_status: string; verified_at: string | null; verified_result: string | null; ai_review?: Record<string, unknown> | null };
export const SOURCE_RE = /^[a-z0-9-]{2,40}$/;
/** Fuente interna donde el cron anota sus etapas: no es un portal y no aparece como fuente de ofertas. */
export const CRON_LOG_SOURCE = 'cron-waterfall';
/** Plan de la automejora (`autotuneStore.ts`): una fila por pasada, solo de añadir. */
export const TUNE_LOG_SOURCE = 'autotune';
/** Registros internos: no son fuentes de ofertas y no salen en recuentos ni listas. */
export const isLogSource = (source: string) => source === CRON_LOG_SOURCE || source === TUNE_LOG_SOURCE;
export const MAX_CANDIDATES = 300;
// Revisores que NO son personas. Sus decisiones se cuentan aparte: si se confunden con las humanas, el panel
// infla «decisiones humanas» y el acuerdo IA-persona compara a la IA consigo misma.
export const MACHINE_REVIEWERS = ['ai-review', 'auto-vigencia', 'auto-reglas', 'auto-excepcion', 'auto-retira'] as const;
/** ¿La decisión la tomó una persona? Sólo entonces cuenta como contraste humano. */
export const isHumanReviewer = (by: string | null | undefined): boolean => Boolean(by) && !(MACHINE_REVIEWERS as readonly string[]).includes(by as string);
// Revisores automáticos que APROBAN (ponen la oferta delante de una alumna): las reglas y la IA. Los otros tres
// no aprueban —`auto-vigencia` y `auto-retira` retiran, `auto-excepcion` manda a la cola humana—, así que no gastan cupo.
export const APPROVAL_REVIEWERS = ['auto-reglas', 'ai-review'] as const;
const STATUSES = ['draft', 'needs_review', 'approved', 'published', 'withdrawn'];

const clip = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const t = String(v).replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : null;
};
// Sin datos personales: se eliminan correos y teléfonos del texto y las etiquetas HTML.
export const scrub = (text: string) => text
  .replace(/<[^>]+>/g, ' ')
  .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[correo omitido]')
  .replace(/(?<![\w/])(?:\+?\d[\d\s().-]{7,}\d)(?![\w/])/g, '[teléfono omitido]')
  .replace(/\s+/g, ' ').trim();
const RAW_KEYS = ['site', 'job_type', 'is_remote', 'job_level', 'listing_type', 'provider', 'category', 'item_keys', 'kind', 'author', 'query'];

// URL canónica: sin fragmento ni parámetros de seguimiento (utm_*, fbclid, gclid...), para no duplicar el mismo anuncio.
const TRACKING = /^(utm_.*|fbclid|gclid|msclkid|mc_[a-z]+|trk|trackingid|refid|ref|source)$/i;
export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw); u.hash = '';
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.searchParams.sort();
    return u.href.length <= 1000 ? u.href : raw;
  } catch { return raw; }
}

// ---- Candidatura y contacto -------
// Portales y agregadores: un enlace a uno de ellos es el anuncio, no la web de la empresa. Se excluyen
// para no etiquetar un portal como «web de la empresa»; los ATS (Greenhouse, Lever, Teamtailor…) sí
// cuentan, porque ahí es donde la empresa recibe la candidatura.
const BOARD_HOSTS = [
  'infojobs.net', 'linkedin.com', 'indeed.com', 'indeed.es', 'glassdoor.com', 'glassdoor.es', 'jooble.org',
  'adzuna.es', 'adzuna.com', 'google.com', 'trabajo.org', 'jobleads.com', 'bebee.com', 'talent.com',
  'jobtoday.com', 'computrabajo.com', 'computrabajo.es', 'bumeran.com', 'occ.com.mx', 'workana.com', 'upwork.com',
  'freelancer.com', 'freelancer.es', 'fiverr.com', 'malt.es', 'malt.com', 'weworkremotely.com', 'remoteok.com',
  'remotive.com', 'himalayas.app', 'jobicy.com', 'arbeitnow.com', 'getonbrd.com', 'torre.ai', 'welcometothejungle.com',
  'jobfluent.com', 'europelanguagejobs.com', 'ziprecruiter.com', 'simplyhired.com', 'infoempleo.com', 'trabajos.com',
];
const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const isBoard = (url: string) => { const host = hostOf(url); return !host || BOARD_HOSTS.some(b => host === b || host.endsWith(`.${b}`)); };
const HTTP_IN_TEXT = /https?:\/\/[^\s<>"'`)\]]+/gi;

/** Primera web publicada en el anuncio que no sea un portal de empleo. Literal: si no aparece, no hay. */
export function companyUrlIn(...texts: Array<string | null | undefined>): string | null {
  for (const text of texts) {
    for (const match of (text ?? '').matchAll(HTTP_IN_TEXT)) {
      const url = match[0].replace(/[.,;:]+$/, '');
      if (!isBoard(url)) return url.slice(0, 1000);
    }
  }
  return null;
}

// Contacto publicado en el anuncio (decisión del propietario: se muestra tal cual). Solo corporativo
// en la práctica —los anuncios publican «rrhh@empresa.com» o un móvil de selección—, nunca se deduce
// ni se completa con datos de otra fuente. Se lee del texto ORIGINAL, antes de anonimizarlo.
const EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]{2,}/g;
const PHONE = /(?<![\w/])(?:\+?\d[\d\s().-]{7,}\d)(?![\w/])/g;
export function contactsIn(text?: string | null): Contact | null {
  if (!text) return null;
  const uniq = (list: string[]) => [...new Set(list.map(s => s.trim()).filter(Boolean))];
  const emails = uniq((text.match(EMAIL) ?? []).filter(e => !/\.(png|jpe?g|gif|webp|svg)$/i.test(e))).slice(0, 2);
  // Una lista de teléfonos separados por espacios no debe leerse como un número larguísimo: si el
  // candidato pasa de 13 dígitos, se parte por espacios y se queda cada número de 9 o más.
  const phones = uniq((text.match(PHONE) ?? []).flatMap(chunk => (chunk.replace(/\D/g, '').length > 13 ? chunk.split(/\s+/) : [chunk]))
    .filter(p => p.replace(/\D/g, '').length >= 9 && p.replace(/\D/g, '').length <= 13)).slice(0, 2);
  return emails.length || phones.length ? { emails, phones } : null;
}

export type Rejection = 'no_objeto' | 'sin_id' | 'sin_titulo' | 'sin_url' | 'url_no_http';
export function classify(input: unknown): { candidate: Candidate } | { reason: Rejection } {
  if (!input || typeof input !== 'object') return { reason: 'no_objeto' };
  const c = input as Record<string, unknown>;
  const external_id = clip(c.external_id, 200), title = clip(c.title, 200), url0 = clip(c.url, 1000);
  if (!external_id) return { reason: 'sin_id' };
  if (!title) return { reason: 'sin_titulo' };
  if (!url0) return { reason: 'sin_url' };
  if (!/^https?:\/\/[^\s]+$/i.test(url0)) return { reason: 'url_no_http' };
  const url = normalizeUrl(url0);
  let posted_at: string | null = null;
  if (typeof c.posted_at === 'string' && c.posted_at) { const t = Date.parse(c.posted_at); if (Number.isFinite(t)) posted_at = new Date(t).toISOString(); }
  const description = typeof c.description === 'string' ? scrub(c.description).slice(0, 6000) || null : null;
  const rawIn = c.raw && typeof c.raw === 'object' ? c.raw as Record<string, unknown> : {};
  const raw = Object.fromEntries(Object.entries(rawIn).filter(([k, v]) => RAW_KEYS.includes(k) && ['string', 'number', 'boolean'].includes(typeof v)).map(([k, v]) => [k, k === 'item_keys' && typeof v === 'string' ? v.slice(0, 400) : (k === 'author' || k === 'query') && typeof v === 'string' ? v.slice(0, 120) : v]));
  // Sin salario estructurado, se rescata la frase literal del texto (solo con importe en € y periodo o bruto/neto).
  const salary = clip(c.salary, 200) ?? (typeof c.description === 'string' ? salaryFromText(c.description) : null);
  // Enlace de candidatura propio (SerpApi lo da en apply_options; otros portales, en su campo).
  const applyRaw = clip(c.apply_url, 1000);
  const apply_url = applyRaw && /^https?:\/\/[^\s]+$/i.test(applyRaw) ? applyRaw : null;
  const company_url = companyUrlIn(typeof c.description === 'string' ? c.description : null, clip(c.company_url, 1000));
  const contact = contactsIn(typeof c.description === 'string' ? c.description : null);
  return { candidate: { external_id, title, company: clip(c.company, 200), location: clip(c.location, 200), url, salary, description, posted_at, raw, apply_url, company_url, contact } };
}
export const sanitize = (input: unknown): Candidate | null => { const r = classify(input); return 'candidate' in r ? r.candidate : null; };

// Guardado resistente: lotes de 100, 2 reintentos con espera ante 5xx/red y, si un lote sigue fallando, fila a fila para
// aislar la oferta mala. Nunca se pierde un lote entero por una fila ni se oculta lo que sí se guardó.
const CHUNK = 100;
async function upsertRows(source: string, rows: Array<Record<string, unknown>>, sleep: (ms: number) => Promise<void>): Promise<number> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await serviceRest('rpc/external_upsert', { method: 'POST', body: JSON.stringify({ p_org: ORG, p_source: source, p_rows: rows }) });
      if (response.ok) return Number(await response.json().catch(() => 0)) || 0;
      if (response.status < 500 && response.status !== 429) break; // error de datos: reintentar no ayuda
    } catch { /* red: se reintenta */ }
    if (attempt < 2) await sleep(300 * 2 ** attempt);
  }
  return -1;
}
export async function saveCandidates(source: string, rows: Array<Record<string, unknown>>, sleep: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms))): Promise<{ accepted: number; failed: number }> {
  let accepted = 0, failed = 0;
  for (let i = 0; i < rows.length; i += CHUNK) {
    const chunk = rows.slice(i, i + CHUNK);
    const n = await upsertRows(source, chunk, sleep);
    if (n >= 0) { accepted += n; continue; }
    for (const row of chunk) { const one = await upsertRows(source, [row], sleep); if (one >= 0) accepted += one; else failed++; }
  }
  return { accepted, failed };
}

// Estricta: null = no se pudo leer. Quien decide qué ve una alumna o qué se guarda trata «no se sabe» como pausada (falla cerrado).
export async function pausedSourcesStrict(): Promise<Set<string> | null> {
  const response = await serviceRest(`source_settings?org_id=eq.${ORG}&enabled=eq.false&select=source`).catch(() => null);
  const rows = response?.ok ? await response.json().catch(() => null) : null;
  return Array.isArray(rows) ? new Set(rows.map((r: { source: string }) => r.source)) : null;
}

/** Igual que la estricta, pero para quien solo pinta: si no se pudo leer, «ninguna pausada». */
export const pausedSources = async (): Promise<Set<string>> => (await pausedSourcesStrict()) ?? new Set();

export async function setSourceEnabled(source: string, enabled: boolean, by: string): Promise<boolean> {
  if (!SOURCE_RE.test(source)) return false;
  const response = await serviceRest('source_settings?on_conflict=org_id,source', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ org_id: ORG, source, enabled, updated_by: by, updated_at: new Date().toISOString() }),
  });
  return response.ok;
}

/**
 * Orden personalizado de vías por fuente. `null` = no se pudo leer (no es «sin overrides»): el panel
 * sigue usando el orden por coste y lo declara. La columna vive en `source_settings.route_order`;
 * su migración está escrita y sin aplicar, así que en una base antigua esto devuelve `null`.
 */
export async function routeOrders(): Promise<Record<string, string[]> | null> {
  const response = await serviceRest(`source_settings?org_id=eq.${ORG}&select=source,route_order&limit=500`);
  if (!response.ok) return null;
  const rows = await response.json().catch(() => null);
  if (!Array.isArray(rows)) return null;
  const out: Record<string, string[]> = {};
  for (const row of rows as Array<{ source?: unknown; route_order?: unknown }>) {
    if (typeof row.source !== 'string' || !Array.isArray(row.route_order)) continue;
    if (row.route_order.every(id => typeof id === 'string')) out[row.source] = row.route_order as string[];
  }
  return out;
}

/** Guarda el orden de una fuente sin tocar su estado de pausa. `false` = no se pudo escribir. */
export async function setSourceRouteOrder(source: string, order: string[], by: string): Promise<boolean> {
  if (!SOURCE_RE.test(source) || order.length > 20 || new Set(order).size !== order.length) return false;
  if (order.some(id => typeof id !== 'string' || !/^[a-z0-9-]{2,40}:[a-z]+$/.test(id))) return false;
  // Se lee el estado actual para no reactivar una fuente pausada al hacer el upsert.
  const current = await serviceRest(`source_settings?org_id=eq.${ORG}&source=eq.${source}&select=enabled&limit=1`);
  if (!current.ok) return false;
  const rows = await current.json().catch(() => null) as Array<{ enabled?: unknown }> | null;
  if (!Array.isArray(rows)) return false;
  const enabled = typeof rows[0]?.enabled === 'boolean' ? rows[0].enabled : true;
  const response = await serviceRest('source_settings?on_conflict=org_id,source', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ org_id: ORG, source, enabled, route_order: order, updated_by: by, updated_at: new Date().toISOString() }),
  });
  return response.ok;
}

/**
 * Anota un gasto de proveedor sin tocar el catálogo. Se usa en las pruebas de clave: la petición se
 * cobra aunque no traiga ofertas, así que tiene que sumar al tope mensual igual que una ruta real.
 * Devuelve `false` si la nota no se pudo guardar; el llamador no debe dar el gasto por contado.
 */
export async function recordSpend(source: string, via: string, note: string): Promise<boolean> {
  if (!SOURCE_RE.test(source)) return false;
  // Sin respuesta (red, espera agotada) es «no anotado», no una excepción: los llamadores la invocan dentro
  // de un `catch` para no perder el gasto de una llamada ya cobrada, y lanzar aquí sustituiría su error real
  // por el de la nota. Un `false` hace que el mensaje lo declare.
  const response = await serviceRest('external_ingest_runs', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ org_id: ORG, source, via, received: 0, accepted: 0, rejected: 0, note }),
  }).catch(() => null);
  return Boolean(response?.ok);
}

export async function ingest(source: string, via: string, candidates: unknown[], note?: string): Promise<{ received: number; accepted: number; rejected: number; paused?: boolean; noted: boolean }> {
  // Una fuente pausada no entra: se registra el intento para que se vea en el panel.
  const paused = await pausedSourcesStrict();
  if (!paused || paused.has(source)) {
    const received = Math.min(candidates.length, MAX_CANDIDATES);
    const written = await serviceRest('external_ingest_runs', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ org_id: ORG, source, via, received, accepted: 0, rejected: received, note: 'Fuente pausada: no se guardó nada' }) }).catch(() => null);
    return { received, accepted: 0, rejected: received, paused: true, noted: Boolean(written?.ok) };
  }
  const reasons: Record<string, number> = {};
  const clean: Candidate[] = [];
  for (const input of candidates.slice(0, MAX_CANDIDATES)) {
    const r = classify(input);
    if ('candidate' in r) clean.push(r.candidate); else reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  }
  // Mismo anuncio dos veces en el lote (por id o por URL canónica): se queda el último.
  const byUrl = new Map(clean.map(c => [c.url, c]));
  const unique = [...new Map([...byUrl.values()].map(c => [c.external_id, c])).values()];
  let accepted = 0, failed = 0;
  if (unique.length) {
    // Perfil, España, puntuación y huella (para ordenar y deduplicar entre fuentes) se calculan al entrar.
    const rows = unique.map(c => ({ ...c, ...enrich(c) }));
    ({ accepted, failed } = await saveCandidates(source, rows));
    if (failed === rows.length) throw new Error('No se pudo guardar los candidatos.');
  }
  const received = Math.min(candidates.length, MAX_CANDIDATES);
  const discarded = Object.entries(reasons).map(([k, v]) => `${k}:${v}`).join(' ');
  const notes = [note, discarded && `descartadas ${discarded}`, failed && `${failed} fila(s) no se pudieron guardar`].filter(Boolean).join(' · ') || null;
  // El gasto de un proveedor se deriva de ESTA nota: se consume el resultado de la escritura para que el
  // llamador pueda declarar un gasto que no quedó anotado en vez de darlo por contado.
  const written = await serviceRest('external_ingest_runs', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ org_id: ORG, source, via, received, accepted, rejected: received - accepted, note: notes }) }).catch(() => null);
  return { received, accepted, rejected: received - accepted, noted: Boolean(written?.ok) };
}

const COLS = 'role,spain,score,also_seen,raw,id,source,external_id,title,company,location,url,salary,description,posted_at,first_seen_at,last_seen_at,expires_at,editorial_status,verified_at,verified_result,ai_review,market,market_basis,currency,apply_url,company_url,contact,auto_review';
export async function listOffers(opts: { statuses?: string[]; source?: string; limit?: number; offset?: number; onlyLive?: boolean; byScore?: boolean }): Promise<ExternalOffer[] | null> {
  // `id` como último criterio: sin él, dos filas empatadas en puntuación y fecha pueden repetirse o
  // saltarse entre páginas.
  const q = [`org_id=eq.${ORG}`, `select=${COLS}`, opts.byScore ? 'order=score.desc,posted_at.desc.nullslast,id.asc' : 'order=posted_at.desc.nullslast,first_seen_at.desc,id.asc', `limit=${Math.min(opts.limit ?? 200, 1000)}`];
  if (opts.offset && opts.offset > 0) q.push(`offset=${Math.floor(opts.offset)}`);
  if (opts.statuses?.length) q.push(`editorial_status=in.(${opts.statuses.filter(x => STATUSES.includes(x)).join(',')})`);
  if (opts.source) q.push(`source=eq.${encodeURIComponent(opts.source)}`);
  if (opts.onlyLive) q.push(`expires_at=gt.${encodeURIComponent(new Date().toISOString())}`);
  const response = await serviceRest(`external_offers?${q.join('&')}`);
  const rows = response.ok ? await response.json().catch(() => null) : null;
  return Array.isArray(rows) ? rows : null;
}

export type SourceStat = { source: string; live: number; approved: number; last_seen: string | null };

// Recuento exacto que hace la BASE: `count=exact` sin traer filas (la consulta pide una sola). Devuelve `null` si
// la lectura falla: un fallo no se publica como 0.
/** Recuento exacto de ofertas con esos filtros PostgREST; `null` si no se pudo contar (un hueco, no un cero). */
export async function countExact(filters: string[]): Promise<number | null> {
  const response = await serviceRest(`external_offers?${filters.join('&')}&select=id&limit=1`, { headers: { Prefer: 'count=exact' } });
  if (!response.ok) return null;
  const total = Number((response.headers.get('content-range') ?? '').split('/')[1]);
  return Number.isFinite(total) ? total : null;
}

// Nombres de fuente sin leer la tabla entera: los que tienen ejecuciones de ingesta recientes, los pausados a
// propósito y los de las ofertas más recientes. Una fuente que ni ingiere ni tiene ofertas recientes no aporta
// nada a la tabla; si vuelve a recoger, aparece sola.
async function sourceNames(): Promise<string[] | null> {
  const json = (r: Response) => r.ok ? r.json().catch(() => null) : null;
  const [runs, paused, recent] = await Promise.all([
    serviceRest(`external_ingest_runs?org_id=eq.${ORG}&select=source&order=created_at.desc&limit=500`).then(json).catch(() => null),
    pausedSources(),
    serviceRest(`external_offers?org_id=eq.${ORG}&select=source&order=first_seen_at.desc&limit=200`).then(json).catch(() => null),
  ]);
  if (!Array.isArray(recent) || !Array.isArray(runs)) return null;
  const names = new Set<string>(paused);
  for (const row of [...runs, ...recent]) {
    const source = (row as { source?: unknown } | null)?.source;
    if (typeof source === 'string' && SOURCE_RE.test(source) && !isLogSource(source)) names.add(source);
  }
  return [...names].sort();
}

// Cifras por fuente para el panel («Activas» y «Aprobadas»), exactas aunque la tabla tenga miles de filas.
// Antes se traían hasta 5.000 filas y se contaban en memoria: por encima de esa cifra el panel se quedaba corto
// sin decirlo. Ahora son dos recuentos por fuente (filas vivas y de ellas las aprobadas/publicadas) más el último
// avistamiento, que viaja en la misma respuesta del recuento de vivas.
export async function statsBySource(): Promise<SourceStat[] | null> {
  const names = await sourceNames();
  if (!names) return null;
  const now = encodeURIComponent(new Date().toISOString());
  const stats = await Promise.all(names.map(async source => {
    const base = [`org_id=eq.${ORG}`, `source=eq.${encodeURIComponent(source)}`];
    const liveQuery = [...base, `expires_at=gt.${now}`].join('&');
    const [liveResponse, approved] = await Promise.all([
      serviceRest(`external_offers?${liveQuery}&select=last_seen_at&order=last_seen_at.desc&limit=1`, { headers: { Prefer: 'count=exact' } }),
      countExact([...base, `expires_at=gt.${now}`, 'editorial_status=in.(approved,published)']),
    ]);
    const live = liveResponse.ok ? Number((liveResponse.headers.get('content-range') ?? '').split('/')[1]) : NaN;
    if (!Number.isFinite(live) || approved === null) return null;
    const rows = await liveResponse.json().catch(() => null) as Array<{ last_seen_at?: string }> | null;
    return { source, live, approved, last_seen: Array.isArray(rows) && rows[0]?.last_seen_at ? rows[0].last_seen_at : null };
  }));
  // Si una fuente no se pudo contar, el resultado entero es desconocido: una suma incompleta se lee como total.
  return stats.some(stat => stat === null) ? null : stats as SourceStat[];
}

// Ofertas APROBADAS por fuente desde una fecha: de lo que trajo cada portal, lo que el propietario validó. Es la
// medida con la que se reparte el gasto, comparada con el coste de las ejecuciones del mismo periodo. `null` = no
// se pudo contar alguna (hueco declarado, nunca cero).
export async function approvedBySource(sources: string[], since: string): Promise<Record<string, number> | null> {
  const counts = await Promise.all(sources.map(async source => {
    const n = await countExact([`org_id=eq.${ORG}`, `source=eq.${encodeURIComponent(source)}`,
      `first_seen_at=gte.${encodeURIComponent(since)}`, 'editorial_status=in.(approved,published)', CORE_ROLE_FILTER]);
    return [source, n] as const;
  }));
  // Un solo recuento fallido invalida el conjunto: una suma incompleta se leería como rendimiento real.
  if (counts.some(([, n]) => n === null)) return null;
  return Object.fromEntries(counts as Array<[string, number]>);
}

// Anuncios vivos que además se vieron en otra fuente (`also_seen` no vacío). Es la medida de cuánta
// atribución es «primera fuente que lo vio» y no exclusividad. `null` = no se pudo contar (hueco, no cero).
export async function sharedLiveOffers(): Promise<number | null> {
  const now = encodeURIComponent(new Date().toISOString());
  return countExact([`org_id=eq.${ORG}`, `expires_at=gt.${now}`, 'also_seen=not.eq.%7B%7D']);
}

export type CompanyReviewHistory = { byCode: Record<string, string>; byHost: Record<string, string>; bySource: Record<string, string>; unknown: boolean };

/**
 * Última revisión por empresa usando SOLO datos ya guardados: la nota de la ejecución manual
 * (`company:<code>`) y, como respaldo para notas antiguas, la última vez que se vio una oferta de su
 * dominio. No hay tabla ni columna nueva; si una de las dos lecturas falla, `unknown` lo declara y el
 * panel no convierte un hueco en «nunca revisada».
 */
export async function companyReviewHistory(sources: string[] = []): Promise<CompanyReviewHistory> {
  const hostOf = (value: string) => { try { return new URL(value).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
  // La revisión automática de un ATS no deja una oferta si la bolsa está vacía, pero sí una ejecución.
  // Se piden solo las fuentes de la lista de empresas (no toda la tabla) para no traer el histórico de
  // Apify/SerpApi entero; sin lista se mantiene la lectura antigua de la fuente 'company'.
  const wanted = [...new Set(sources)].filter(source => SOURCE_RE.test(source));
  const runFilter = wanted.length ? `source=in.(${wanted.join(',')})` : 'source=eq.company';
  const [runs, offers] = await Promise.all([
    pagedRest<{ source: string; note: string | null; created_at: string }>(
      `external_ingest_runs?org_id=eq.${ORG}&${runFilter}&select=source,note,created_at`,
      'created_at.desc', Number.POSITIVE_INFINITY,
    ),
    pagedRest<{ url: string; last_seen_at: string }>(
      `external_offers?org_id=eq.${ORG}&source=eq.company&select=url,last_seen_at`,
      'last_seen_at.desc', Number.POSITIVE_INFINITY,
    ),
  ]);
  const byCode: Record<string, string> = {};
  const byHost: Record<string, string> = {};
  const bySource: Record<string, string> = {};
  for (const row of runs?.rows ?? []) {
    const code = /company:([a-z0-9-]{2,40})/.exec(row.note ?? '')?.[1];
    if (code && (!byCode[code] || row.created_at > byCode[code])) byCode[code] = row.created_at;
    if (row.source && (!bySource[row.source] || row.created_at > bySource[row.source])) bySource[row.source] = row.created_at;
  }
  for (const row of offers?.rows ?? []) {
    const host = hostOf(row.url);
    if (host && (!byHost[host] || row.last_seen_at > byHost[host])) byHost[host] = row.last_seen_at;
  }
  return { byCode, byHost, bySource, unknown: !runs || !offers };
}

export async function recentRuns(limit = 8): Promise<Array<{ source: string; via: string; received: number; accepted: number; note: string | null; created_at: string }> | null> {
  const response = await serviceRest(`external_ingest_runs?org_id=eq.${ORG}&select=source,via,received,accepted,note,created_at&order=created_at.desc&limit=${limit}`);
  const rows = response.ok ? await response.json().catch(() => null) : null;
  return Array.isArray(rows) ? rows : null;
}

/**
 * Todas las ejecuciones desde el día 1 del mes, paginadas hasta la última página. No se usa
 * `recentRuns(200)`: a mitad de mes las 200 últimas pueden dejar fuera gasto real y autorizar de más.
 * Tampoco hay un tope artificial de 10.000 filas: si una página falla, devuelve `null` y los topes fallan
 * cerrados en vez de sumar una parte como si fuera el total.
 */
export async function runsThisMonth(now = new Date()): Promise<Array<{ note: string | null }> | null> {
  const since = encodeURIComponent(monthStart(now));
  const page = await pagedRest<{ note: string | null }>(
    `external_ingest_runs?org_id=eq.${ORG}&source=neq.${TUNE_LOG_SOURCE}&created_at=gte.${since}&select=note`,
    'created_at.asc', Number.POSITIVE_INFINITY,
  );
  return page && !page.truncated ? page.rows : null;
}

export async function setStatus(ids: string[], status: string, by: string): Promise<number | null> {
  if (!STATUSES.includes(status) || !ids.length || ids.length > 200 || ids.some(i => !/^[0-9a-f-]{36}$/.test(i))) return null;
  const response = await serviceRest(`external_offers?org_id=eq.${ORG}&id=in.(${ids.join(',')})`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ editorial_status: status, reviewed_by: by, reviewed_at: new Date().toISOString() }),
  });
  const rows = response.ok ? await response.json().catch(() => null) : null;
  return Array.isArray(rows) ? rows.length : null;
}

// Comprobación de vigencia: un GET acotado; solo «open» si responde 200 y el contenido nombra el título o la empresa.
export async function verifyOffer(id: string, timeoutMs = 10000): Promise<{ id: string; result: 'open' | 'closed' | 'unknown'; reason: string } | null> {
  const found = await listOffersById(id);
  if (!found) return null;
  let result: 'open' | 'closed' | 'unknown' = 'unknown'; let reason = 'network_unreachable';
  // Allowlist + sin IP literales + sin seguir redirecciones: una URL fuera de la allowlist o interna nunca recibe la petición.
  const got = await guardedGet(found.url, { timeoutMs });
  if (!got.ok) reason = got.reason === 'red' ? 'network_unreachable' : `url_no_permitida_${got.reason}`;
  else if (got.status === 404 || got.status === 410) { result = 'closed'; reason = 'job_not_found'; }
  else if (got.status === 403 || got.status === 429) reason = 'source_blocked';
  else if (got.status >= 300 && got.status < 400) reason = 'redirect_without_verification';
  else if (got.status >= 200 && got.status < 300) {
    const body = got.text.slice(0, 200000).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const fold = (t: string | null) => (t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const hit = (fold(found.title).length >= 5 && body.includes(fold(found.title))) || (fold(found.company).length >= 3 && body.includes(fold(found.company)));
    if (hit) { result = 'open'; reason = 'content_matches'; } else reason = 'content_not_corroborated';
  } else reason = `http_${got.status}`;
  await serviceRest(`external_offers?org_id=eq.${ORG}&id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ verified_at: new Date().toISOString(), verified_result: result }) });
  return { id, result, reason };
}
async function listOffersById(id: string): Promise<ExternalOffer | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const response = await serviceRest(`external_offers?org_id=eq.${ORG}&id=eq.${id}&select=${COLS}&limit=1`);
  const rows = response.ok ? await response.json().catch(() => []) : [];
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}

// Vigencia automática: verifica las ofertas aprobadas que llevan más de 48 h sin comprobarse y retira las que el
// origen da por cerradas (404/410). Solo cierra; nunca aprueba nada. Se llama desde el cron diario.
export async function refreshVigencia(max = 20, deadline?: number): Promise<{ checked: number; withdrawn: number; failed?: number; truncated?: boolean }> {
  const stale = encodeURIComponent(new Date(Date.now() - 48 * 3600 * 1000).toISOString());
  const response = await serviceRest(`external_offers?org_id=eq.${ORG}&editorial_status=in.(approved,published)&or=(verified_at.is.null,verified_at.lt.${stale})&select=id&order=verified_at.asc.nullsfirst&limit=${max}`);
  const rows = response.ok ? await response.json().catch(() => []) as Array<{ id: string }> : [];
  const queue = Array.isArray(rows) ? rows.map(r => r.id) : [];
  const closed: string[] = []; let checked = 0, truncated = false;
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      // El reloj gobierna cada comprobación: sin tiempo no se empieza otra. Las más antiguas van primero, así que mañana se continúa.
      if (timeLeft(deadline) < 1500) { truncated = true; return; }
      const verdict = await verifyOffer(id, callTimeout(10000, deadline));
      if (verdict) { checked++; if (verdict.result === 'closed') closed.push(id); }
    }
  }));
  let withdrawn = 0, failed = 0;
  if (closed.length) {
    const done = await setStatus(closed, 'withdrawn', 'auto-vigencia');
    if (done === null) {
      // Escritura fallida: no se cuenta como hecha y se libera la marca de verificación para reintentar en la próxima ejecución.
      failed = closed.length;
      await serviceRest(`external_offers?org_id=eq.${ORG}&id=in.(${closed.join(',')})`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ verified_at: null, verified_result: null }) }).catch(() => undefined);
    } else withdrawn = done;
  }
  return { checked, withdrawn, ...(failed ? { failed } : {}), ...(truncated ? { truncated } : {}) };
}

// ---- Escala: filtros, orden y paginación en el servidor (miles de ofertas) ----
export type PageQuery = { status?: string; source?: string; role?: string; spain?: boolean; minScore?: number; ai?: 'human' | 'withdraw' | 'approve' | 'none'; q?: string; sort?: 'score' | 'recent'; limit?: number; offset?: number; /** Solo lo aprobado por reglas o IA en las últimas N horas (1-168). */ autoHours?: number };

function pageFilters(p: PageQuery): string[] {
  const f = [`org_id=eq.${ORG}`, `expires_at=gt.${encodeURIComponent(new Date().toISOString())}`];
  if (p.status && STATUSES.includes(p.status)) f.push(`editorial_status=eq.${p.status}`);
  if (p.source && SOURCE_RE.test(p.source)) f.push(`source=eq.${p.source}`);
  if (p.role === 'none') f.push('role=is.null'); else if (p.role && /^[a-z_]{2,30}$/.test(p.role)) f.push(`role=eq.${p.role}`);
  if (p.spain) f.push('spain=is.true');
  if (p.minScore && p.minScore > 0) f.push(`score=gte.${Math.min(100, Math.floor(p.minScore))}`);
  // Filtro por lo que decidiría el revisor IA: «human» = cola humana (revisión pendiente de una persona).
  if (p.ai === 'none') f.push('ai_review=is.null'); else if (p.ai) f.push(`ai_review->>would_decide=eq.${p.ai}`);
  if (p.autoHours && p.autoHours > 0) f.push('reviewed_by=like.auto-*', `reviewed_at=gte.${encodeURIComponent(new Date(Date.now() - Math.min(168, Math.floor(p.autoHours)) * 3600_000).toISOString())}`);
  const q = (p.q ?? '').replace(/[^\p{L}\p{N} .-]/gu, ' ').trim().slice(0, 60);
  if (q) f.push(`or=(title.ilike.*${encodeURIComponent(q)}*,company.ilike.*${encodeURIComponent(q)}*)`);
  return f;
}

export async function listOffersPage(p: PageQuery): Promise<{ rows: ExternalOffer[]; total: number | null } | null> {
  const limit = Math.min(Math.max(p.limit ?? 50, 1), 200), offset = Math.max(p.offset ?? 0, 0);
  const order = p.sort === 'recent' ? 'posted_at.desc.nullslast,first_seen_at.desc' : 'score.desc,posted_at.desc.nullslast';
  const response = await serviceRest(`external_offers?${[...pageFilters(p), `select=${COLS}`, `order=${order}`, `limit=${limit}`, `offset=${offset}`].join('&')}`, { headers: { Prefer: 'count=exact' } });
  if (!response.ok) return null;
  const rows = await response.json().catch(() => null);
  if (!Array.isArray(rows)) return null;
  const header = Number((response.headers.get('content-range') ?? '').split('/')[1]);
  // Sin `Content-Range` el tamaño de la página NO es el total (era el fallo) y repetir la consulta tampoco lo
  // inventa: se declara desconocido (`null`) y el panel pinta «—» en vez de un número falso.
  return { rows, total: Number.isFinite(header) ? header : null };
}

export async function countsByStatus(): Promise<Record<string, number> | null> {
  const out: Record<string, number> = {};
  const results = await Promise.all(STATUSES.map(async st => {
    const r = await serviceRest(`external_offers?${[...pageFilters({ status: st }), 'select=id', 'limit=1'].join('&')}`, { headers: { Prefer: 'count=exact' } });
    const raw = r.headers.get('content-range')?.split('/')[1];
    // Un Content-Range ausente o inválido no demuestra cero: el recuento es desconocido (null).
    return [st, r.ok && raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : null] as const;
  }));
  for (const [st, n] of results) { if (n === null) return null; if (n) out[st] = n; }
  return out;
}

// Aprobación automática por reglas: reclamo atómico en UNA escritura. La guarda `editorial_status=eq.draft`
// hace que solo se muevan las filas que siguen siendo borrador: si una persona (o la IA) las movió entre
// la lectura y la escritura, no se pisa. Se cuenta lo que la base devuelve, nunca lo que se envió.
export async function approveByRule(ids: string[], review: Record<string, unknown>): Promise<number | null> {
  if (!ids.length || ids.length > 100 || ids.some(i => !/^[0-9a-f-]{36}$/.test(i))) return null;
  const response = await serviceRest(`external_offers?org_id=eq.${ORG}&id=in.(${ids.join(',')})&editorial_status=eq.draft`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ editorial_status: 'approved', reviewed_by: 'auto-reglas', reviewed_at: new Date().toISOString(), auto_review: review }),
  });
  const rows = response.ok ? await response.json().catch(() => null) : null;
  return Array.isArray(rows) ? rows.length : null;
}

/**
 * Retira lo que las reglas descartan sin duda (una página de resultados de un portal no es un anuncio; un enlace
 * cerrado ya no existe): sale del catálogo y no ocupa ni el cupo de aprobaciones ni la cola humana. Solo toca
 * borradores —si una persona o la IA la movió antes, no se pisa— y devuelve cuántas confirmó la base; `null` =
 * no se pudo escribir. `reviewed_by: auto-retira` a propósito: es una retirada, no una aprobación.
 */
export async function withdrawByRule(ids: string[], review: Record<string, unknown>): Promise<number | null> {
  if (!ids.length || ids.length > 100 || ids.some(i => !/^[0-9a-f-]{36}$/.test(i))) return null;
  const response = await serviceRest(`external_offers?org_id=eq.${ORG}&id=in.(${ids.join(',')})&editorial_status=eq.draft`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ editorial_status: 'withdrawn', reviewed_by: 'auto-retira', reviewed_at: new Date().toISOString(), auto_review: review }),
  });
  const rows = response.ok ? await response.json().catch(() => null) : null;
  return Array.isArray(rows) ? rows.length : null;
}

/**
 * Mueve a la cola humana lo que las reglas no cierran, con su motivo. Solo toca borradores (si una
 * persona ya la movió, no se pisa) y devuelve cuántas confirmó la base; `null` = no se pudo escribir.
 * `reviewed_by` distinto de `auto-reglas` a propósito: estas filas no consumen el tope de aprobaciones.
 */
export async function markForReview(ids: string[], review: Record<string, unknown>): Promise<number | null> {
  if (!ids.length || ids.length > 100 || ids.some(i => !/^[0-9a-f-]{36}$/.test(i))) return null;
  const response = await serviceRest(`external_offers?org_id=eq.${ORG}&id=in.(${ids.join(',')})&editorial_status=eq.draft`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ editorial_status: 'needs_review', reviewed_by: 'auto-excepcion', reviewed_at: new Date().toISOString(), auto_review: review }),
  });
  const rows = response.ok ? await response.json().catch(() => null) : null;
  return Array.isArray(rows) ? rows.length : null;
}

/**
 * Aprobadas hoy por la máquina (UTC), de CUALQUIERA de sus revisoras por defecto. `null` = no se pudo saber: sin
 * dato no se gasta cuota.
 *
 * Cuenta a las dos que aprueban, no sólo a las reglas: el tope diario es el freno de un efecto irreversible
 * (una oferta aprobada se le enseña a la alumna) y, contando sólo `auto-reglas`, cada pasada posterior del día
 * arrancaba con el cupo aparentemente libre y la IA podía sumar sus aprobaciones por encima de las 100.
 */
export async function approvalsToday(by: string | readonly string[] = APPROVAL_REVIEWERS): Promise<number | null> {
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  // Los valores son constantes del repo (nunca datos externos); se validan igual antes de tocar el filtro.
  const reviewers = (typeof by === 'string' ? [by] : [...by]).filter(v => /^[a-z0-9-]{2,40}$/.test(v));
  if (!reviewers.length) return null;
  const filter = reviewers.length === 1 ? `eq.${reviewers[0]}` : `in.(${reviewers.join(',')})`;
  const response = await serviceRest(`external_offers?org_id=eq.${ORG}&reviewed_by=${filter}&reviewed_at=gte.${encodeURIComponent(start.toISOString())}&select=id&limit=1`, { headers: { Prefer: 'count=exact' } });
  if (!response.ok) return null;
  const total = Number((response.headers.get('content-range') ?? '').split('/')[1]);
  return Number.isFinite(total) ? total : null;
}

// «Aprobar las N mejores»: toma los borradores que cumplen los filtros, por puntuación, y los aprueba. Reversible.
export async function approveTop(p: PageQuery & { n: number }, by: string): Promise<{ matched: number | null; approved: number } | null> {
  const n = Math.min(Math.max(Math.floor(p.n), 1), 500);
  const page = await listOffersPage({ ...p, status: 'draft', sort: 'score', limit: n, offset: 0 });
  if (!page) return null;
  const ids = page.rows.map(r => r.id);
  const changed = ids.length ? await setStatus(ids, 'approved', by) : 0;
  return changed === null ? null : { matched: page.total, approved: changed };
}
