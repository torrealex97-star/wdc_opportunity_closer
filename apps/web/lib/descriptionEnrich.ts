import { ORG } from './external';
import { enrich } from './offerScore';
import { extractJsonLdJobs, decodeEntities } from './jobPosting';
import { serviceRest } from './supabaseAuth';
import { timeLeft } from './cronBudget';
import { guardedGet } from './urlGuard';

// Enriquecer la descripción: muchas ofertas entran solo con título (portales y buscadores que no devuelven el cuerpo). Sin descripción no se puede
// juzgar idioma ni condiciones, así que esas ofertas acaban en la cola humana. Aquí se hace UNA lectura gratuita y acotada del propio anuncio
// (la misma guarda que la verificación de vigencia: lista de sitios permitidos, sin IP literales, sin seguir redirecciones) y, si trae un JobPosting
// o una descripción útil, se guarda y se vuelve a puntuar. No cuesta dinero; el «tope» es el reloj del cron y un máximo de lecturas por pasada.
export const MIN_USEFUL = 120;
export const MAX_PER_PASS = 12;
const SHORT = 40;

/** Reintentos: una ficha que falla (cortada, 403, sin texto) se vuelve a pedir a las 24 h, hasta 3 intentos en total. Antes el primer fallo era definitivo. */
export const MAX_ATTEMPTS = 3;
export const RETRY_MS = 24 * 3600_000;
// Estados que se enriquecen: borradores, la cola humana (`needs_review`, donde se quedaban las que llegaron sin descripción) y las ya
// publicadas sin descripción. Retiradas, no.
const STATUSES = 'draft,needs_review,approved';
// Enlaces que nunca llevan a la ficha (una búsqueda de Google Jobs): no se pide nada, se declara el motivo.
const NO_DETAIL_HOST = /(^|\.)google\.[a-z.]+$/i;

type Row = { id: string; title: string; company: string | null; location: string | null; salary: string | null; description: string | null; posted_at: string | null; url: string; editorial_status: string; auto_review: { why?: string } | null; raw: Record<string, unknown> | null; score: number | null };

/** Intentos hechos (la marca antigua `detail_checked_at` sin contador cuenta como 1). */
export const attemptsOf = (raw: Record<string, unknown> | null): number => Number(raw?.detail_attempts ?? (raw?.detail_checked_at ? 1 : 0)) || 0;
/** ¿Toca pedir la ficha? Menos de 3 intentos y el último hace más de 24 h. */
export function dueForDetail(raw: Record<string, unknown> | null, now = Date.now()): boolean {
  if (attemptsOf(raw) >= MAX_ATTEMPTS) return false;
  const last = Date.parse(String(raw?.detail_checked_at ?? ''));
  return !Number.isFinite(last) || now - last >= RETRY_MS;
}

