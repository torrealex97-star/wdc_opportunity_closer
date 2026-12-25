'use client';

import { useState } from 'react';
import { ArrowLeft, Check, CloudUpload, Gauge, Link2, LoaderCircle, ScanLine, Target, Type } from 'lucide-react';
import { BANT_LABELS, DECISION_LABELS, type PracticeBant } from '../lib/practiceRubrics';
import type { CallType } from '../lib/callType';
import { MAX_CALL_CHARS, parseCallTranscript } from '../lib/callReview';
import { retryPoint } from '../lib/retryMoment';
import type { PracticeScenario } from './practiceScenarios';
import RetryMoment from './RetryMoment';
import AcademyAssistant from './AcademyAssistant';

// Revisión de una llamada real: entrada separada del roleplay. La rúbrica sale de
// `analisis-llamadas-ventas`, en la sala del tipo de llamada (cierre o frío). Se puede pegar la
// transcripción, subir un audio (se transcribe en el servidor) o dar un enlace (Fathom, Drive,
// YouTube); después se puntúa paso a paso. La transcripción no se guarda.
type Axis = { id: string; label: string; score: number; note: string; quote: string; right?: string; improve?: string };
type Debrief = {
  summary: string;
  focus?: string;
  strengths: string[];
  improvements: string[];
  axes?: Axis[];
  score?: number;
  scores?: unknown;
  bant?: PracticeBant;
  signals?: { id: string; label: string; detail: string; quote: string }[];
  said?: string;
  model?: string;
  next: string;
  scenario?: string;
};
type CallTypeInfo = { type: CallType; source: 'explicita' | 'detectada'; confidence: 'alta' | 'media' | 'baja'; reason: string };
type Source = 'texto' | 'audio' | 'enlace';
const band = (score: number) => score >= 70 ? 'alto' : score >= 40 ? 'medio' : 'bajo';
const SOURCES: Array<{ id: Source; label: string; icon: typeof Type }> = [
  { id: 'texto', label: 'Pegar texto', icon: Type },
  { id: 'audio', label: 'Subir audio', icon: CloudUpload },
  { id: 'enlace', label: 'Poner enlace', icon: Link2 },
];

