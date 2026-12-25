import { ROLE_LABELS } from './vocabulary';
import type { ControlItem } from './sourceControl';

// Panel de fuentes: cálculos puros. El servidor entrega recuentos agrupados (sin títulos, empresas ni enlaces) y aquí se filtran,
// así cambiar un filtro no vuelve a leer la base. Buena = aprobada o publicada. Un hueco es `null`, nunca 0.
export const BOARD_DAYS = 30;
/** `a` días desde que se vio (0 = hoy); `w` motivo de descarte, solo si no es buena. */
export type Group = { s: string; a: number; m: string | null; r: string | null; w: string | null; good: boolean; live: number; n: number };
/** Búsquedas de pago lanzadas: `quota` = no arrancó por falta de saldo; es otro problema que un buscador roto. */
export type Runs = { s: string; a: number; ok: number; fail: number; quota: number };
export type Query = { s: string; q: string; runs: number; fresh: number };
export type Board = { generated_at: string; groups: Group[] | null; runs: Runs[] | null; queries: Query[] | null; spend: Array<{ s: string | null; a: number; usd: number }> | null; cap_usd: number; truncated: boolean };

export type Decision = 'mas' | 'mantener' | 'arreglar' | 'parar' | 'midiendo' | 'nueva';
export const DECISION: Record<Decision, string> = { mas: 'Invertir más', mantener: 'Mantener', arreglar: 'Arreglar', parar: 'Parar', midiendo: 'Midiendo', nueva: 'Sin estrenar' };
export const ORDER: Decision[] = ['mas', 'mantener', 'arreglar', 'parar', 'midiendo', 'nueva'];
/** Umbrales de la recomendación, siempre sobre los últimos 30 días. Con menos de 1.000 recogidas no se propone parar una fuente de pago. */
export const RULES = { enoughGood: 20, cheap: 0.05, expensive: 0.2, enoughSeen: 30, toStop: 1000, staleDays: 7 } as const;

const SALDO = /monthly usage|HTTP 402|billing cycle|maximum usage/i;
export const isQuotaError = (error: string | null | undefined): boolean => Boolean(error && SALDO.test(error));

export type Row = {
  source: string; name: string; kind: ControlItem['kind']; item: ControlItem | null;
  /** `true` = fuente del motor: solo informa de su catálogo de hoy, sin fechas; no entra en las cifras del periodo. */
  snapshot: boolean;
  seen: number | null; good: number | null; live: number | null; lastGood: number | null; trend: number[];
  spend: number | null; perGood: number | null; perDollar: number | null;
  runs: number; failed: number; quota: number; reasons: Array<{ why: string; n: number }>;
  decision: Decision; because: string;
};

/** Qué hacer con una fuente y por qué, en una frase. Recomienda: no cambia nada por sí sola. */
export function decide(row: { kind: Row['kind']; snapshot: boolean; seen: number | null; good: number | null; lastGood: number | null; runs: number; failed: number; quota: number; usd: number | null }, cause?: string | null): { decision: Decision; because: string } {
  const { seen, good, lastGood, usd } = row;
  if (seen === null || good === null) return { decision: 'midiendo', because: cause ?? 'No se pudo leer lo que ha recogido.' };
  if (row.snapshot) return good > 0 ? { decision: 'mantener', because: `Gratis y con ${good} buenas en el catálogo de hoy.` } : { decision: seen > 0 ? 'arreglar' : 'nueva', because: cause ?? 'Hoy no tiene ninguna oferta buena.' };
  if (!seen) return row.runs || usd ? { decision: 'arreglar', because: row.quota && row.quota === row.failed ? 'Sus búsquedas no arrancaron por falta de saldo.' : 'Se lanza y no trae nada.' } : { decision: 'nueva', because: cause ?? 'Todavía no ha recogido nada.' };
  const each = usd !== null && good > 0 ? usd / good : null;
  if (!good) {
    if (seen < RULES.enoughSeen) return { decision: 'midiendo', because: `Solo ${seen} recogidas: faltan ${RULES.enoughSeen - seen} para juzgarla.` };
    return usd && seen >= RULES.toStop ? { decision: 'parar', because: `Cuesta dinero y ninguna de ${seen} sirve.` } : { decision: 'arreglar', because: `Ninguna de ${seen} recogidas sirve.` };
  }
  if (lastGood !== null && lastGood > RULES.staleDays) return { decision: 'arreglar', because: `Funcionaba, pero lleva ${lastGood} días sin dar una buena.` };
  if (each !== null && each > RULES.expensive) return seen >= RULES.toStop ? { decision: 'parar', because: 'Cada buena sale demasiado cara, y ya hay datos de sobra.' } : { decision: 'arreglar', because: 'Cada buena sale cara: hay que afinar su búsqueda.' };
  if (good >= RULES.enoughGood && (each !== null ? each <= RULES.cheap : row.kind !== 'pago')) return { decision: 'mas', because: each !== null ? 'Barata y con muchas buenas.' : 'Gratis y con muchas buenas.' };
  // De pago sin ningún gasto legible: no se puede decir que sea barata.
  if (good >= RULES.enoughGood && row.kind === 'pago' && !usd) return { decision: 'mantener', because: 'Da muchas buenas, pero no hay gasto anotado para saber si es barata.' };
  if (seen < RULES.enoughSeen) return { decision: 'midiendo', because: `Va bien, pero solo hay ${seen} recogidas.` };
  return { decision: 'mantener', because: 'Da buenas a un ritmo normal.' };
}

