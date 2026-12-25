import { isQuotaError } from './sourceBoard';

// Búsqueda automática: cálculos puros por portal sobre sus búsquedas de los últimos 30 días. Un hueco es `null`, nunca 0.
export const SEARCH_DAYS = 30, REPEAT_HOURS = 20;
export type SearchRun = { actor_id: string; status: string; started_at: string; finished_at: string | null; harvested: number; cost_usd: number | null; error: string | null; items_new?: number | null };
/** `off` no busca sola · `running` en marcha · `soon` en la próxima pasada · `from` no antes de `at`. */
export type Next = { kind: 'off' | 'running' | 'soon' | 'from'; at: string | null };
export type PortalStats = {
  runs: number; failed: number; quota: number; empty: number; found: number; fresh: number | null; trend: number[]; next: Next;
  recent: Array<{ at: string; result: 'running' | 'ok' | 'empty' | 'failed'; found: number; usd: number | null }>;
};
const DAY = 86_400_000, HOUR = 3_600_000;
const resultOf = (run: SearchRun) => run.status === 'RUNNING' || (run.status === 'SUCCEEDED' && !run.finished_at) ? 'running' as const
  : run.status !== 'SUCCEEDED' ? 'failed' as const : run.harvested > 0 ? 'ok' as const : 'empty' as const;

export function portalStats(runs: SearchRun[], daily: boolean, now: number): PortalStats {
  const mine = runs.map(run => ({ run, at: Date.parse(run.started_at), result: resultOf(run) })).sort((a, b) => b.at - a.at);
  const count = (result: string) => mine.filter(row => row.result === result).length;
  const trend = Array.from({ length: 14 }, () => 0);
  for (const row of mine) { const ago = Math.floor((now - row.at) / DAY); if (ago >= 0 && ago < 14) trend[13 - ago] += row.run.harvested; }
  const counted = mine.filter(row => row.run.items_new != null);
  // Misma regla que el proceso diario: una búsqueda buena frena la siguiente 20 h; una fallida se repite en la próxima pasada.
  const good = mine.find(row => row.result === 'ok'), until = good ? good.at + REPEAT_HOURS * HOUR : 0;
  const next: Next = !daily ? { kind: 'off', at: null } : count('running') ? { kind: 'running', at: null } : until > now ? { kind: 'from', at: new Date(until).toISOString() } : { kind: 'soon', at: null };
  return {
    runs: mine.length, failed: count('failed'), quota: mine.filter(row => row.result === 'failed' && isQuotaError(row.run.error)).length, empty: count('empty'),
    found: mine.reduce((n, row) => n + row.run.harvested, 0), fresh: counted.length ? counted.reduce((n, row) => n + (row.run.items_new ?? 0), 0) : null, trend, next,
    recent: mine.slice(0, 5).map(row => ({ at: row.run.started_at, result: row.result, found: row.run.harvested, usd: row.run.cost_usd == null ? null : Number(row.run.cost_usd) })),
  };
}

export type SearchSort = 'buenas' | 'coste' | 'fallos';
export type SearchView = '' | 'diaria' | 'fallos' | 'apagada';
type Sortable = { name: string; daily: boolean; stats: PortalStats; priority: { approved: number | null; usd: number } };
export const perGood = (row: Sortable) => row.priority.approved && row.priority.usd > 0 ? row.priority.usd / row.priority.approved : null;
export const inView = (row: Sortable, view: SearchView) => !view || (view === 'diaria' ? row.daily : view === 'apagada' ? !row.daily : row.stats.failed + row.stats.empty > 0);
/** Los que no tienen dato van siempre al final: no se les supone ni bueno ni malo. */
export function sortPortals<T extends Sortable>(rows: T[], sort: SearchSort): T[] {
  const score = (row: T) => sort === 'buenas' ? row.priority.approved : sort === 'fallos' ? row.stats.failed + row.stats.empty : perGood(row) === null ? null : -perGood(row)!;
  return [...rows].sort((a, b) => { const x = score(a), y = score(b); return x === y ? Number(b.daily) - Number(a.daily) || a.name.localeCompare(b.name, 'es') : x === null ? 1 : y === null ? -1 : y - x; });
}
