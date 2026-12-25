// Tipos y cálculo del tablero de Alumnas que también usa el navegador (sin acceso a la base).
export const WEEKS = 12;
export const WEEK_GOAL = 5;
export type BoardStage = 'new' | 'entered' | 'applying' | 'interview' | 'offer' | 'paused';
export const STAGE_LABELS: Record<Exclude<BoardStage, 'paused'>, string> = { new: 'Sin entrar', entered: 'Entraron, sin aplicar', applying: 'Aplicando', interview: 'Con entrevista', offer: 'Con oferta recibida' };
export const WHY = {
  never: 'Aún no ha entrado', profile: 'Perfil sin terminar', unsent: 'Preparó y no envió', practises: 'Practica, pero no aplica', idle: 'No ha empezado ninguna',
  slowed: 'Esta semana no ha aplicado', waiting: 'Aplica, sin respuesta aún', answered: 'Ya le responden', interview: 'Tiene entrevista', offer: 'Tiene una oferta', paused: 'Acceso pausado',
} as const;
export type Why = keyof typeof WHY;
/** `last` = días desde su última actividad en 90 días (`null`: ninguna, o no se pudo leer si `activity` es falso). `practices` = 30 días. */
export type BoardRow = { id: string; email: string; status: 'invited' | 'active' | 'paused'; stage: BoardStage; why: Why; last: number | null; weeks: number[]; practices: number | null; sent: number; responded: number; drafts: number };
export type StudentBoard = { generated_at: string; activity: boolean; truncated: boolean; students: BoardRow[] };

export const SEEN = { recent: 'Últimos 2 días', week: '3 a 6 días', old: '7 días o más', never: 'Nunca' } as const;
export type Seen = keyof typeof SEEN;
export const seenOf = (row: BoardRow): Seen => row.stage === 'new' ? 'never' : row.last === null || row.last >= 7 ? 'old' : row.last >= 3 ? 'week' : 'recent';
export const lastText = (row: BoardRow, activity: boolean) => row.stage === 'new' ? 'Nunca' : !activity ? '—' : row.last === null ? 'Más de 90 días' : row.last === 0 ? 'Hoy' : row.last === 1 ? 'Ayer' : `Hace ${row.last} días`;
/** Primero quien lleva más tiempo parada: es a quien hay que ayudar antes. */
export const byNeed = (a: BoardRow, b: BoardRow) => (b.last ?? 91) - (a.last ?? 91) || a.email.localeCompare(b.email);

export function boardTotals(rows: BoardRow[]) {
  const current = rows.filter(row => row.stage !== 'paused');
  const at = (week: number) => ({ sent: current.reduce((n, row) => n + row.weeks[week], 0), people: current.filter(row => row.weeks[week]).length });
  const now = at(WEEKS - 1), before = at(WEEKS - 2);
  const reached = (...stages: BoardStage[]) => current.filter(row => stages.includes(row.stage)).length;
  return {
    total: current.length, entered: current.length - reached('new'), stalled: reached('entered'), now, before,
    average: now.people ? now.sent / now.people : null,
    trend: Array.from({ length: WEEKS }, (_, i) => at(i)),
    goal: Array.from({ length: WEEK_GOAL + 1 }, (_, n) => current.filter(row => row.stage !== 'new' && Math.min(WEEK_GOAL, row.weeks[WEEKS - 1]) === n).length),
    path: [{ key: 'a', label: 'Dadas de alta', value: current.length }, { key: 'b', label: 'Han entrado', value: current.length - reached('new') }, { key: 'c', label: 'Han aplicado', value: current.filter(row => row.sent).length },
      { key: 'd', label: 'Con entrevista', value: reached('interview', 'offer') }, { key: 'e', label: 'Con oferta recibida', value: reached('offer') }],
  };
}
