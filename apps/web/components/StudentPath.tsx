import { Check } from 'lucide-react';
import type { Journey } from '../lib/studentJourney';

// El camino de la alumna, de su perfil a la oferta. Los hitos salen de lo que ha registrado, no de una estimación.
const TITLES: Record<Journey['milestones'][number]['id'], string> = { profile: 'Empieza por tu perfil.', first: 'Tu primera candidatura está muy cerca.', practice: 'Ensaya una llamada antes de que te contesten.', ten: 'Cada candidatura te acerca a una entrevista.', interview: 'Tu primera entrevista está más cerca.', offer: 'Estás en la recta final.' };

export default function StudentPath({ journey: j }: { journey: Journey }) {
  const current = j.milestones.findIndex(item => !item.done), next = j.milestones[current];
  const x = (i: number) => i % 2 ? 58 : 26;
  return <section className="path" aria-label="Tu camino" data-testid="student-path">
    <div><h2>{next ? TITLES[next.id] : 'Lo has conseguido.'}</h2>
      <ol>{j.milestones.map((item, i) => <li key={item.id} className={item.done ? 'is-done' : i === current ? 'is-current' : undefined} aria-current={i === current ? 'step' : undefined}>
        <span className="path-line" aria-hidden="true">{i < j.milestones.length - 1 && <svg viewBox="0 0 84 76"><path d={`M${x(i)} 20C${x(i)} 52 ${x(i + 1)} 62 ${x(i + 1)} 96`} /></svg>}<b style={{ left: x(i) }}>{item.done && <Check size={17} />}</b></span>
        <span><strong>{item.label}</strong><small>{item.detail}</small></span></li>)}</ol></div>
    {j.follow_up && <aside><h3>Toca hacer seguimiento de {j.follow_up.count === 1 ? 'una candidatura' : `${j.follow_up.count} candidaturas`}</h3>
      <p>{j.follow_up.count === 1 ? `La enviaste hace ${j.follow_up.days} días` : `Las enviaste hace ${j.follow_up.days} días o más`} y aún no hay respuesta. Un mensaje corto y amable suele bastar.</p><a className="primary" href="/alumna">Ver mis candidaturas</a></aside>}
  </section>;
}
