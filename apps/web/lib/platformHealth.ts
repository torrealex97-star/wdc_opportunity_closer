// Lectura de la salud técnica que ya publican `/api/status` y `/api/funnel` del motor (más la sonda de APIs de
// `/api/admin/overview`). Módulo puro: un dato ausente o raro es `null`, nunca 0; las métricas que no existen
// (p50/p95/p99, tasa de error, cuotas por proveedor, fallos históricos) NO se estiman: se declaran como hueco en el panel.

export const RUN_FRESH_HOURS = 26;
export type FreeSourcesSummary = {
  total: number | null; medidas: number | null; dando: number | null;
  pct: number | null; cumple: boolean | null; completa: boolean | null;
  alerta: string | null; sinMedir: number | null; windowPct: number | null;
};
export type WriteAllowanceSummary = {
  available: boolean | null; ok: boolean | null; reason: string | null;
  monthUsed: number | null; monthMax: number | null; dayUsed: number | null; dayMax: number | null; note: string | null;
};
export type SubrequestsSummary = {
  reserve: number | null; budget: number | null; fetchCost: number | null; deferred: string[] | null;
};
export type LatestRunHealth = {
  day: string | null; status: string | null; completedAt: string | null; stale: boolean | null;
};

const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);
const bool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);
const txt = (value: unknown, max = 500): string | null => {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text ? text.slice(0, max) : null;
};
const obj = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const pctValue = (value: unknown): number | null => {
  const n = num(value);
  return n !== null && n <= 100 ? n : null;
};
const listLength = (value: unknown): number | null => {
  if (Array.isArray(value)) return value.length;
  return num(value);
};

/** `totales.fuentes_gratis` del embudo. Sin cobertura completa el motor ya publica `pct: null`: se respeta. */
export function summarizeFreeSources(raw: unknown): FreeSourcesSummary | null {
  const o = obj(raw);
  if (!o) return null;
  const w = obj(o.ventana_7d);
  return {
    total: num(o.total), medidas: num(o.medidas), dando: num(o.dando), pct: pctValue(o.pct), cumple: bool(o.cumple_80),
    completa: bool(o.completa), alerta: txt(o.alerta), sinMedir: listLength(o.sin_medir), windowPct: w ? pctValue(w.pct) : null,
  };
}

/** Cuota de escritura D1 del mes/día tal como la lee el guardián del motor. */
export function summarizeWriteAllowance(raw: unknown): WriteAllowanceSummary | null {
  const o = obj(raw);
  if (!o) return null;
  const config = obj(o.config);
  const limitMonth = num(config?.month);
  const ratio = num(config?.ratio);
  // `max` cambia de significado cuando el freno diario es el que bloquea (`reason: 'day'`); el techo mensual
  // se deriva de la configuración efectiva, no se adivina.
  const monthMax = limitMonth !== null && ratio !== null && ratio > 0 && ratio <= 1
    ? Math.floor(limitMonth * ratio)
    : o.reason === 'day' ? null : num(o.max);
  return {
    available: bool(o.available), ok: bool(o.ok), reason: txt(o.reason, 80),
    monthUsed: num(o.month_writes), monthMax, dayUsed: num(o.day_writes), dayMax: num(o.day_max), note: txt(o.note),
  };
}

/** Presupuesto de peticiones por invocación y fuentes que la última pasada dejó aplazadas. */
export function summarizeSubrequests(raw: unknown): SubrequestsSummary | null {
  const o = obj(raw);
  if (!o) return null;
  const deferred = Array.isArray(o.deferred) ? o.deferred.filter((x): x is string => typeof x === 'string') : null;
  return { reserve: num(o.reserve), budget: num(o.budget), fetchCost: num(o.fetch_cost), deferred };
}

/** Frescura de la última pasada: más de 26 h cerrada es desactualizada; sin fecha válida no se afirma nada. */
export function latestRunHealth(run: { day?: unknown; status?: unknown; completed_at?: unknown } | null | undefined, now = Date.now()): LatestRunHealth {
  const day = txt(run?.day, 20);
  const status = txt(run?.status, 40);
  const completedAt = txt(run?.completed_at, 60);
  if (!completedAt) return { day, status, completedAt: null, stale: null };
  const t = Date.parse(completedAt);
  if (!Number.isFinite(t)) return { day, status, completedAt, stale: null };
  return { day, status, completedAt, stale: now - t > RUN_FRESH_HOURS * 3_600_000 };
}
