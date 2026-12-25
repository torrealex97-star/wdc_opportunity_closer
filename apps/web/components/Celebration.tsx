'use client';
import { useCallback, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { APPLIED_XP } from '../lib/applicationStages';

// Celebración al registrar una candidatura enviada. El confeti es decorativo (aria-hidden), no captura clics y se apaga
// con `prefers-reduced-motion`. No se cierra sola: el siguiente paso lo decide ella.
const COLORS = ['var(--accent)', 'var(--sage)', 'var(--gold)', 'var(--accent-soft)'] as const;
const PIECES = 26, MILESTONES = [1, 5, 10, 25], TURN = 2 * Math.PI * 62;

export type Sent = { total: number; week: number; target: number };
export function useCelebration() {
  const [celebration, setCelebration] = useState<Sent | null>(null);
  return { celebration, celebrate: useCallback((sent: Sent) => setCelebration(sent), []), close: useCallback(() => setCelebration(null), []) };
}

export default function Celebration({ total, week, target, onClose, applicationId }: Sent & { onClose: () => void; applicationId?: string }) {
  const pieces = useMemo(() => Array.from({ length: PIECES }, (_, i) => ({
    left: `${(i * 37) % 100}%`, delay: `${(i % 9) * 0.12}s`, duration: `${2.4 + (i % 5) * 0.25}s`, rotate: `${(i * 53) % 360}deg`, color: COLORS[i % COLORS.length], wide: i % 3 === 0,
  })), []);
  const left = target - week, next = MILESTONES.find(value => value > total);
  return <div className="celebration" role="status" aria-live="polite">
    <div className="confetti" aria-hidden="true">{pieces.map((piece, i) => <span key={i} style={{ left: piece.left, animationDelay: piece.delay, animationDuration: piece.duration, transform: `rotate(${piece.rotate})`, background: piece.color, width: piece.wide ? 10 : 6 }} />)}</div>
    <div className="celebration-card">
      <button type="button" className="icon-button" aria-label="Cerrar la celebración" onClick={onClose}><X size={18} /></button>
      <div className="celebration-ring"><svg viewBox="0 0 144 144" aria-hidden="true"><circle cx="72" cy="72" r="62" /><circle className="is-on" cx="72" cy="72" r="62" strokeDasharray={`${Math.min(1, week / target) * TURN} ${TURN}`} /></svg>
        <p><b>{week}</b> <span>de {target}</span></p></div>
      <h2>{MILESTONES.includes(total) ? `¡Hito: ${total} ${total === 1 ? 'candidatura' : 'candidaturas'}!` : '¡Enviada!'}</h2>
      <p>{left > 0 ? `Te ${left === 1 ? 'falta' : 'faltan'} ${left} para tu meta de la semana.` : 'Has cumplido tu meta de la semana.'} <strong>+{APPLIED_XP} puntos</strong></p>
      <dl className="celebration-stats"><div><dt>Enviadas en total</dt><dd>{total}</dd></div>{next && <div><dt>Próximo hito</dt><dd>{next}</dd></div>}</dl>
      <div className="celebration-actions">
        <a className="primary" href={applicationId ? `/?tab=entrevista&candidatura=${applicationId}` : '/?tab=practica'}>{applicationId ? 'Ensayar su entrevista' : 'Practicar 5 minutos'}</a>
        <button type="button" className="link-button" onClick={onClose}>Ahora no</button></div>
    </div>
  </div>;
}
