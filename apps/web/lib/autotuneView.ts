// Lo que la app se ha cambiado sola, en lenguaje llano, para la pantalla «Búsqueda automática». Puro: recibe las filas guardadas y no inventa.
import { usablePlan, type PortalState, type TunePlan } from './autotune';

export type TuneView = {
  /** Última revisión; `null` si aún no hubo ninguna. */
  at: string | null;
  /** La última es vieja: la app ha vuelto sola al reparto de siempre. */
  stale: boolean;
  portals: Array<{ name: string; state: PortalState; why: string }>;
  changes: Array<{ at: string; text: string; good: boolean | null }>;
  watching: number; pinned: number;
};
/** Los nombres técnicos de los buscadores («autor/buscador») no le dicen nada a nadie. */
const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const plain = (text: string) => text.replace(/\b\d{4}-(\d{2})-(\d{2})\b/g, (_, m, d) => `${Number(d)} ${MONTHS[Number(m) - 1]}`).replace(/(\d)\.(\d)/g, '$1,$2').replace(/([(\s])1 buenas/g, '$11 buena').replace(/ \([\w.-]+\/[\w.-]+\)/g, '').replace(/disponible [\w.-]+\/[\w.-]+?\. Se/g, 'disponible uno de sus buscadores. Se');
const good = (text: string) => /dio peor resultado/.test(text) ? false : /se queda \(|vuelve a estar disponible/.test(text) ? true : null;
const parse = (note: unknown): TunePlan | null => { try { const p = JSON.parse(String(note)); return p?.v === 1 && Array.isArray(p.log) ? p as TunePlan : null; } catch { return null; } };

export function tuneView(rows: Array<{ note: unknown; created_at: string }>, active: Array<{ source: string; name: string }>, now = Date.now()): TuneView {
  const plans = rows.map(r => parse(r.note)).filter((p): p is TunePlan => p !== null), last = plans[0] ?? null;
  const order: PortalState[] = ['impulsar', 'normal', 'explorar'];
  return {
    at: last?.at ?? null, stale: last !== null && usablePlan(last, now) === null,
    portals: last ? active.flatMap(({ source, name }) => { const p = last.portals[source]; return p ? [{ name, state: p.state, why: p.why }] : []; }).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state) || a.name.localeCompare(b.name, 'es')) : [],
    changes: plans.flatMap(p => p.log.map(text => ({ at: p.at, text: plain(text), good: good(text) }))).slice(0, 12),
    watching: last?.watching.length ?? 0, pinned: last?.pins.filter(p => Date.parse(p.until) > now).length ?? 0,
  };
}
