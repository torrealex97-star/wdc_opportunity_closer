import type { AppStatus } from './applicationStages';
// Estrellas por personaje, siempre a partir de su mejor nota guardada: 1 por hablar con él, 2 desde 60 y 3 desde 80.
// Hablar ya cuenta: la primera estrella no depende de hacerlo bien.
export const STAR_AT = [0, 60, 80] as const;
export const stars = (best: number | null | undefined) => typeof best === 'number' ? STAR_AT.filter(floor => best >= floor).length : 0;
export const toNextStar = (best: number) => STAR_AT.find(floor => floor > best) ?? null;

type Open = { id: string; status: AppStatus; offer_title: string };
export type NextMove = { first: 'repeat' | 'apply'; label: string; href: string };
// Qué hacer después de practicar. Aplicar está siempre a mano: una nota baja propone repetir, nunca le cierra el paso.
export function nextMove(score: number | null, applications: Open[], practicedId?: string): NextMove {
  const open = applications.filter(app => app.status === 'draft' || app.status === 'opened');
  const app = open.find(item => item.id === practicedId) ?? open[0];
  return { first: score !== null && score < STAR_AT[1] ? 'repeat' : 'apply', label: app ? 'Enviar mi candidatura' : 'Buscar una oferta', href: app ? '/alumna' : '/' };
}
