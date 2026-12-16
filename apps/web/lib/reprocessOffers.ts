import { ORG } from './external';
import { enrich } from './offerScore';
import { timeLeft } from './cronBudget';
import { pagedRest, serviceRest } from './supabaseAuth';

// Reprocesar ofertas ya guardadas: recalcula los campos derivados (rol, España, puntuación, mercado, base, moneda y los deducidos del
// texto) con las reglas actuales. NUNCA toca `editorial_status` ni la decisión humana. Primero en seco (`dryRun` por defecto) y luego
// aplicando por lotes con `after` (cursor por id) para no repetir siempre las mismas filas.
export const REPROCESS_DEFAULT = 200;
export const REPROCESS_MAX = 1000;
const SELECT = 'id,source,title,company,location,salary,description,posted_at,raw,role,spain,score,market,market_basis,currency,language,remote,pay_model';

type Row = {
  id: string; source: string; title: string; company: string | null; location: string | null; salary: string | null; description: string | null;
  posted_at: string | null; raw: Record<string, unknown> | null; role: string | null; spain: boolean | null; score: number;
  market: string | null; market_basis: string | null; currency: string | null; language: string | null; remote: boolean | null; pay_model: string | null;
};

type Patch = { role: string | null; spain: boolean | null; score: number; market: string | null; market_basis: string; currency: string | null; language?: string; remote?: boolean; pay_model?: string };

export type ReprocessSample = {
  id: string; source: string; title: string;
  before: Record<string, unknown>; after: Record<string, unknown>;
};

export type ReprocessSummary = {
  dry_run: boolean;
  scanned: number;
  truncated: boolean;
  next_after: string | null;
  changed: number;
  updated: number;
  failed_writes: number;
  by_change: Record<string, number>;
  by_source: Record<string, number>;
  samples: ReprocessSample[];
};

export async function reprocessOffers(opts: { dryRun?: boolean; limit?: number; source?: string; after?: string; now?: number; deadline?: number } = {}): Promise<ReprocessSummary | null> {
  const dryRun = opts.dryRun !== false;
  const requested = Math.floor(opts.limit ?? REPROCESS_DEFAULT);
  const max = Math.min(Math.max(Number.isFinite(requested) ? requested : REPROCESS_DEFAULT, 1), REPROCESS_MAX);
  const nowMs = opts.now ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  let path = `external_offers?org_id=eq.${ORG}&expires_at=gt.${encodeURIComponent(nowIso)}&select=${SELECT}`;
  if (opts.source) path += `&source=eq.${encodeURIComponent(opts.source)}`;
  if (opts.after) path += `&id=gt.${encodeURIComponent(opts.after)}`;
  // Se pide una fila de más para saber si hay corte sin hacer una segunda vuelta; el paginador acota a `max`.
  const page = await pagedRest<Row>(path, 'id.asc', max, Math.min(1000, max + 1));
  if (!page) return null;

  const out: ReprocessSummary = {
    dry_run: dryRun, scanned: 0, truncated: page.truncated, next_after: null, changed: 0, updated: 0, failed_writes: 0,
    by_change: {}, by_source: {}, samples: [],
  };
  let cursor = opts.after ?? null;
  for (const row of page.rows) {
    if (opts.deadline && timeLeft(opts.deadline) < 1_500) { out.truncated = true; break; }
    out.scanned++;
    const e = enrich({ title: row.title, company: row.company, location: row.location, salary: row.salary, description: row.description, posted_at: row.posted_at, raw: row.raw ?? {} }, nowMs);
    const patch: Patch = { role: e.role, spain: e.spain, score: e.score, market: e.market, market_basis: e.market_basis, currency: e.currency };
    // Igual que al enriquecer la descripción: un hueco nuevo no borra lo que ya se sabía (p. ej. lo que propuso la IA).
    if (e.remote !== null) patch.remote = e.remote;
    if (e.language) patch.language = e.language;
    if (e.pay_model !== 'no_indicado') patch.pay_model = e.pay_model;

    const before: Record<string, unknown> = {};
    const after: Record<string, unknown> = {};
    const changedKeys: string[] = [];
    for (const key of Object.keys(patch) as Array<keyof Patch>) {
      const next = patch[key];
      if ((row as unknown as Record<string, unknown>)[key] !== next) {
        changedKeys.push(key);
        before[key] = (row as unknown as Record<string, unknown>)[key];
        after[key] = next;
      }
    }
    if (!changedKeys.length) { cursor = row.id; continue; }
    out.changed++;
    out.by_source[row.source] = (out.by_source[row.source] ?? 0) + 1;
    for (const key of changedKeys) out.by_change[key] = (out.by_change[key] ?? 0) + 1;
    if (out.samples.length < 20) out.samples.push({ id: row.id, source: row.source, title: row.title, before, after });
    if (dryRun) { cursor = row.id; continue; }

    // El estado editorial no viaja en el cuerpo ni en el filtro: el reproceso no revierte decisiones humanas.
    const saved = await serviceRest(`external_offers?org_id=eq.${ORG}&id=eq.${row.id}`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch),
    }).catch(() => null);
    if (!saved?.ok) {
      // No se avanza el cursor más allá de esta fila: la siguiente llamada con `after` la vuelve a pedir.
      out.failed_writes++;
      out.truncated = true;
      break;
    }
    out.updated++;
    cursor = row.id;
  }
  out.next_after = out.truncated ? cursor : null;
  return out;
}
