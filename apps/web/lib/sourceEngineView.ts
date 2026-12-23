// Agrupación de fuentes para el Motor de fuentes. Una fuente sin dato (`seen === null`) no es una fuente
// inactiva: se muestra aparte y nunca se esconde bajo «aún no ha recogido nada». Pura para probarla sin navegador.
export type EngineSourceRow = { source: string; seen: number | null; cost_usd: number | null };

export function partitionEngineRows<T extends EngineSourceRow>(rows: T[]): { active: T[]; unknown: T[]; idle: T[] } {
  const hasActivity = (row: T) => (row.seen ?? 0) > 0 || (row.cost_usd ?? 0) > 0;
  const active = rows.filter(hasActivity)
    .sort((a, b) => (b.cost_usd ?? 0) - (a.cost_usd ?? 0) || (b.seen ?? 0) - (a.seen ?? 0));
  const rest = rows.filter(row => !hasActivity(row));
  const unknown = rest.filter(row => row.seen === null).sort((a, b) => a.source.localeCompare(b.source));
  const idle = rest.filter(row => row.seen !== null).sort((a, b) => a.source.localeCompare(b.source));
  return { active, unknown, idle };
}