export default function CallReview({ onBack, partner, onPractice }: { onBack: () => void; partner: (type: CallType) => PracticeScenario; onPractice: (scenario: PracticeScenario) => void }) {
  const [source, setSource] = useState<Source>('texto');
  const [transcript, setTranscript] = useState('');
  const [url, setUrl] = useState('');
  const [audio, setAudio] = useState<File | null>(null);
  const [callType, setCallType] = useState<'auto' | CallType>('auto');
  const [step, setStep] = useState('');
  const [error, setError] = useState('');
  const [debrief, setDebrief] = useState<Debrief | null>(null);
  const [detected, setDetected] = useState<CallTypeInfo | null>(null);

  async function ask(url: string, init: RequestInit) {
    const response = await fetch(url, { method: 'POST', ...init });
    const data = await response.json().catch(() => ({})) as { transcript?: string; detail?: string; debrief?: Debrief; call_type?: CallTypeInfo };
    if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'No se ha podido revisar la llamada. Inténtalo otra vez.');
    return data;
  }
  const json = (body: unknown): RequestInit => ({ headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  // Un solo botón: si hace falta, primero se transcribe y se separa quién habla; después se evalúa.
  async function review() {
    setError('');
    try {
      let text = transcript;
      if (source !== 'texto' || !parseCallTranscript(text).ok) {
        const form = new FormData();
        if (source === 'audio') { if (!audio) throw new Error('Elige un archivo de audio.'); form.set('audio', audio); }
        if (source === 'enlace' && !url.trim()) throw new Error('Pega el enlace de la llamada.');
        setStep(source === 'audio' ? 'Escuchando tu llamada…' : 'Separando quién habla…');
        text = (await ask('/api/practice/review-source', source === 'audio' ? { body: form } : json(source === 'enlace' ? { url: url.trim() } : { text }))).transcript ?? '';
        if (!text) throw new Error('La llamada ha llegado sin texto.');
        // Ya preparada: si la evaluación falla, no hay que volver a subirla.
        setTranscript(text); setSource('texto');
      }
      setStep('Buscando la frase que más puede mejorar…');
      const data = await ask('/api/practice', json({ mode: 'review', transcript: text, call_type: callType }));
      if (!data.debrief) throw new Error('No se ha recibido la revisión. Inténtalo otra vez.');
      setDebrief(data.debrief); setDetected(data.call_type ?? null);
    } catch (exception) {
      setError((exception as Error).message);
    } finally { setStep(''); }
  }

  if (debrief) {
    const type = detected?.type ?? 'closer', mate = partner(type), parsed = parseCallTranscript(transcript);
    const heard = parsed.ok ? retryPoint(parsed.turns, debrief.said)?.at(-1) : undefined;
    const detail = <>
      {typeof debrief.score === 'number' && debrief.axes?.length ? <div className="practice-score">
        <div className="practice-score-total" data-band={band(debrief.score)}>
          <Gauge size={16} /><b>{debrief.score}</b><span>/100</span><small>ejecución</small>
        </div>
        <div className="practice-score-detail">
          <div className="practice-score-head"><h2>{`Los ${debrief.axes.length} criterios`}</h2><small>Mide cómo llevaste la llamada, no si se vendió.</small></div>
          <dl className="practice-axes">{debrief.axes.map(axis => <div className="practice-axis" key={axis.id}>
            <dt><span>{axis.label}</span><b data-band={band(axis.score)}>{axis.score}</b></dt>
            <div className="practice-bar" role="meter" aria-valuenow={axis.score} aria-valuemin={0} aria-valuemax={100} aria-label={`${axis.label}: ${axis.score} de 100`}><i data-band={band(axis.score)} style={{ width: `${axis.score}%` }} /></div>
            {axis.note && <dd>{axis.note}</dd>}
            {(axis.right || axis.improve) && <dd className="practice-axis-steps">
              {axis.right && <span className="is-right"><Check size={12} />{axis.right}</span>}
              {axis.improve && <span className="is-improve"><Target size={12} />{axis.improve}</span>}
            </dd>}
            {axis.quote && <blockquote>«{axis.quote}»</blockquote>}
          </div>)}</dl>
        </div>
      </div> : null}
      {debrief.bant && <div className="practice-bant">
        <span className="eyebrow">CUALIFICACIÓN Y DECISIÓN</span>
        <dl className="practice-bant-grid">{(['budget', 'authority', 'need', 'timing'] as const).map(letter => {
          const item = debrief.bant![letter];
          return <div key={letter}><dt><b>{item.status}</b> {BANT_LABELS[letter]}</dt>{item.quote && <dd>«{item.quote}»</dd>}</div>;
        })}</dl>
        <p className="practice-bant-decision"><strong>Decisión:</strong> {DECISION_LABELS[debrief.bant.decision]}</p>
      </div>}
      {debrief.focus && !debrief.said && <div className="practice-focus"><span className="eyebrow">LA CORRECCIÓN PRIORITARIA · UNA SOLA</span><p>{debrief.focus}</p></div>}
      <div className="practice-columns">
        <div><h2><Check size={17} />Qué funcionó</h2><ul>{debrief.strengths.map(item => <li key={item}>{item}</li>)}</ul></div>
        <div><h2><Target size={17} />Qué corregir</h2><ul>{debrief.improvements.map(item => <li key={item}>{item}</li>)}</ul></div>
      </div>
      {debrief.signals?.length ? <div className="practice-signals">
        <h2><Gauge size={17} />Señales calculadas</h2>
        <p className="practice-signals-note">Medidas sobre el texto, sin IA: son observaciones, no parte de la nota.</p>
        <ul>{debrief.signals.map(signal => <li key={signal.id}>
          <strong>{signal.label}</strong>
          <p>{signal.detail}</p>
          {signal.quote && <blockquote>«{signal.quote}»</blockquote>}
        </li>)}</ul>
      </div> : null}
    </>;
    return <section className="practice practice-debrief" data-testid="call-review">
      <button className="practice-back" type="button" onClick={() => { setDebrief(null); setDetected(null); setTranscript(''); setUrl(''); setAudio(null); }}><ArrowLeft size={16} />Revisar otra llamada</button>
      <h1>Qué pasó en la llamada.</h1>
      <p className="practice-summary">{debrief.summary}</p>
      {debrief.said && debrief.model && <RetryMoment focus={debrief.focus} name="Te dijo" heard={heard?.content} said={debrief.said} model={debrief.model} byVoice main action={`Practicarlo con ${mate.persona.name}`} onRetry={() => onPractice(mate)} />}
      {debrief.said ? <details className="mo-more"><summary>Ver mi nota y el detalle{typeof debrief.score === 'number' && <small>{debrief.score} de 100</small>}</summary>{detail}</details> : detail}
      {debrief.model && !debrief.said && <div className="practice-model"><span className="eyebrow">CÓMO PODRÍA SONAR</span><p>{debrief.model}</p></div>}
      <div className="practice-next"><span className="eyebrow">SIGUIENTE PASO</span><p>{debrief.next}</p></div>
      {!debrief.said && <div className="practice-actions"><button type="button" className="primary" onClick={() => onPractice(mate)}>Practicarlo con {mate.persona.name}</button></div>}
      <p className="practice-note">{detected && <>Revisada como {type === 'frio' ? 'llamada en frío' : 'llamada con cita'}{detected.source === 'detectada' && ', según lo que se dijo'}. </>}La estima una IA y no es una nota oficial. Tu llamada no se guarda.</p>
    </section>;
  }

  const ready = source === 'texto' ? Boolean(transcript.trim()) : source === 'audio' ? Boolean(audio) : Boolean(url.trim());
  return <section className="practice rl" data-testid="call-review-entry">
    <button className="practice-back" type="button" onClick={onBack}><ArrowLeft size={16} />Volver a la práctica</button>
    <h1>Trae una llamada tuya.</h1>
    <p className="rl-lead">Te digo qué frase cambiar primero y la practicas en el momento.</p>
    <form className="rl-card" onSubmit={event => { event.preventDefault(); void review(); }}>
      <div className="rl-tabs" role="tablist" aria-label="Fuente de la llamada">
        {SOURCES.map(item => { const Icon = item.icon; return <button key={item.id} type="button" role="tab" aria-selected={source === item.id} disabled={Boolean(step)} onClick={() => { setSource(item.id); setError(''); }}><Icon size={17} aria-hidden="true" />{item.label}</button>; })}
      </div>
      {source === 'texto' && <label className="rl-field" htmlFor="call-transcript">Transcripción<textarea id="call-transcript" rows={9} maxLength={MAX_CALL_CHARS} value={transcript} onChange={event => setTranscript(event.target.value)} placeholder="Pega aquí la conversación, tal como la tengas." /></label>}
      {source === 'audio' && <label className="rl-drop" htmlFor="call-audio"><CloudUpload size={26} aria-hidden="true" /><b>{audio?.name ?? 'Elegir el audio'}</b><small>Hasta 20 MB</small><input id="call-audio" type="file" accept="audio/*,video/mp4,video/mpeg" onChange={event => setAudio(event.target.files?.[0] ?? null)} /></label>}
      {source === 'enlace' && <label className="rl-field" htmlFor="call-url">Enlace de Fathom, Google Drive o YouTube<input id="call-url" type="url" value={url} onChange={event => setUrl(event.target.value)} placeholder="https://" /><small>Tiene que poder abrirlo cualquiera con el enlace.</small></label>}
      <details className="rl-type"><summary>Tipo de llamada: <b>{callType === 'auto' ? 'se detecta sola' : callType === 'frio' ? 'en frío' : 'con cita'}</b></summary>
        <fieldset><legend className="sr-only">Tipo de llamada</legend>
          {([['auto', 'Detectarla sola'], ['closer', 'Con cita: ya te esperaba'], ['frio', 'En frío: no te esperaba']] as const).map(([value, label]) =>
            <label key={value} className="check-label"><input type="radio" name="call-type" value={value} checked={callType === value} onChange={() => setCallType(value)} />{label}</label>)}
        </fieldset>
      </details>
      {error && <p className="alert error" role="alert">{error}</p>}
      <button type="submit" className="primary rl-main" disabled={Boolean(step) || !ready}>{step ? <LoaderCircle className="spin" size={18} aria-hidden="true" /> : <ScanLine size={18} aria-hidden="true" />}{step || 'Evaluar llamada'}</button>
      <p className="rl-note">No se guarda. Un proveedor de IA la lee para evaluarla{source === 'texto' ? ': quita nombres, teléfonos y datos de la otra persona.' : '. Trae solo llamadas que tengas permiso para usar.'}</p>
    </form>
    <details className="rl-help"><summary>Tengo una duda sobre el método</summary><AcademyAssistant room="revision" /></details>
  </section>;
}
