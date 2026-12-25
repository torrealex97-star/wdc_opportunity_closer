import { ORG } from './external';
import { marketOf, spendSourceOf } from './commandCenter';
import { isApprovedStatus } from './offerStates';
import { costFromNote } from './providerBudget';
import { parseSerpapiCost } from './sourceCost';
import { daysAgo, NONE } from './insights';
import { globalCapUsd } from './spendFloor';
import { pagedRest } from './supabaseAuth';
import { BOARD_DAYS, isQuotaError, type Board, type Group, type Query, type Runs } from './sourceBoard';

// Lectura del Panel de fuentes. SOLO LECTURA. Cada bloque falla por separado; una lectura cortada es un hueco, no una cifra de menos.
type Offer = { source: string; market: string | null; market_basis: string | null; role: string | null; editorial_status: string; first_seen_at: string | null; expires_at: string | null; why?: string | null };
type Run = { actor_id: string | null; status: string; started_at: string; cost_usd: number | string | null; error: string | null; query: string | null; items_new: number | null };
type Note = { source: string; note: string | null; via: string | null; created_at: string };
const FAILED = new Set(['FAILED', 'ABORTED', 'TIMED-OUT']);
const add = <T,>(map: Map<string, T>, key: string, make: () => T, change: (value: T) => void) => { let value = map.get(key); if (!value) map.set(key, value = make()); change(value); };

export async function loadSourceBoard(now = new Date()): Promise<Board | null> {
  // Un día de más: el corte es por día de calendario en España, no por horas.
  const since = encodeURIComponent(new Date(now.getTime() - (BOARD_DAYS + 1) * 864e5).toISOString()), alive = encodeURIComponent(now.toISOString());
  const [offers, actors, runs, notes] = await Promise.all([
    pagedRest<Offer>(`external_offers?org_id=eq.${ORG}&or=(first_seen_at.gte.${since},and(editorial_status.in.(approved,published),expires_at.gt.${alive}))&select=source,market,market_basis,role,editorial_status,first_seen_at,expires_at,why:auto_review->>why`, 'id.asc', 25_000).catch(() => null),
    pagedRest<{ id: string; source: string }>(`apify_actors?org_id=eq.${ORG}&select=id,source`, 'id.asc').catch(() => null),
    pagedRest<Run>(`apify_runs?org_id=eq.${ORG}&started_at=gte.${since}&select=actor_id,status,started_at,cost_usd,error,query,items_new`, 'id.asc').catch(() => null),
    pagedRest<Note>(`external_ingest_runs?org_id=eq.${ORG}&created_at=gte.${since}&or=${encodeURIComponent('(note.like.*coste_usd*,note.like.*respaldo SerpApi*)')}&select=source,note,via,created_at`, 'id.asc').catch(() => null),
  ]);
  if (!offers && !runs) return null;

  const groups = new Map<string, Group>();
  for (const row of offers?.rows ?? []) {
    const a = daysAgo(row.first_seen_at, now); if (a === null) continue;
    const good = isApprovedStatus(row.editorial_status), live = good && Boolean(row.expires_at) && Date.parse(row.expires_at as string) > now.getTime();
    const base = { s: row.source, a, m: marketOf(row), r: row.role ?? NONE, w: good ? null : row.why ?? null, good };
    add(groups, JSON.stringify(base), () => ({ ...base, live: 0, n: 0 }), g => { g.n += 1; if (live) g.live += 1; });
  }

  const sourceOf = actors && !actors.truncated ? new Map(actors.rows.map(row => [row.id, row.source])) : null;
  const readable = Boolean(sourceOf && runs && !runs.truncated), counts = new Map<string, Runs>(), queries = new Map<string, Query>(), spend = new Map<string, { s: string | null; a: number; usd: number }>();
  const pay = (s: string | null, a: number, usd: number) => add(spend, `${s}|${a}`, () => ({ s, a, usd: 0 }), row => { row.usd += usd; });
  if (readable) for (const run of runs!.rows) {
    const s = run.actor_id ? sourceOf!.get(run.actor_id) ?? null : null, a = daysAgo(run.started_at, now); if (a === null) continue;
    const usd = Number(run.cost_usd); if (run.cost_usd !== null && Number.isFinite(usd) && usd > 0) pay(s, a, usd);
    if (!s || a >= BOARD_DAYS) continue;
    const failed = FAILED.has(run.status);
    // Una búsqueda en marcha todavía no es ni un acierto ni un fallo.
    if (failed || run.status === 'SUCCEEDED') add(counts, `${s}|${a}`, () => ({ s, a, ok: 0, fail: 0, quota: 0 }), row => { if (failed) { row.fail += 1; if (isQuotaError(run.error)) row.quota += 1; } else row.ok += 1; });
    if (run.query && run.status === 'SUCCEEDED' && run.items_new !== null) add(queries, `${s}|${run.query}`, () => ({ s, q: run.query as string, runs: 0, fresh: 0 }), row => { row.runs += 1; row.fresh += Number(run.items_new) || 0; });
  }
  const paid = readable && notes && !notes.truncated;
  if (paid) for (const note of notes.rows) { const usd = costFromNote(note.note) ?? parseSerpapiCost(note.note), a = daysAgo(note.created_at, now); if (usd && a !== null) pay(spendSourceOf(note), a, usd); }
  return {
    generated_at: now.toISOString(), cap_usd: globalCapUsd(), truncated: Boolean(offers?.truncated),
    groups: offers ? [...groups.values()] : null, runs: readable ? [...counts.values()] : null, queries: readable ? [...queries.values()] : null, spend: paid ? [...spend.values()] : null,
  };
}
