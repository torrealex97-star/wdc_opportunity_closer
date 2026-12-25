'use client';
import { ArrowLeft, BriefcaseBusiness, LoaderCircle, Phone, RotateCcw } from 'lucide-react';
import { PersonaFace } from './PersonaFace';
import type { PracticeScenario } from './practiceScenarios';
import VoiceCallPanel from './VoiceCallPanel';
import VoiceConsentBox from './VoiceConsentBox';
import type { CallEnd, useVoiceCall } from './useVoiceCall';

// Sala de llamada: antes, con quién hablas y para qué; durante, solo la llamada; al colgar, el feedback llega solo.
type Props = {
  scenario: PracticeScenario; offer: { title: string; company: string | null } | null;
  call: ReturnType<typeof useVoiceCall>; caption: string; ended: CallEnd['by'] | null; answers: number;
  busy: boolean; error: string; needsConsent: boolean; onConsent: (accepted: boolean) => void;
  onCall: (resume: boolean) => void; onFeedback: () => void; onType: () => void; onExit: () => void;
};

export default function CallRoom({ scenario, offer, call, caption, ended, answers, busy, error, needsConsent, onConsent, onCall, onFeedback, onType, onExit }: Props) {
  const { persona } = scenario, enough = answers >= 2;
  const state = call.active ? 'call' : busy ? 'feedback' : ended && !call.error ? 'after' : ended ? 'cut' : 'before';
  return <section className="practice vr" data-testid="call-room" data-state={state}>
    <button className="practice-back" type="button" onClick={onExit}><ArrowLeft size={16} />Salir</button>
    <div className="vr-card">
      {state === 'call'
        ? <VoiceCallPanel name={persona.name} phase={call.phase} mode={call.mode} muted={call.muted} level={call.level} remaining={call.remaining} caption={caption} onMute={call.toggleMute} onHangup={() => void call.end()} />
        : <div className="vr-who"><PersonaFace persona={persona} size="xl" /><h1>{persona.name}</h1>
          <p>{offer ? `${persona.role} · ${offer.title}${offer.company ? `, ${offer.company}` : ''}` : persona.role}</p></div>}

      {state === 'before' && <>
        <p className="vr-context">{offer ? <><BriefcaseBusiness size={16} aria-hidden="true" /> Conoce el anuncio y te preguntará por él.</> : scenario.summary}</p>
        {needsConsent ? <VoiceConsentBox onChange={onConsent} />
          : <button type="button" className="primary vr-main" data-testid="start-call" onClick={() => onCall(false)}><Phone size={19} />Llamar a {persona.name}</button>}
        {call.error && <p className="alert error" role="alert">{call.error}</p>}
        <p className="vr-hint">{scenario.minutes} minutos o menos. Busca un sitio tranquilo y, si puedes, ponte auriculares.</p>
      </>}

      {state === 'feedback' && <p className="vr-wait" role="status"><LoaderCircle size={18} className="spin" /> Repasando tu llamada…</p>}

      {(state === 'after' || state === 'cut') && <>
        <h2>{state === 'cut' ? 'Se ha cortado' : enough ? 'Llamada terminada' : 'Ha sido muy corta'}</h2>
        <p className="vr-context">{state === 'cut' ? `${persona.name} recuerda lo que habéis hablado: puedes seguir donde estabais.` : enough ? 'Tu feedback está a un toque.' : 'Contesta al menos dos veces y te digo qué ha funcionado y qué pulir.'}</p>
        {error && <p className="alert error" role="alert">{error}</p>}
        <div className="vr-actions">
          {state === 'cut' && answers > 0 ? <button type="button" className="primary vr-main" onClick={() => onCall(true)}><Phone size={18} />Seguir la llamada</button>
            : enough ? <button type="button" className="primary vr-main" onClick={onFeedback}>Ver mi feedback</button>
            : <button type="button" className="primary vr-main" onClick={() => onCall(false)}><RotateCcw size={18} />Volver a llamar</button>}
          {state === 'cut' && enough && <button type="button" onClick={onFeedback}>Ver mi feedback</button>}
        </div>
      </>}
    </div>
    {state === 'before' || state === 'call' ? <div className="vr-goals"><h2>Tu objetivo</h2><ol>{scenario.objectives.map(goal => <li key={goal}>{goal}</li>)}</ol></div> : null}
    {!call.active && !busy && <button type="button" className="link-button vr-type" onClick={onType}>Prefiero practicar escribiendo</button>}
  </section>;
}
