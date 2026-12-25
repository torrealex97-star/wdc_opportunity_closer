'use client';
import { Phone, RotateCcw } from 'lucide-react';

// Un solo momento de la práctica: qué le dijeron, qué contestó y cómo podría sonar. Repetirlo empieza justo ahí, no desde el principio.
export default function RetryMoment({ focus, name, heard, said, model, byVoice, main, onRetry, action = 'Repetir desde aquí' }: { focus?: string; name?: string; heard?: string; said: string; model: string; byVoice: boolean; /** Es lo primero que conviene hacer: nota baja. */ main: boolean; onRetry?: () => void; action?: string }) {
  return <section className="mo" data-testid="retry-moment" aria-label="El momento que más puede mejorar">
    <h2>{focus || 'El momento que más puede mejorar'}</h2>
    <dl>
      {heard && <div><dt>{name}</dt><dd>«{heard}»</dd></div>}
      <div><dt>Tú dijiste</dt><dd>«{said}»</dd></div>
      <div className="is-better"><dt>Podría sonar así</dt><dd>«{model.replace(/^[«"“]+|[»"”]+$/g, '')}»</dd></div>
    </dl>
    {onRetry && <div className="mo-go"><button type="button" className={main ? 'primary' : undefined} onClick={onRetry}>{byVoice ? <Phone size={17} aria-hidden="true" /> : <RotateCcw size={17} aria-hidden="true" />}{action}</button><p>Con tus palabras. No hace falta que lo digas igual.</p></div>}
  </section>;
}
