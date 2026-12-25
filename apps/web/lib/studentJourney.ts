import { SENT, type AppStatus } from './applicationStages';
import { madridDay, mondayOf, type ActivityRow } from './studentActivity';
import { GOAL_TARGETS } from './studentRetention';

// El camino de la alumna: qué toca hoy, cómo va su semana y qué hitos lleva. Todo se DERIVA de su actividad y de sus
// candidaturas (días de Madrid). Descansar un día se dice como descanso: no se penaliza ni se amenaza con perder nada.
export const FOLLOW_UP_DAYS = 5;
export const MILESTONE_SENDS = 10;

export type DayState = 'done' | 'rest' | 'today' | 'ahead';
export type Milestone = { id: 'profile' | 'first' | 'practice' | 'ten' | 'interview' | 'offer'; label: string; detail: string; done: boolean };
export type Journey = {
  week: { sent: number; target: number; practiced: number; practice_target: number; days: { day: string; letter: string; state: DayState }[] };
  today: { picked: boolean; sent: boolean; practiced: boolean };
  sent_total: number;
  follow_up: { count: number; days: number } | null;
  milestones: Milestone[];
};
type App = { status: string; applied_at: string | null; updated_at?: string };

const LETTERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const shift = (key: string, days: number) => { const [y, m, d] = key.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10); };
const gap = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
export const wasSent = (app: App) => Boolean(app.applied_at) || (SENT as readonly string[]).includes(app.status as AppStatus);

export function journey(rows: Pick<ActivityRow, 'kind' | 'created_at'>[], apps: App[], profileReady: boolean, now = new Date()): Journey {
  const today = madridDay(now), monday = mondayOf(today);
  const sent = apps.filter(wasSent), sentDays = sent.flatMap(app => app.applied_at ? [madridDay(app.applied_at)] : []);
  const practices = rows.filter(row => row.kind === 'practice').map(row => madridDay(row.created_at)), practiceDays = new Set(practices);
  const moved = new Set([...sentDays, ...practiceDays]);
  const interview = apps.some(app => app.status === 'interview' || app.status === 'offer'), offer = apps.some(app => app.status === 'offer');
  const waiting = apps.flatMap(app => app.status === 'applied' && app.applied_at ? [gap(madridDay(app.applied_at), today)] : []).filter(days => days >= FOLLOW_UP_DAYS);
  const left = Math.max(0, MILESTONE_SENDS - sent.length);
  return {
    week: {
      sent: sentDays.filter(day => day >= monday).length, target: GOAL_TARGETS.applications,
      practiced: practices.filter(day => day >= monday).length, practice_target: GOAL_TARGETS.practices,
      days: LETTERS.map((letter, i) => { const day = shift(monday, i); return { day, letter, state: moved.has(day) ? 'done' : day === today ? 'today' : day < today ? 'rest' : 'ahead' }; }),
    },
    today: {
      sent: sentDays.includes(today), practiced: practiceDays.has(today),
      picked: sentDays.includes(today) || apps.some(app => app.status === 'draft' || app.status === 'opened'),
    },
    sent_total: sent.length,
    follow_up: waiting.length ? { count: waiting.length, days: Math.min(...waiting) } : null,
    milestones: [
      { id: 'profile', label: 'Perfil listo', done: profileReady, detail: profileReady ? 'Hecho' : 'Con él elegimos tus ofertas' },
      { id: 'first', label: 'Primera candidatura', done: sent.length > 0, detail: sent.length ? 'Hecha' : 'La que más cuesta es la primera' },
      { id: 'practice', label: 'Primera práctica', done: practices.length > 0, detail: practices.length ? 'Hecha' : 'Cinco minutos y no la oye nadie' },
      { id: 'ten', label: `${MILESTONE_SENDS} candidaturas`, done: !left, detail: left ? `Llevas ${sent.length}: te ${left === 1 ? 'falta' : 'faltan'} ${left}` : `Llevas ${sent.length}` },
      { id: 'interview', label: 'Primera entrevista', done: interview, detail: interview ? 'Conseguida' : 'Prepárala antes en «Entrevistas»' },
      { id: 'offer', label: 'Oferta recibida', done: offer, detail: offer ? 'Lo has conseguido' : 'La meta de este camino' },
    ],
  };
}
