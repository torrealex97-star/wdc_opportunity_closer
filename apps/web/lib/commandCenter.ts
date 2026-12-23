// Centro de mando: cálculos puros sobre lo que ya miden el embudo y la muestra por fuente. Un hueco no es un cero: sin dato es `null`
// con su causa, y una cifra que depende de otra no se calcula si falta alguna.
import type { FunnelMarket } from './funnel';
import { isApprovedStatus } from './offerStates';
import { CORE_ROLES } from './spendPlan';
import { costFromNote } from './providerBudget';
import { parseSerpapiCost } from './sourceCost';

export type PaidRow = { source: string; seen: number | null; approved: number | null; cost_usd: number | null };

/** Coste por oferta aprobada. `null` = no se puede calcular (sin coste, sin aprobadas o sin dato), nunca 0. */
export const costPerApproved = (row: Pick<PaidRow, 'approved' | 'cost_usd'>): number | null =>
  row.cost_usd === null || row.cost_usd <= 0 || row.approved === null || row.approved <= 0 ? null : Math.round((row.cost_usd / row.approved) * 100) / 100;

export type Split = { paid_approved: number; free_approved: number; paid_share: number | null; unknown: number };

/**
 * Reparto de ofertas aprobadas entre fuentes de pago (con coste registrado > 0) y gratuitas. `costReadable = false` = el coste no se pudo leer:
 * entonces una fuente sin coste puede ser de pago o gratuita y NO se reparte (`unknown`); no se inventa un porcentaje.
 */
export function paidFreeSplit(rows: PaidRow[], costReadable: boolean): Split {
  let paid = 0, free = 0, unknown = 0;
  for (const row of rows) {
    const approved = row.approved ?? 0;
    if (row.approved === null) { unknown += 1; continue; }
    if (row.cost_usd !== null && row.cost_usd > 0) paid += approved;
    else if (costReadable) free += approved;
    else unknown += approved;
  }
  const total = paid + free;
  return { paid_approved: paid, free_approved: free, paid_share: costReadable && total > 0 ? Math.round((paid / total) * 1000) / 10 : null, unknown };
}

/** Mismo agrupado de mercado que el embudo (`funnel.ts`): el LATAM por defecto (base `sin_senal`) va aparte del LATAM con dato. */
export const marketOf = (o: { market: string | null; market_basis: string | null }): FunnelMarket =>
  o.market === 'ES' || o.market === 'US_LATINO' ? o.market : o.market === 'LATAM' ? (o.market_basis === 'sin_senal' ? 'LATAM_DEFECTO' : 'LATAM') : 'SIN_MERCADO';

const MARKET_ORDER: FunnelMarket[] = ['ES', 'LATAM', 'LATAM_DEFECTO', 'US_LATINO', 'SIN_MERCADO'];
const round4 = (value: number) => Math.round(value * 1e4) / 1e4;
const round6 = (value: number) => Math.round(value * 1e6) / 1e6;
const amount = (value: number | string | null | undefined): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export type QualifiedCostOffer = { source: string; role?: string | null; market: string | null; market_basis: string | null; editorial_status: string; reviewed_at: string | null };
export type QualifiedCostActor = { id: string; source: string };
export type QualifiedCostRun = { actor_id?: string | null; cost_usd: number | string | null; started_at: string };
export type QualifiedCostNote = { source: string; note: string | null; via?: string | null; created_at: string };

/**
 * Gasto anotado con otro nombre que las ofertas que produce: Bright Data de Google Jobs se anota como
 * `brightdata-google` (ADR-021), pero sus ofertas síncronas se guardan en `google-jobs`. El encargo asíncrono
 * (`via=async`) sí produce ofertas `brightdata-google` y se queda en esa fuente.
 */
export const spendSourceOf = (note: Pick<QualifiedCostNote, 'source' | 'via'>): string =>
  note.source === 'brightdata-google' && note.via !== 'async' ? 'google-jobs' : note.source;
