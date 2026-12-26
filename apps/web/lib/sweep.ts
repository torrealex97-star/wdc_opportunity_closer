import { sweepStats, type TuneOffer, type TuneRun, type Stat } from './autotune';
import type { BatchItem, ActorRow } from './apify';

// Barrido barato por países (2026-12-26): muchas búsquedas de céntimos (término × país) en los dos buscadores más baratos probados en vivo,
// Indeed y LinkedIn de valig (0,0009 US$ por arrancar + 0,00009 / 0,00036 por oferta). La búsqueda diaria de cada portal solo miraba UN
// término y UN país al día; esto cubre todo el mundo hispano. Módulo puro: elige qué buscar; `startBatch` lo lanza.
export type SweepCombo = { source: string; actor: string; term: string; country: string; label: string; maxItems: number; capUsd: number };

/** Gasto máximo del barrido en un día. Sale del mismo límite mensual de Apify: no lo sube. */
export const SWEEP_DAILY_USD = 0.15;
/** Búsquedas por pasada: caben en el reloj (6 a la vez) y no llenan la cola de avisos. */
export const SWEEP_PER_PASS = 24;
const HOUR = 3_600_000;
export const SWEEP_REPEAT_H = 20;

export const SWEEP_ROUTES = [
  { source: 'apify-indeed', actor: 'valig/indeed-jobs-scraper', maxItems: 25, capUsd: 0.004,
    terms: ['closer de ventas', 'closer', 'setter', 'televenta', 'cold caller', 'appointment setter'],
    countries: ['ES', 'MX', 'CO', 'AR', 'CL', 'PE', 'EC', 'VE', 'UY', 'PA', 'CR'] },
  // LinkedIn filtra por título en origen (`INPUT_EXTRAS`): solo se paga lo que lleva closer, setter, televenta… en el título.
  { source: 'apify-linkedin', actor: 'valig/linkedin-jobs-scraper', maxItems: 15, capUsd: 0.008,
    terms: ['closer', 'setter', 'televenta'],
    countries: ['ES', 'MX', 'CO', 'AR', 'CL', 'PE', 'EC', 'UY', 'PA', 'CR', 'DO'] },
] as const;
export const sweepLabel = (term: string, country: string) => `${term} · ${country.toLowerCase()}`;
export const SWEEP_COMBOS: SweepCombo[] = SWEEP_ROUTES.flatMap(r => r.terms.flatMap(term => r.countries.map(country => ({ source: r.source, actor: r.actor, term, country, label: sweepLabel(term, country), maxItems: r.maxItems, capUsd: r.capUsd }))));

const key = (source: string, label: string) => `${source}|${label.toLowerCase()}`;
/**
 * La mitad de los huecos, para lo que ya trajo ofertas aprobadas (más por dólar primero, una vez al día); el resto, para lo que lleva más
 * tiempo sin mirarse. Así lo bueno se repite y nada se queda sin probar.
 */
export function pickSweep(runs: TuneRun[], offers: TuneOffer[], opts: { now: number; roomUsd: number; sources: string[]; max?: number }): SweepCombo[] {
  const stats = sweepStats(runs, offers), of = (c: SweepCombo): Stat | undefined => stats.get(key(c.source, c.label));
  const due = SWEEP_COMBOS.filter(c => opts.sources.includes(c.source) && opts.now - (of(c)?.last ?? 0) >= SWEEP_REPEAT_H * HOUR);
  const per = (c: SweepCombo) => { const s = of(c)!; return s.core / Math.max(s.usd, 0.001); };
  const max = opts.max ?? SWEEP_PER_PASS;
  const proven = due.filter(c => (of(c)?.core ?? 0) > 0).sort((a, b) => per(b) - per(a)).slice(0, Math.floor(max / 2));
  // Lo nunca buscado, alternando países (si no, el primer término agotaría la pasada): por posición del país dentro de su ruta.
  const rest = due.filter(c => !proven.includes(c)).map(c => ({ c, last: of(c)?.last ?? 0, turn: SWEEP_ROUTES.find(r => r.source === c.source)!.countries.findIndex(x => x === c.country) }))
    .sort((a, b) => a.last - b.last || a.turn - b.turn).map(x => x.c);
  const out: SweepCombo[] = []; let usd = 0;
  for (const c of [...proven, ...rest]) {
    if (out.length >= max) break;
    if (usd + c.capUsd > opts.roomUsd + 1e-9) continue;
    out.push(c); usd += c.capUsd;
  }
  return out;
}
/** Gastado hoy (UTC) por el barrido, contando el tope provisional de lo que sigue en marcha. */
export const sweptToday = (runs: TuneRun[], now: number) => { const d = new Date(now), start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); return runs.filter(r => r.sweep && Date.parse(r.started_at) >= start).reduce((t, r) => t + (Number(r.cost_usd) || 0), 0); };

export const sweepItems = (combos: SweepCombo[], rows: ActorRow[]): BatchItem[] => combos.flatMap(c => {
  const actor = rows.find(a => a.source === c.source && a.actor.toLowerCase() === c.actor);
  return actor ? [{ actor, label: c.label, capUsd: c.capUsd, vars: { query: c.term, country: c.country, max_items: c.maxItems } }] : [];
});
