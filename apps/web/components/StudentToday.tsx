'use client';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, Check, Copy, ExternalLink, LoaderCircle, Moon } from 'lucide-react';
import Celebration, { useCelebration } from './Celebration';
import CopyChips, { type CopyField } from './CopyChips';
import { useReturned } from './useReturned';
import type { Journey } from '../lib/studentJourney';
import type { AppStatus } from '../lib/applicationStages';
import { displayTitle, payText } from '../lib/offerText';

// «Hoy»: lo primero que ve la alumna con sesión. Una sola oferta y un solo siguiente paso (elegir → aplicar → practicar).
// La app no envía nada: ella abre el anuncio, aplica allí y lo marca aquí. Vive en «Mi progreso»: «Oportunidades» no se toca.
// Sin sesión no enseña nada; `onSent` avisa para que el resto de la pantalla se actualice.
type Match = { opportunity: { id: string; original_title: string; company: string; location: string; modality: string; compensation: string; source_url: string; source_code?: string | null }; score: number; reasons: string[] };
type App = { id: string; offer_ref: string; offer_title: string; offer_company: string | null; offer_url: string; status: AppStatus; cover_message: string | null; applied_at: string | null };
type Data = { journey: Journey | null; ready: boolean; hint?: string; matches: Match[] | null; apps: App[]; copy: CopyField[] };
const NTH = ['primera', 'segunda', 'tercera', 'cuarta', 'quinta'];

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/student/${path}`, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...init });
  const body = await response.json().catch(() => ({})) as T & { detail?: string };
  if (!response.ok) throw Object.assign(new Error(body.detail ?? 'No se pudo completar. Inténtalo de nuevo.'), { status: response.status });
  return body;
}

function headline(j: Journey): string {
  if (j.today.sent && j.today.practiced) return 'Por hoy, hecho. Descansa tranquila.';
  if (j.week.sent >= j.week.target) return 'Has cumplido tu semana.';
  if (!j.sent_total) return 'Hoy puede salir tu primera candidatura.';
  return `Estás a un paso de tu ${NTH[j.week.sent] ?? 'próxima'} candidatura de la semana.`;
}

function Steps({ today, onPractice }: { today: Journey['today']; onPractice: () => void }) {
  const steps = [{ label: 'Elegir oferta', done: today.picked }, { label: 'Aplicar', done: today.sent }, { label: 'Practicar 5 min', done: today.practiced }];
  const current = steps.findIndex(step => !step.done);
  return <ol className="td-steps" aria-label="Tus tres pasos de hoy">
    <svg viewBox="0 0 300 110" preserveAspectRatio="none" aria-hidden="true"><path className={today.picked ? 'is-done' : undefined} d="M50 34C90 6 110 22 150 60" /><path className={today.sent ? 'is-done' : undefined} d="M150 60C190 98 215 84 250 62" /></svg>
    {steps.map((step, i) => {
      const state = step.done ? 'done' : i === current ? 'current' : 'next', dot = <b>{step.done ? <Check size={20} aria-hidden="true" /> : i + 1}</b>;
      return <li key={step.label} className={`is-${state}`} aria-current={state === 'current' ? 'step' : undefined}>
        {i === 2 && !step.done ? <button type="button" onClick={onPractice}>{dot}<span>{step.label}</span></button> : <>{dot}<span>{step.label}{step.done && <em className="sr-only"> (hecho)</em>}</span></>}</li>;
    })}</ol>;
}

export function WeekDots({ week }: { week: Journey['week'] }) {
  const words = { done: 'con actividad', rest: 'descanso', today: 'hoy', ahead: 'por llegar' } as const;
  return <div className="td-week" data-testid="today-week"><p><strong>{week.sent} de {week.target} candidaturas esta semana</strong><strong>{week.practiced} de {week.practice_target} prácticas</strong>{week.days.some(day => day.state === 'rest') && <span><Moon size={13} aria-hidden="true" /> descansar no resta</span>}</p>
    <ol>{week.days.map(day => <li key={day.day} className={`is-${day.state}`}><i>{day.state === 'done' ? <Check size={15} aria-hidden="true" /> : day.state === 'rest' ? <Moon size={14} aria-hidden="true" /> : null}</i>{day.letter}<span className="sr-only">: {words[day.state]}</span></li>)}</ol></div>;
}

export default function StudentToday({ onPractice, onSent, refreshKey = 0, profileHref = '/alumna' }: { onPractice: () => void; onSent: () => void; refreshKey?: number; profileHref?: string }) {
  const [state, setState] = useState<'loading' | 'out' | 'error' | 'ready'>('loading');
  const [data, setData] = useState<Data | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false); const [note, setNote] = useState(''); const [error, setError] = useState('');
  const [another, setAnother] = useState(false);
  const { celebration, celebrate, close } = useCelebration();

  const load = useCallback(async () => {
    try {
      const [progress, mine, offers] = await Promise.all([call<{ journey?: Journey | null }>('progress?days=30'), call<{ applications: App[]; copy?: CopyField[] }>('applications'),
        call<{ ready: boolean; hint?: string; matches: Match[] }>('matches').catch(() => null)]);
      setData({ journey: progress.journey ?? null, apps: mine.applications, copy: mine.copy ?? [], ready: offers?.ready ?? true, hint: offers?.hint, matches: offers?.matches ?? null }); setState('ready');
    } catch (e) { setState([401, 403].includes((e as { status?: number }).status ?? 0) ? 'out' : 'error'); }
  }, []);
  useEffect(() => { void load(); }, [load, refreshKey]);
  // Al volver de la web de la empresa, la pregunta es una sola: ¿la has enviado?
  const [away, setAway] = useState(false), [back, setBack] = useState(false), [sentId, setSentId] = useState('');
  useReturned(away, () => { setAway(false); setBack(true); setNote(''); });

  if (state === 'loading') return <p className="card-meta" role="status"><LoaderCircle size={14} className="spin" /> Preparando tu día…</p>;
  if (state !== 'ready' || !data?.journey) return null;
  const j = data.journey;
  const open = data.apps.filter(app => app.status === 'draft' || app.status === 'opened');
  const known = new Set(data.apps.map(app => app.offer_ref));
  const queue = [...open.map(app => ({ key: app.id, app, match: data.matches?.find(m => m.opportunity.id === app.offer_ref) ?? null })), ...(data.matches ?? []).filter(m => !known.has(m.opportunity.id)).map(match => ({ key: match.opportunity.id, app: null, match }))];
  // «Ver otra» manda la oferta al final: nunca se pierde ni se descarta por ella.
  const item = queue.length ? queue.find(entry => !skipped.includes(entry.key)) ?? queue[0] : null;
  const app = item?.app ?? null, match = item?.match ?? null;
  const offerTitle = displayTitle(app?.offer_title ?? match?.opportunity.original_title, 'Puesto no especificado en el anuncio');
  const offerPay = match ? payText(match.opportunity.compensation) : null;

  async function run(task: () => Promise<void>) { setBusy(true); setError(''); setNote(''); try { await task(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } }
  const skip = () => { if (!item) return; setNote(''); setError(''); setSkipped(old => old.length + 1 >= queue.length ? [item.key] : [...old, item.key]); };
  const prepare = () => run(async () => {
    const { application } = await call<{ application: App }>('applications', { method: 'POST', body: JSON.stringify({ offer_id: match?.opportunity.id, title: match?.opportunity.original_title, company: match?.opportunity.company, url: match?.opportunity.source_url, source: match?.opportunity.source_code ?? null }) });
    setData(old => old && { ...old, apps: [application, ...old.apps.filter(row => row.id !== application.id)], journey: old.journey && { ...old.journey, today: { ...old.journey.today, picked: true } } });
  });
  const move = (status: AppStatus) => call('applications', { method: 'PATCH', body: JSON.stringify({ id: app?.id, status }) });
  // El enlace abre el anuncio en otra pestaña; aquí solo se anota que lo abrió y se copia su mensaje.
  function opened() {
    if (!app) return;
    setAway(true); setBack(false);
    const text = app.cover_message;
    if (text) void navigator.clipboard?.writeText(text).then(() => setNote('Tu mensaje está copiado: pégalo en el formulario de la empresa.')).catch(() => setNote('No se pudo copiar tu mensaje: lo tienes aquí debajo.'));
    if (app.status === 'draft') void move('opened').then(load).catch(() => setError('No se pudo anotar que abriste el anuncio. Puedes seguir igualmente.'));
  }
  const sent = () => run(async () => { await move('applied'); setSentId(app?.id ?? ''); setBack(false); celebrate({ total: j.sent_total + 1, week: j.week.sent + 1, target: j.week.target }); setAnother(false); onSent(); await load(); });
  const drop = () => run(async () => { await move('discarded'); setBack(false); await load(); });

  return <section className="td" aria-label="Tu día" data-testid="today">
    <div className="td-lead"><h2>{headline(j)}</h2>
      <Steps today={j.today} onPractice={onPractice} />
      <WeekDots week={j.week} /></div>
    <div className="td-deck">{j.today.sent && !j.today.practiced && !another
      ? <article className="td-card"><span className="td-fit">Candidatura de hoy, enviada</span><h3>Ahora, cinco minutos para practicar</h3><p>Ensaya una llamada antes de que te contesten. Llegarás con más seguridad.</p>
        <button type="button" className="primary" onClick={onPractice}>Practicar ahora</button><button type="button" className="link-button" onClick={() => setAnother(true)}>Aplicar a otra oferta</button></article>
      : !data.ready ? <article className="td-card"><h3>Termina tu perfil</h3><p>{data.hint ?? 'Con él elegimos ofertas que encajen contigo.'}</p><a className="primary" href={profileHref}>Completar mi perfil <ArrowRight size={16} aria-hidden="true" /></a></article>
      : !item ? <article className="td-card"><h3>{data.matches ? 'Hoy no hay ofertas nuevas para tu perfil' : 'No se pudieron cargar tus ofertas'}</h3><p>{data.matches ? 'En «Oportunidades» tienes todas las demás. También puedes ampliar los puestos que te interesan en tu perfil.' : 'Puedes elegir una en «Oportunidades» o volver a intentarlo.'}</p>
        {data.matches ? <a className="primary" href={profileHref}>Ampliar mi perfil</a> : <button type="button" className="primary" onClick={() => void load()}>Reintentar</button>}</article>
      : <article className="td-card" key={item.key} data-testid="today-offer">
        {app ? <span className="td-fit">{app.status === 'opened' ? (back ? '¿La has enviado?' : 'Anuncio abierto: ¿la enviaste?') : 'Candidatura preparada'}</span> : match && <span className="td-fit">Encaja contigo: {match.score} %</span>}
        <h3>{offerTitle}</h3>
        <p className="td-meta">{[app?.offer_company ?? match?.opportunity.company, match?.opportunity.location !== match?.opportunity.modality && match?.opportunity.location, match?.opportunity.modality].filter(Boolean).join(' · ')}</p>
        {offerPay && <p className="td-meta">{offerPay}</p>}
        {!app && !!match?.reasons.length && <ul className="td-why">{match.reasons.slice(0, 3).map(reason => <li key={reason}><Check size={15} aria-hidden="true" />{reason}</li>)}</ul>}
        {app?.cover_message && <details><summary>Ver tu mensaje</summary><p className="td-message">{app.cover_message}</p><a href="/alumna">Cambiarlo en mi tablero</a></details>}
        {note && <p className="td-note" role="status">{note}</p>}{error && <p className="alert error" role="alert">{error}</p>}
        {!app ? <button type="button" className="primary" disabled={busy} onClick={() => void prepare()}>{busy && <LoaderCircle size={16} className="spin" />}Preparar mi candidatura</button>
          : app.status === 'draft' ? <a className="primary" href={app.offer_url} target="_blank" rel="noopener noreferrer" onClick={opened}><Copy size={16} aria-hidden="true" />Copiar mensaje y abrir el anuncio</a>
          : <><button type="button" className="primary" disabled={busy} onClick={() => void sent()}>{busy && <LoaderCircle size={16} className="spin" />}Ya la he enviado</button><CopyChips fields={data.copy} /><a className="td-again" href={app.offer_url} target="_blank" rel="noopener noreferrer" onClick={opened}>Volver al anuncio <ExternalLink size={14} aria-hidden="true" /></a></>}
        <div className="td-more">{queue.length > 1 && <button type="button" className="link-button" disabled={busy} onClick={skip}>Ver otra</button>}
          {app && <button type="button" className="link-button" disabled={busy} onClick={() => void drop()}>No me interesa o ya está cerrada</button>}</div>
      </article>}</div>
    {celebration && <Celebration {...celebration} applicationId={sentId} onClose={close} />}
  </section>;
}