/** Descripción útil de una página: la del JobPosting si la hay y, si no, la meta descripción. `null` = nada fiable. */
export function descriptionFromPage(html: string, url: string): { text: string; source: 'jsonld' | 'meta' } | null {
  const posting = extractJsonLdJobs(html, url).map(job => (job.description ?? '').trim()).sort((a, b) => b.length - a.length)[0];
  if (posting && posting.length >= MIN_USEFUL) return { text: posting.slice(0, 4000), source: 'jsonld' };
  const meta = /<meta[^>]+(?:property=["']og:description["']|name=["']description["'])[^>]*content=["']([^"']+)["']/i.exec(html)?.[1];
  const text = meta ? decodeEntities(meta).replace(/\s+/g, ' ').trim() : '';
  return text.length >= MIN_USEFUL ? { text: text.slice(0, 4000), source: 'meta' } : null;
}

/**
 * Ofertas que esperaban a una persona SOLO por no traer descripción y ya la tienen (el recolector la consiguió después): vuelven a borrador para
 * que se juzguen. Nunca toca lo que decidió una persona ni lo retirado.
 */
export async function requeueDescribed(): Promise<boolean> {
  const filter = `org_id=eq.${ORG}&editorial_status=eq.needs_review&reviewed_by=like.auto-*&auto_review->>why=eq.sin_descripcion&description=match.${encodeURIComponent(`^.{${SHORT},}`)}`;
  const response = await serviceRest(`external_offers?${filter}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ editorial_status: 'draft' }) }).catch(() => null);
  return Boolean(response?.ok);
}

export type EnrichSummary = { checked: number; enriched: number; skipped: number; failed_writes: number; truncated?: boolean };

export async function enrichDescriptions(deps: { deadline?: number; max?: number; fetchImpl?: typeof fetch } = {}): Promise<EnrichSummary> {
  const out: EnrichSummary = { checked: 0, enriched: 0, skipped: 0, failed_writes: 0 };
  const max = Math.min(deps.max ?? MAX_PER_PASS, MAX_PER_PASS);
  if (!await requeueDescribed()) out.failed_writes++;
  const now = encodeURIComponent(new Date().toISOString());
  // Ofertas vivas con perfil comercial y sin descripción útil, en borrador, en la cola humana o ya publicadas. Se piden más filas de las que se leen porque
  // las que no tocan todavía (reintento a las 24 h, 3 intentos agotados) se saltan.
  // Dos consultas: (1) sin descripción o vacía; (2) descripción corta (1-39), que antes no entraba nunca. PostgREST no filtra por
  // longitud, así que la corta se pide con una expresión regular; no va dentro de `or` porque la coma de `{1,39}` rompería la lista.
  const base = `external_offers?org_id=eq.${ORG}&editorial_status=in.(${STATUSES})&expires_at=gt.${now}&role=not.is.null`;
  const select = 'select=id,title,company,location,salary,description,posted_at,url,editorial_status,auto_review,raw,score';
  const order = `order=score.desc.nullslast&limit=${max * 5}`;
  const queries = [
    `${base}&or=(description.is.null,description.eq.)&${select}&${order}`,
    `${base}&description=imatch.^.{1,${SHORT - 1}}$&${select}&${order}`,
  ];
  const lists = (await Promise.all(queries.map(q => serviceRest(q).then(r => (r.ok ? r.json().catch(() => null) : null)).catch(() => null))))
    .filter((list): list is Row[] => Array.isArray(list));
  if (!lists.length) return { ...out, truncated: true };
  const seen = new Set<string>();
  const rows = lists.flat()
    .filter(row => (seen.has(row.id) ? false : (seen.add(row.id), true)))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  for (const row of rows) {
    if (out.checked >= max) break;
    if (timeLeft(deps.deadline) < 4_000) { out.truncated = true; break; }
    if ((row.description ?? '').trim().length >= SHORT || !dueForDetail(row.raw) || !/^https:\/\//i.test(row.url)) { out.skipped++; continue; }
    out.checked++;
    const attempts = attemptsOf(row.raw) + 1;
    let host = ''; try { host = new URL(row.url).hostname; } catch { /* la guarda lo rechaza */ }
    const direct = !NO_DETAIL_HOST.test(host);
    const got = direct ? await guardedGet(row.url, { timeoutMs: Math.min(6000, Math.max(1000, timeLeft(deps.deadline) - 1000)), maxBytes: 300_000, fetchImpl: deps.fetchImpl }) : null;
    const found = got && got.ok && got.status >= 200 && got.status < 300 ? descriptionFromPage(got.text, row.url) : null;
    // Se marca el intento aunque no salga nada, con su motivo: una ficha que falla se reintenta a las 24 h (hasta 3 veces), no en cada pasada.
    const reason = found ? null : !direct ? 'enlace_de_buscador' : !got ? 'sin_respuesta' : !got.ok ? String((got as { reason?: string }).reason ?? 'bloqueada') : got.status >= 300 ? `http_${got.status}` : 'sin_descripcion_en_la_ficha';
    const raw = { ...(row.raw ?? {}), detail_checked_at: new Date().toISOString(), detail_attempts: direct ? attempts : MAX_ATTEMPTS, ...(found ? { detail_source: found.source, detail_reason: null } : { detail_reason: reason }) };
    const patch: Record<string, unknown> = { raw };
    if (found) {
      const e = enrich({ title: row.title, company: row.company, location: row.location, salary: row.salary, description: found.text, posted_at: row.posted_at, raw });
      Object.assign(patch, { description: found.text, score: e.score, role: e.role, spain: e.spain, market: e.market, market_basis: e.market_basis, currency: e.currency,
        // Solo lo que el texto nuevo SÍ dice: un null no borra lo que ya se supiera (p. ej. lo que propuso la IA).
        ...(e.remote !== null ? { remote: e.remote } : {}), ...(e.language ? { language: e.language } : {}), ...(e.pay_model !== 'no_indicado' ? { pay_model: e.pay_model } : {}) });
    }
    // Con descripción nueva, una oferta que esperaba en la cola humana solo por no tenerla vuelve a borrador: la revisión automática la juzga en esta misma pasada.
    if (found && row.editorial_status === 'needs_review' && row.auto_review?.why === 'sin_descripcion') patch.editorial_status = 'draft';
    // El estado va en el filtro: si alguien la decidió entretanto, no se pisa.
    const saved = await serviceRest(`external_offers?org_id=eq.${ORG}&id=eq.${row.id}&editorial_status=eq.${row.editorial_status}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) }).catch(() => null);
    if (!saved?.ok) out.failed_writes++; else if (found) out.enriched++;
  }
  return out;
}
