// Registro de incidencias de fuentes (SOFIA §8, tabla `source_incidents`, migración 20261130). Módulo PURO (lo usa también el navegador;
// la lectura de la base vive en `missionLoad.ts`):
// qué está abierto, qué revisión venció y en qué orden se atiende. Las etiquetas viven aquí (un solo sitio) y las usa el panel.

export const OPEN_STATES = ['INVESTIGATING', 'BLOCKED', 'TECHNICAL_BLOCKER'] as const;
export const CLOSED_STATES = ['RECOVERED', 'IMPROVED', 'NO_DEMAND', 'REPLACED'] as const;
export type IncidentState = typeof OPEN_STATES[number] | typeof CLOSED_STATES[number];
export type Incident = { id: string; source: string; state: IncidentState; cause: string; evidence: string; next_step: string | null; review_on: string | null; opened_at: string; closed_at: string | null };
export type IncidentSummary = { open: Incident[]; overdue: Incident[]; closed: Incident[]; byState: Partial<Record<IncidentState, number>> };

export const STATE_LABEL: Record<IncidentState, string> = {
  INVESTIGATING: 'Investigando', BLOCKED: 'Bloqueada', TECHNICAL_BLOCKER: 'Necesita algo externo',
  RECOVERED: 'Recuperada', IMPROVED: 'Mejorada', NO_DEMAND: 'Sin demanda', REPLACED: 'Sustituida',
};
export const CAUSE_LABEL: Record<string, string> = {
  KEYWORD_FAILURE: 'términos de búsqueda', SEARCH_SCOPE_FAILURE: 'alcance de la búsqueda (país, idioma, filtros)', DISCOVERY_FAILURE: 'descubrimiento',
  PAGINATION_FAILURE: 'paginación', EXTRACTION_FAILURE: 'extracción', PARSER_FAILURE: 'lectura de campos', ACCESS_FAILURE: 'acceso (403/429/5xx)',
  SOURCE_INACTIVE: 'fuente inactiva', DATE_VALIDATION_FAILURE: 'fecha no verificable', CLASSIFICATION_FAILURE: 'clasificación',
  DEDUPLICATION_FAILURE: 'deduplicación', STORAGE_FAILURE: 'almacenamiento', UNKNOWN_FAILURE: 'causa desconocida',
};

const isOpen = (i: Incident) => !i.closed_at && (OPEN_STATES as readonly string[]).includes(i.state);
/** Día UTC de `now` en AAAA-MM-DD: una revisión vence cuando su fecha es ANTERIOR a hoy (la de hoy aún está en plazo). */
const today = (now: Date) => now.toISOString().slice(0, 10);

export function summarizeIncidents(rows: Incident[], now: Date): IncidentSummary {
  const t = today(now);
  const overdueOf = (i: Incident) => Boolean(i.review_on && i.review_on < t);
  const open = rows.filter(isOpen).sort((a, b) => Number(overdueOf(b)) - Number(overdueOf(a)) || (a.review_on ?? '9999').localeCompare(b.review_on ?? '9999') || a.source.localeCompare(b.source));
  const closed = rows.filter(i => !isOpen(i)).sort((a, b) => (b.closed_at ?? b.opened_at).localeCompare(a.closed_at ?? a.opened_at));
  const byState: IncidentSummary['byState'] = {};
  for (const i of rows) byState[i.state] = (byState[i.state] ?? 0) + 1;
  return { open, overdue: open.filter(overdueOf), closed, byState };
}
