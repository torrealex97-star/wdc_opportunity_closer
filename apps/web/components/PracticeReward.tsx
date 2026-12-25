'use client';
import { ArrowRight, RotateCcw, Star } from 'lucide-react';
import { PersonaFace } from './PersonaFace';
import type { PracticeScenario } from './practiceScenarios';
import { stars, toNextStar, type NextMove } from '../lib/practiceStars';

export function Stars({ count }: { count: number }) {
  return <span className="stars" role="img" aria-label={`${count} de 3 estrellas`}>{[1, 2, 3].map(n => <Star key={n} size={15} className={n <= count ? 'is-on' : undefined} aria-hidden="true" />)}</span>;
}

export type PracticeStats = { best: Record<string, number>; xp: number | null; week: { done: number; target: number } | null };

// Los personajes de la sala, con las estrellas que lleva con cada uno. Todos abiertos: no hay nada que desbloquear.
export function Cast({ scenarios, stats, onPick }: { scenarios: PracticeScenario[]; stats: PracticeStats | null; onPick: (scenario: PracticeScenario) => void }) {
  const met = stats ? scenarios.filter(item => stats.best[item.id] !== undefined).length : 0;
  return <section className="cast" data-testid="cast" aria-label="Con quién practicar">
    <header><h2>{!met ? 'Elige con quién hablar' : met === scenarios.length ? 'Ya has hablado con todos' : `Has hablado con ${met} de ${scenarios.length}`}</h2>
      {stats?.week && <p>{stats.week.done >= stats.week.target ? 'Tus prácticas de la semana, hechas' : `${stats.week.done} de ${stats.week.target} prácticas esta semana`}</p>}</header>
    <ul>{scenarios.map(item => <li key={item.id}><button type="button" title={item.title} aria-label={`Practicar con ${item.persona.name}: ${item.title}`} className={stats?.best[item.id] !== undefined ? 'is-met' : undefined} onClick={() => onPick(item)}>
      <PersonaFace persona={item.persona} size="lg" /><b>{item.persona.name}</b>{stats && <Stars count={stars(stats.best[item.id])} />}</button></li>)}</ul>
  </section>;
}

// Al terminar: qué ha ganado (diferencia real antes/después de guardar) y qué hacer ahora. Sin sesión no hay cifras, solo el paso.
export default function PracticeReward({ scenario, score, before, after, move, onRepeat, moment = false }: { scenario: PracticeScenario; score: number | null; before: PracticeStats | null; after: PracticeStats | null; move: NextMove; onRepeat: () => void; /** Debajo se ofrece repetir solo el momento flojo: aquí no se repite el botón. */ moment?: boolean }) {
  const old = before?.best[scenario.id], best = after?.best[scenario.id], name = scenario.persona.name;
  const earned = before?.xp != null && after?.xp != null ? after.xp - before.xp : 0, star = best === undefined ? null : toNextStar(best);
  const title = best === undefined || !before ? 'Práctica hecha' : old === undefined ? `Ya conoces a ${name}` : best > old ? `Tu mejor nota con ${name}: ${best}` : `Una práctica más con ${name}`;
  const repeat = <button key="repeat" type="button" className={move.first === 'repeat' ? 'primary' : 'link-button'} onClick={onRepeat}>{move.first === 'repeat' && <RotateCcw size={16} aria-hidden="true" />}Repetir con {name}</button>;
  const apply = <a key="apply" className={move.first === 'apply' ? 'primary' : undefined} href={move.href}>{move.label}{move.first === 'apply' && <ArrowRight size={16} aria-hidden="true" />}</a>;
  return <section className="reward" data-testid="practice-reward" aria-label="Lo que has ganado">
    <PersonaFace persona={scenario.persona} size="xl" />
    <div role="status"><h2>{title}</h2>{best !== undefined && <Stars count={stars(best)} />}
      <p>{[earned > 0 && `+${earned} puntos`, best !== undefined && old !== undefined && best > old && `antes, ${old}`, star !== null && score !== null && `con ${star} ganas otra estrella`, after?.week && (after.week.done >= after.week.target ? 'semana de práctica cumplida' : `${after.week.done} de ${after.week.target} prácticas esta semana`)].filter(Boolean).join(' · ')}</p></div>
    <div className="reward-next">{moment ? apply : move.first === 'repeat' ? [repeat, apply] : [apply, repeat]}</div>
  </section>;
}
