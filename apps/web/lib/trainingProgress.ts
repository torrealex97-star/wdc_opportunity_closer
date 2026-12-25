import type { PracticeTrack } from '../components/practiceScenarios';
import type { TrainingCourse } from './trainingCourses';
import { quizPassed } from './trainingQuiz';

// Avance de Formación: el mejor intento de cada curso, leído de su actividad guardada. Así es el mismo en el móvil y en el ordenador.
export type Attempt = { correct: number; total: number; missed: string[] };
export type Best = Record<string, Attempt>;
type Row = { kind: string; ref: string | null; created_at: string; detail: Record<string, unknown> };

/** Mejor intento; con los mismos aciertos, el más reciente. */
export function bestReviews(rows: Row[]): Best {
  const out: Best = {};
  for (const row of [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const { met, total, missed } = row.detail;
    if (row.kind !== 'training_review' || !row.ref || typeof met !== 'number' || typeof total !== 'number' || typeof row.detail.lesson === 'string') continue;
    if (!out[row.ref] || met >= out[row.ref].correct) out[row.ref] = { correct: met, total, missed: Array.isArray(missed) ? missed.filter((id): id is string => typeof id === 'string') : [] };
  }
  return out;
}
/** Lo guardado en su cuenta manda; lo de este navegador solo suma si es mejor (un repaso hecho sin conexión). */
export function mergeBest(local: Best, saved: Best): Best {
  const out = { ...saved };
  for (const [id, item] of Object.entries(local)) if (!out[id] || item.correct > out[id].correct) out[id] = item;
  return out;
}
export const approved = (best: Best, id: string) => Boolean(best[id]) && quizPassed(best[id].correct, best[id].total);
/** El primer curso sin aprobar, en el orden de la hoja. `null` cuando están todos. */
export const currentCourse = (courses: TrainingCourse[], best: Best) => courses.find(course => !approved(best, course.id)) ?? null;
// Dónde se practica lo de cada curso. Lo que no está aquí se practica en la llamada de cierre.
const ROOMS: Record<string, PracticeTrack> = { 'identidad-profesional-de-la-closer': 'entrevista', 'captacion-de-proyectos': 'entrevista', 'domina-el-seguimiento': 'setter', herramientas: 'setter' };
export const roomFor = (courseId: string): PracticeTrack => ROOMS[courseId] ?? 'closer';
/** «3:50:53» → «3 h 50 min». */
export function spoken(duration: string): string {
  const [h, m, s] = duration.split(':').map(Number);
  if (![h, m, s].every(Number.isFinite)) return duration;
  const minutes = m + (s >= 30 ? 1 : 0), hours = h + Math.floor(minutes / 60), rest = minutes % 60;
  return [hours && `${hours} h`, (rest || !hours) && `${Math.max(rest, hours ? 0 : 1)} min`].filter(Boolean).join(' ');
}