export type QualifiedCostLine = { qualified: number; spend_usd: number | null; cost_per_qualified: number | null };
export type QualifiedCost = {
  days: number; generated_at: string; truncated: boolean;
  from: string; to: string; previous_from: string; previous_to: string;
  qualified: number;
  spend_usd: number | null;
  cost_per_qualified: number | null;
  previous: { qualified: number; spend_usd: number | null; cost_per_qualified: number | null };
  change_usd: number | null;
  change_pct: number | null;
  by_market: Array<QualifiedCostLine & { market: FunnelMarket }>;
  by_source: Array<QualifiedCostLine & { source: string }>;
  unallocated_spend_usd: number | null;
  unattributed_spend_usd: number | null;
  partial: boolean;
  spend_error: string | null;
};

/**
 * Coste por oferta cualificada del periodo y del mismo tramo inmediatamente anterior, con desglose por mercado y fuente.
 * - Cualificada = definición del embudo: aprobada o publicada (`isApprovedStatus`), perfil de CORE_ROLES y `reviewed_at` en la ventana.
 * - Gasto = TODO lo registrado en la ventana: `apify_runs.cost_usd` (por actor → fuente) más las notas de `external_ingest_runs`
 *   con `coste_usd=` (cualquier proveedor) o el formato antiguo de respaldo SerpApi, atribuidas a la fuente de sus ofertas
 *   (`spendSourceOf`). Nada se estima.
 * - El gasto se anota por fuente, no por mercado: en el desglose por mercado se reparte el de cada fuente entre sus cualificadas
 *   de la ventana según el mercado de cada una. Lo que no se puede repartir (fuentes sin cualificadas, ejecuciones sin actor conocido)
 *   queda declarado en `unallocated_spend_usd` y sí cuenta en el total y en el coste global.
 * - Cualquier lectura de gasto que falte (`null`) deja gasto y coste en `null` con su causa; nunca una suma parcial disfrazada.
 */
