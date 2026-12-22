'use client';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, KeyRound, LoaderCircle, LogOut, Save, ShieldCheck, Trash2 } from 'lucide-react';
import { ROLE_LABELS } from '../lib/vocabulary';
import { ApplicationForm } from './StudentApplications';
import StudentPipeline from './StudentPipeline';
import VoiceConsentBox from './VoiceConsentBox';
import StudentAlerts from './StudentAlerts';
import StudentReminders from './StudentReminders';
import { clearStudentLocalData } from '../lib/studentLocalData';

// Portal de alumnas: acceso por invitación (email + contraseña de Supabase Auth) y perfil propio. Los vídeos NO se suben
// aquí: cada alumna los guarda en su propio Drive y solo pega el enlace (por si algún formulario futuro lo pide).
type Profile = { full_name: string | null; city: string | null; target_roles: string[]; languages: string[]; availability: string | null; video_url: string | null; consent_at: string | null };
const LANGS: Array<[string, string]> = [['es', 'Español'], ['en', 'Inglés'], ['pt', 'Portugués'], ['fr', 'Francés'], ['de', 'Alemán'], ['it', 'Italiano'], ['ca', 'Catalán']];
// Alta rápida (2026-12-22): tres pasos cortos en vez del formulario largo. Ciudad y disponibilidad son opcionales.
const ONBOARD_STEPS = ['Sobre ti', 'Qué buscas', 'Idiomas y permiso'];
const AVAILABILITY_SUGGESTIONS = ['Jornada completa', 'Media jornada', 'Por las tardes', 'Por las mañanas', 'Flexible'];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/student/${path}`, { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(typeof (data as { detail?: string }).detail === 'string' ? (data as { detail: string }).detail : 'La operación falló.'), { status: response.status });
  return data as T;
}
const Brand = ({ preview = false }: { preview?: boolean }) => <a className="brand" href={preview ? '/admin' : '/alumna'} aria-label="Women Digital Closer · Acceso"><img className="brand-logo" src="/brand/wdc-logo.png" alt="" width={367} height={158} /></a>;

function Login({ onLogin }: { onLogin: () => void }) {
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      if (mode === 'login') { await api('session', { method: 'POST', body: JSON.stringify({ email, password }) }); onLogin(); }
      else setNotice((await api<{ message: string }>('auth/recover', { method: 'POST', body: JSON.stringify({ email }) })).message);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <div className="auth-wrap"><div className="auth-card"><Brand />
    <div><span className="eyebrow">{mode === 'login' ? 'ACCESO DE ALUMNAS' : 'RECUPERAR ACCESO'}</span>
      <h1>{mode === 'login' ? 'Tu espacio' : 'Crea una contraseña nueva'}</h1>
      <p>{mode === 'login' ? 'Entra con tu email y contraseña. Si es tu primera vez, pulsa «¿Has olvidado tu contraseña?» para crear tu contraseña.' : 'Escribe el email con el que te dieron acceso y te enviamos un enlace para crear o cambiar tu contraseña.'}</p></div>
    <form onSubmit={submit}>
      <label htmlFor="student-email">Email<input id="student-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus autoComplete="username" required /></label>
      {mode === 'login' && <label htmlFor="student-password">Contraseña<input id="student-password" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required /></label>}
      {error && <div className="alert error" role="alert"><span>{error}</span></div>}
      {notice && <div className="auth-note" role="status">{notice}</div>}
      <button className="primary" disabled={busy || !email || (mode === 'login' && !password)}>{busy ? <LoaderCircle size={16} className="spin" /> : mode === 'login' ? <ShieldCheck size={16} /> : <KeyRound size={16} />}{mode === 'login' ? 'Entrar' : 'Enviar enlace'}</button>
    </form>
    <button type="button" className="link-button" onClick={() => { setMode(mode === 'login' ? 'forgot' : 'login'); setError(''); setNotice(''); }}>{mode === 'login' ? '¿Has olvidado tu contraseña?' : 'Volver a entrar'}</button>
    <p className="card-meta" style={{ margin: 0, textAlign: 'center' }}><a href="/">← Ver las oportunidades sin entrar</a></p>
  </div></div>;
}

type Match = { opportunity: { id: string; original_title: string; company: string; location: string; modality: string; compensation: string; source_url: string; also_seen?: string[] }; score: number; reasons: string[]; unknowns: string[] };
// Ofertas aprobadas por el equipo que encajan con su perfil. Solo recomienda: el envío lo hace ella en la web de la oferta.
function Matches({ refreshKey, onPrepared, onLost }: { refreshKey: number; onPrepared: () => void; onLost: () => void }) {
  const [msg, setMsg] = useState(''); const [busyId, setBusyId] = useState('');
  async function prepare(id: string) { setBusyId(id); setMsg(''); try { const r = await api<{ created: boolean }>('applications', { method: 'POST', body: JSON.stringify({ offer_id: id }) }); setMsg(r.created ? 'Candidatura preparada: la tienes abajo, en «Mis candidaturas».' : 'Ya tenías esta candidatura preparada: está abajo.'); onPrepared(); } catch (e) { const err = e as Error & { status?: number }; if (err.status === 401 || err.status === 403) onLost(); setMsg(err.message); } finally { setBusyId(''); } }
  const [data, setData] = useState<{ ready: boolean; hint?: string; matches: Match[] } | null>(null);
  useEffect(() => { api<{ ready: boolean; hint?: string; matches: Match[] }>('matches').then(setData).catch(() => setData({ ready: false, hint: 'No se pudieron cargar tus ofertas ahora mismo.', matches: [] })); }, [refreshKey]);
  if (!data) return <p className="muted"><LoaderCircle size={14} className="spin" /> Buscando ofertas para ti…</p>;
  return <section aria-label="Ofertas para ti" data-testid="matches"><span className="eyebrow">OFERTAS PARA TI</span>
    {!data.ready ? <p className="card-meta">{data.hint}</p> : !data.matches.length ? <p className="card-meta">Hoy no hay ofertas aprobadas que encajen con tu perfil. Vuelve mañana o amplía tus perfiles de interés.</p>
      : <ol style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 12 }}>{data.matches.map(m => <li key={m.opportunity.id} className="search-panel">
        <strong>{m.opportunity.original_title}</strong> · {m.opportunity.company} <span className="status ok" style={{ marginLeft: 6 }}>{m.score}% encaje</span>
        <div className="card-meta">{m.opportunity.location} · {m.opportunity.modality} · {m.opportunity.compensation}</div>
        {!!m.reasons.length && <div className="card-meta">Por qué: {m.reasons.join(' · ')}</div>}
        {!!m.unknowns.length && <div className="card-meta muted">No sabemos: {m.unknowns.join(' · ')}</div>}
        {!!m.opportunity.also_seen?.length && <div className="card-meta">Vista también en: <strong>{m.opportunity.also_seen.join(' · ')}</strong> (mismo anuncio en otra fuente).</div>}
        <a href={m.opportunity.source_url} target="_blank" rel="noopener noreferrer">Ver el anuncio original</a> <button onClick={() => void prepare(m.opportunity.id)} disabled={busyId !== ''}>{busyId === m.opportunity.id ? <LoaderCircle size={14} className="spin" /> : null} Preparar candidatura</button></li>)}</ol>}
    {msg && <div className="auth-note" role="status">{msg}</div>}
  </section>;
}

function Consent({ checked, locked, onChange }: { checked: boolean; locked: boolean; onChange: (value: boolean) => void }) {
  return <label className="check-label profile-consent"><input type="checkbox" checked={checked} disabled={locked} onChange={e => onChange(e.target.checked)} /> <span>Acepto que Women Digital Closer guarde estos datos para recomendarme ofertas y ayudarme a preparar candidaturas. Estos datos no se envían a ninguna empresa ni a modelos de inteligencia artificial; solo viajan a un proveedor de IA si, al pedir ayuda para responder un formulario, marco expresamente esa casilla, y en la sala de práctica para simular la conversación. Puedo corregirlos o borrarlos aquí cuando quiera y retirar este permiso. He leído la <a href="/privacidad" target="_blank" rel="noopener noreferrer">política de privacidad</a> y los <a href="/terminos" target="_blank" rel="noopener noreferrer">términos y condiciones</a>. <em>(Texto provisional, pendiente de revisión legal.)</em></span></label>;
}

function ProfileForm({ email, onLogout, onLost, preview = false }: { email: string; onLogout: () => void; onLost: () => void; preview?: boolean }) {
  const [p, setP] = useState<Profile>({ full_name: '', city: '', target_roles: [], languages: ['es'], availability: '', video_url: '', consent_at: null });
  const [consent, setConsent] = useState(false);
  const [saves, setSaves] = useState(0);
  const [apps, setApps] = useState(0);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const fail = useCallback((err: Error & { status?: number }) => { if (err.status === 401 || err.status === 403) onLost(); setError(err.message); }, [onLost]);
  useEffect(() => { api<{ profile: Profile | null }>('profile').then(d => { if (d.profile) { setP({ ...d.profile, full_name: d.profile.full_name ?? '', city: d.profile.city ?? '', availability: d.profile.availability ?? '', video_url: d.profile.video_url ?? '' }); setConsent(Boolean(d.profile.consent_at)); } }).catch(fail).finally(() => setBusy(false)); }, [fail]);
  const toggle = (key: 'target_roles' | 'languages', v: string) => setP(old => ({ ...old, [key]: old[key].includes(v) ? old[key].filter(x => x !== v) : [...old[key], v] }));
  const onboarded = Boolean(p.consent_at);
  const stepReady = step === 0 ? (p.full_name ?? '').trim().length >= 2 : step === 1 ? p.target_roles.length > 0 : Boolean(p.consent_at || consent);
  async function save() {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await api<{ ok: boolean; profile?: Profile }>('profile', { method: 'PUT', body: JSON.stringify({ ...p, consent }) });
      const saved = r.profile;
      setP(old => saved ? { ...old, ...saved, full_name: saved.full_name ?? '', city: saved.city ?? '', availability: saved.availability ?? '', video_url: saved.video_url ?? '' } : { ...old, consent_at: new Date().toISOString() });
      setConsent(true); setNotice('Perfil guardado.'); setSaves(n => n + 1);
    } catch (err) { fail(err as Error); } finally { setBusy(false); }
  }
  function goTo(next: number) {
    setStep(next);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }
  function submitStep(e: React.FormEvent) {
    e.preventDefault();
    if (step < 2) { if (!stepReady) return; setError(''); goTo(step + 1); }
    else if (stepReady) void save();
  }
  async function erase() {
    if (!window.confirm('¿Borrar tu perfil y el enlace a tu vídeo? No se puede deshacer.')) return;
    setBusy(true); setError(''); setNotice('');
    try { await api('profile', { method: 'DELETE' }); clearStudentLocalData(); setP({ full_name: '', city: '', target_roles: [], languages: ['es'], availability: '', video_url: '', consent_at: null }); setConsent(false); setStep(0); setNotice('Tu perfil, tu formulario y tus candidaturas se han borrado.'); setSaves(n => n + 1); setApps(n => n + 1); } catch (err) { fail(err as Error); } finally { setBusy(false); }
  }
  const roleChecks = (className: string) => <div className={className}>{Object.entries(ROLE_LABELS).map(([k, l]) => <label key={k} className="check-label"><input type="checkbox" checked={p.target_roles.includes(k)} onChange={() => toggle('target_roles', k)} /> {l}</label>)}</div>;
  const langChecks = (className: string) => <div className={className}>{LANGS.map(([k, l]) => <label key={k} className="check-label"><input type="checkbox" checked={p.languages.includes(k)} onChange={() => toggle('languages', k)} /> {l}</label>)}</div>;
  const previewNote = preview && <div className="auth-note" role="status" data-testid="preview-alumna"><strong>Vista previa de alumna.</strong> Así ve una alumna su perfil, sus avisos y su tablero. En la vista previa no se guardan cambios. <a href="/admin">Volver al panel</a></div>;
  return <div className="auth-wrap auth-wrap-top"><div className="auth-card profile-card"><Brand preview={preview} />
    {previewNote}
    {!onboarded ? (
      <fieldset disabled={preview} className="plain-fieldset">
        <div className="profile-head">
          <span className="eyebrow">TU PERFIL</span>
          <ol className="onboard-steps" aria-label="Pasos para crear tu perfil">
            {ONBOARD_STEPS.map((label, i) => <li key={label} className={i === step ? 'current' : i < step ? 'done' : ''} aria-current={i === step ? 'step' : undefined}>
              <span className="onboard-num" aria-hidden="true">{i < step ? <Check size={12} /> : i + 1}</span><span>{label}</span>
            </li>)}
          </ol>
          <h1>{step === 0 ? 'Empecemos por tu nombre' : step === 1 ? '¿Qué puesto buscas?' : 'Idiomas y permiso'}</h1>
          <p>{step === 0 ? 'Así personalizamos tus ofertas. Puedes cambiarlo cuando quieras.' : step === 1 ? 'Marca los perfiles que te interesan. Elige uno o varios.' : 'Marca los idiomas en los que puedes trabajar y acepta el permiso para guardar tu perfil.'}</p>
        </div>
        <form onSubmit={submitStep} className="onboard-form" noValidate>
          {step === 0 && <>
            <label htmlFor="sp-name">Nombre<input id="sp-name" maxLength={120} value={p.full_name ?? ''} onChange={e => setP({ ...p, full_name: e.target.value })} autoComplete="name" autoFocus placeholder="Tu nombre" /></label>
            <label htmlFor="sp-city">Ciudad (opcional)<input id="sp-city" maxLength={80} value={p.city ?? ''} onChange={e => setP({ ...p, city: e.target.value })} autoComplete="address-level2" placeholder="Ej.: Madrid" /></label>
          </>}
          {step === 1 && <>
            <fieldset className="profile-field"><legend>Perfiles que te interesan</legend>{roleChecks('profile-pills')}</fieldset>
            <div className="profile-field">
              <label htmlFor="sp-av">Disponibilidad (opcional)<input id="sp-av" maxLength={200} placeholder="Ej.: tardes, jornada completa desde enero" value={p.availability ?? ''} onChange={e => setP({ ...p, availability: e.target.value })} /></label>
              <div className="profile-chips" aria-label="Sugerencias de disponibilidad">{AVAILABILITY_SUGGESTIONS.map(a => <button type="button" key={a} className={p.availability === a ? 'chip selected' : 'chip'} aria-pressed={p.availability === a} onClick={() => setP({ ...p, availability: p.availability === a ? '' : a })}>{a}</button>)}</div>
            </div>
          </>}
          {step === 2 && <>
            <fieldset className="profile-field"><legend>Idiomas</legend>{langChecks('profile-pills')}</fieldset>
            <Consent checked={consent} locked={Boolean(p.consent_at)} onChange={setConsent} />
          </>}
          {error && <div className="alert error" role="alert"><span>{error}</span></div>}
          {notice && <div className="auth-note" role="status">{notice}</div>}
          <div className="onboard-actions">
            {step > 0 && <button type="button" onClick={() => { setError(''); goTo(step - 1); }}><ArrowLeft size={16} /> Atrás</button>}
            <button className="primary" type="submit" disabled={busy || !stepReady}>{busy ? <LoaderCircle size={16} className="spin" /> : step < 2 ? <>Siguiente <ArrowRight size={16} /></> : 'Guardar y ver ofertas'}</button>
          </div>
          <p className="card-meta onboard-count">Paso {step + 1} de 3. Puedes cerrar sesión y volver cuando quieras.</p>
        </form>
        <button type="button" className="link-button" onClick={onLogout}><LogOut size={14} /> Cerrar sesión</button>
      </fieldset>
    ) : (
      <fieldset disabled={preview} className="plain-fieldset">
        <div className="profile-head">
          <span className="eyebrow">TU PERFIL</span>
          <h1>Hola, {p.full_name?.trim() || 'bienvenida'}</h1>
          <p className="profile-email">{email}</p>
          <p>Esta información nos ayuda a elegir ofertas para ti. Puedes cambiarla o borrarla cuando quieras.</p>
        </div>
        <form onSubmit={e => { e.preventDefault(); void save(); }} className="profile-form">
          <div className="profile-grid">
            <label htmlFor="sp-name">Nombre<input id="sp-name" maxLength={120} value={p.full_name ?? ''} onChange={e => setP({ ...p, full_name: e.target.value })} autoComplete="name" /></label>
            <label htmlFor="sp-city">Ciudad<input id="sp-city" maxLength={80} placeholder="Ej.: Madrid" value={p.city ?? ''} onChange={e => setP({ ...p, city: e.target.value })} /></label>
            <fieldset className="profile-field full"><legend>Perfiles que te interesan</legend>{roleChecks('profile-pills')}</fieldset>
            <fieldset className="profile-field full"><legend>Idiomas</legend>{langChecks('profile-pills')}</fieldset>
            <label htmlFor="sp-av" className="full">Disponibilidad<input id="sp-av" maxLength={200} placeholder="Ej.: tardes, jornada completa desde enero" value={p.availability ?? ''} onChange={e => setP({ ...p, availability: e.target.value })} /></label>
            <label htmlFor="sp-video" className="full">Enlace a tu vídeo de presentación (opcional, en tu propio Drive)<input id="sp-video" type="url" maxLength={1000} placeholder="https://drive.google.com/…" value={p.video_url ?? ''} onChange={e => setP({ ...p, video_url: e.target.value })} /></label>
          </div>
          <p className="card-meta">No subimos ni guardamos tu vídeo: solo este enlace, por si una oferta pide un vídeo en su formulario. Comprueba que el enlace se puede abrir con «cualquiera con el enlace».</p>
          <Consent checked={consent} locked={Boolean(p.consent_at)} onChange={setConsent} />
          <VoiceConsentBox />
          {error && <div className="alert error" role="alert"><span>{error}</span></div>}
          {notice && <div className="auth-note" role="status">{notice}</div>}
          <button className="primary" disabled={busy || (!p.consent_at && !consent)}>{busy ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} Guardar perfil</button>
        </form>
        <StudentAlerts onLost={onLost} />
        <StudentReminders onLost={onLost} />
        <ApplicationForm onLost={onLost} onSaved={() => setApps(n => n + 1)} />
        <Matches refreshKey={saves} onPrepared={() => setApps(n => n + 1)} onLost={onLost} />
        <StudentPipeline refreshKey={apps} onLost={onLost} />
        <div className="profile-footer">
          <span><a href="/">Ver oportunidades</a> · <a href="/privacidad">Privacidad</a> · <a href="/terminos">Términos</a></span>
          <span><button type="button" className="link-button" onClick={() => void erase()} disabled={busy}><Trash2 size={14} /> Borrar mi perfil</button> <button type="button" onClick={onLogout}><LogOut size={14} /> Salir</button></span>
        </div>
      </fieldset>
    )}
  </div></div>;
}

export default function StudentPortal() {
  const [state, setState] = useState<{ loading: boolean; email: string | null; preview: boolean }>({ loading: true, email: null, preview: false });
  const refresh = useCallback(() => { api<{ authenticated: boolean; email?: string; preview?: boolean }>('session').then(d => setState({ loading: false, email: d.authenticated ? d.email ?? null : null, preview: Boolean(d.preview) })).catch(() => setState({ loading: false, email: null, preview: false })); }, []);
  useEffect(refresh, [refresh]);
  if (state.loading) return <div className="auth-wrap"><p className="muted"><LoaderCircle className="spin" size={18} /> Cargando…</p></div>;
  if (!state.email) return <Login onLogin={refresh} />;
  return <ProfileForm email={state.email} preview={state.preview} onLogout={() => { clearStudentLocalData(); void api('session', { method: 'DELETE' }).finally(() => setState({ loading: false, email: null, preview: false })); }} onLost={() => setState({ loading: false, email: null, preview: false })} />;
}