export type BoardFilters = { m: string; r: string };
export const roleLabel = (role: string) => (ROLE_LABELS as Record<string, string>)[role] ?? role;

const sum = <T,>(rows: T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0);
const by = <T extends { s: string | null }>(rows: T[] | null | undefined) => { const out = new Map<string, T[]>(); for (const row of rows ?? []) if (row.s) { const list = out.get(row.s); if (list) list.push(row); else out.set(row.s, [row]); } return out; };
export function reasonsOf(groups: Group[]): Array<{ why: string; n: number }> {
  const out = new Map<string, number>();
  for (const g of groups) if (!g.good && g.w) out.set(g.w, (out.get(g.w) ?? 0) + g.n);
  return [...out].map(([why, n]) => ({ why, n })).sort((a, b) => b.n - a.n);
}
/** Buenas por día, de la más antigua a hoy. */
export const goodByDay = (groups: Group[], days: number): number[] => { const out = Array<number>(days).fill(0); for (const g of groups) if (g.good && g.a < days) out[days - 1 - g.a] += g.n; return out; };

export function boardRows(board: Board, items: ControlItem[] | null, days: number, filters: BoardFilters, nameOf: (source: string) => string, paidOf: (source: string) => boolean): Row[] {
  const groups = by(board.groups), runs = by(board.runs), spend = by(board.spend), known = new Map((items ?? []).map(item => [item.source, item]));
  const filtered = Boolean(filters.m || filters.r);
  const sources = new Set([...known.keys(), ...groups.keys(), ...runs.keys(), ...spend.keys()]);
  return [...sources].map(source => {
    const item = known.get(source) ?? null, all = groups.get(source) ?? [], snapshot = Boolean(item && !all.length && (item.engine || item.collected === null));
    const kind = item?.kind ?? (paidOf(source) ? 'pago' as const : 'gratuitas' as const);
    const usdIn = (limit: number) => { const list = (spend.get(source) ?? []).filter(row => row.a < limit); return board.spend === null || !list.length ? null : sum(list, row => row.usd); };
    const month = all.filter(g => g.a < BOARD_DAYS), monthRuns = runs.get(source) ?? [], goodAges = all.filter(g => g.good).map(g => g.a);
    const lastGood = goodAges.length ? Math.min(...goodAges) : null;
    const unread = board.groups === null;
    const verdict = decide({ kind, snapshot, lastGood, seen: snapshot ? item!.collected : unread ? null : sum(month, g => g.n), good: snapshot ? item!.qualified : unread ? null : sum(month.filter(g => g.good), g => g.n),
      runs: sum(monthRuns, r => r.ok + r.fail), failed: sum(monthRuns, r => r.fail), quota: sum(monthRuns, r => r.quota), usd: usdIn(BOARD_DAYS) }, item?.cause);
    const mine = all.filter(g => (!filters.m || g.m === filters.m) && (!filters.r || g.r === filters.r));
    const period = mine.filter(g => g.a < days), periodRuns = monthRuns.filter(r => r.a < days);
    const seen = snapshot ? (filtered ? null : item!.collected) : unread ? null : sum(period, g => g.n);
    const good = snapshot ? (filtered ? null : item!.qualified) : unread ? null : sum(period.filter(g => g.good), g => g.n);
    // El gasto se anota por fuente: con filtro de mercado o puesto no se reparte a ojo.
    const usd = filtered ? null : usdIn(days);
    return { source, name: item?.name ?? nameOf(source), kind, item, snapshot, seen, good, live: snapshot || unread ? null : sum(mine, g => g.live), lastGood, trend: goodByDay(mine, days),
      spend: usd, perGood: usd !== null && good ? usd / good : null, perDollar: usd && good ? good / usd : null,
      runs: sum(periodRuns, r => r.ok + r.fail), failed: sum(periodRuns, r => r.fail), quota: sum(periodRuns, r => r.quota), reasons: reasonsOf(period), ...verdict };
  }).sort((a, b) => ORDER.indexOf(a.decision) - ORDER.indexOf(b.decision) || (b.good ?? -1) - (a.good ?? -1) || (b.seen ?? -1) - (a.seen ?? -1) || a.name.localeCompare(b.name));
}

/** Gasto acumulado del mes en curso (calendario de España), del día 1 a hoy, y a dónde llega si se sigue igual. */
export function monthSpend(spend: Board['spend'], today: string): { points: number[]; days: number; total: number; forecast: number } | null {
  if (!spend) return null;
  const [year, month, day] = today.split('-').map(Number), days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const daily = Array<number>(day).fill(0);
  for (const row of spend) if (row.a < day) daily[day - 1 - row.a] += row.usd;
  let total = 0; const points = daily.map(usd => (total += usd));
  return { points, days, total, forecast: Math.round(total / day * days * 100) / 100 };
}