export function computeQualifiedCost(input: {
  offers: QualifiedCostOffer[]; actors: QualifiedCostActor[] | null; runs: QualifiedCostRun[] | null; notes: QualifiedCostNote[] | null;
  now: Date; days: number; truncated?: boolean;
}): QualifiedCost {
  const { offers, actors, runs, notes, now, days } = input;
  const t = now.getTime(), span = days * 864e5;
  const start = t - span, prevStart = t - 2 * span;
  const from = new Date(start).toISOString(), previousFrom = new Date(prevStart).toISOString();
  const inCurrent = (ts: number) => ts >= start && ts <= t;
  const inPrevious = (ts: number) => ts >= prevStart && ts < start;

  const core = new Set<string>(CORE_ROLES);
  let qualified = 0, prevQualified = 0;
  const qBySource = new Map<string, number>();
  const qByMarket = new Map<FunnelMarket, number>();
  const qBySourceMarket = new Map<string, Map<FunnelMarket, number>>();
  for (const o of offers) {
    if (!isApprovedStatus(o.editorial_status) || !core.has(o.role ?? '') || !o.reviewed_at) continue;
    const ts = Date.parse(o.reviewed_at); if (!Number.isFinite(ts)) continue;
    if (inCurrent(ts)) {
      qualified++;
      qBySource.set(o.source, (qBySource.get(o.source) ?? 0) + 1);
      const m = marketOf(o); qByMarket.set(m, (qByMarket.get(m) ?? 0) + 1);
      const perSource = qBySourceMarket.get(o.source) ?? new Map<FunnelMarket, number>();
      perSource.set(m, (perSource.get(m) ?? 0) + 1); qBySourceMarket.set(o.source, perSource);
    } else if (inPrevious(ts)) prevQualified++;
  }

  const spendData = actors !== null && runs !== null && notes !== null ? { actors, runs, notes } : null;
  const spendReadable = spendData !== null;
  let spend: number | null = null, prevSpend: number | null = null, unattributed = 0, partial = false;
  const spendBySource = new Map<string, number>();
  if (spendData) {
    const sourceOf = new Map(spendData.actors.map(a => [a.id, a.source]));
    let cur = 0, prev = 0;
    for (const run of spendData.runs) {
      const ts = Date.parse(run.started_at); if (!Number.isFinite(ts)) continue;
      const curIn = inCurrent(ts), prevIn = inPrevious(ts); if (!curIn && !prevIn) continue;
      const cost = amount(run.cost_usd);
      if (cost === null) { partial = true; continue; }
      if (curIn) {
        cur += cost;
        const src = run.actor_id ? sourceOf.get(run.actor_id) : undefined;
        if (src) spendBySource.set(src, (spendBySource.get(src) ?? 0) + cost);
        else unattributed += cost;
      } else prev += cost;
    }
    for (const note of spendData.notes) {
      const ts = Date.parse(note.created_at); if (!Number.isFinite(ts)) continue;
      const curIn = inCurrent(ts), prevIn = inPrevious(ts); if (!curIn && !prevIn) continue;
      const cost = costFromNote(note.note) ?? parseSerpapiCost(note.note);
      if (cost === null) continue;
      if (curIn) {
        const src = spendSourceOf(note);
        cur += cost; spendBySource.set(src, (spendBySource.get(src) ?? 0) + cost);
      } else prev += cost;
    }
    spend = round6(cur); prevSpend = round6(prev);
  }

  const rawCpq = (s: number | null, q: number) => s !== null && q > 0 ? s / q : null;
  const curRaw = rawCpq(spend, qualified), prevRaw = rawCpq(prevSpend, prevQualified);
  const currentCpq = curRaw === null ? null : round4(curRaw);
  const prevCpq = prevRaw === null ? null : round4(prevRaw);
  const changeUsd = curRaw !== null && prevRaw !== null ? round4(curRaw - prevRaw) : null;
  const changePct = curRaw !== null && prevRaw !== null && prevRaw > 0 ? Math.round(((curRaw - prevRaw) / prevRaw) * 1000) / 10 : null;

  const sourceNames = new Set<string>(qBySource.keys());
  if (spendReadable) for (const [source, usd] of spendBySource) if (usd > 0) sourceNames.add(source);
  const bySource: QualifiedCost['by_source'] = [...sourceNames].map(source => {
    const q = qBySource.get(source) ?? 0;
    const s = spendReadable ? (spendBySource.has(source) ? round6(spendBySource.get(source) as number) : null) : null;
    return { source, qualified: q, spend_usd: s, cost_per_qualified: s !== null && s > 0 && q > 0 ? round4(s / q) : null };
  }).sort((a, b) => (b.spend_usd ?? -1) - (a.spend_usd ?? -1) || b.qualified - a.qualified || a.source.localeCompare(b.source));

  let unallocated: number | null = null;
  let byMarket: QualifiedCost['by_market'];
  const marketSort = (a: { market: FunnelMarket }, b: { market: FunnelMarket }) => MARKET_ORDER.indexOf(a.market) - MARKET_ORDER.indexOf(b.market);
  if (spendReadable) {
    const allocated = new Map<FunnelMarket, number>();
    let allocatedTotal = 0;
    for (const [source, perMarket] of qBySourceMarket) {
      const q = qBySource.get(source) ?? 0;
      const cost = spendBySource.get(source) ?? 0;
      if (q <= 0 || cost <= 0) continue;
      for (const [market, qm] of perMarket) {
        const part = cost * (qm / q);
        allocated.set(market, (allocated.get(market) ?? 0) + part);
        allocatedTotal += part;
      }
    }
    unallocated = Math.max(0, round6((spend as number) - allocatedTotal));
    byMarket = [...qByMarket.entries()].map(([market, q]) => {
      const a = allocated.get(market) ?? 0;
      // Sin gasto atribuido el coste es «—», no 0: las cualificadas de fuentes gratuitas o sin coste anotado no hacen «gratis» al mercado.
      return { market, qualified: q, spend_usd: round6(a), cost_per_qualified: a > 0 ? round4(a / q) : null };
    }).sort(marketSort);
  } else {
    byMarket = [...qByMarket.entries()].map(([market, q]) => ({ market, qualified: q, spend_usd: null, cost_per_qualified: null })).sort(marketSort);
  }

  return {
    days, generated_at: now.toISOString(), truncated: Boolean(input.truncated),
    from, to: now.toISOString(), previous_from: previousFrom, previous_to: from,
    qualified, spend_usd: spend, cost_per_qualified: currentCpq,
    previous: { qualified: prevQualified, spend_usd: prevSpend, cost_per_qualified: prevCpq },
    change_usd: changeUsd, change_pct: changePct,
    by_market: byMarket, by_source: bySource,
    unallocated_spend_usd: unallocated, unattributed_spend_usd: spendReadable ? round6(unattributed) : null,
    partial, spend_error: spendReadable ? null : 'No se pudo leer el gasto registrado del periodo.',
  };
}
