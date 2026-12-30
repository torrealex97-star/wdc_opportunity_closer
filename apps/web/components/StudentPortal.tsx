'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, LoaderCircle, LogOut, Mail, Save, Trash2 } from 'lucide-react';
import { ROLE_LABELS } from '../lib/vocabulary';
import { ApplicationForm, openInvalid } from './StudentApplications';
import StudentPipeline from './StudentPipeline';
import StudentToday from './StudentToday';
import ApplyKit from './ApplyKit';
import { OfferCard, type Offer } from './OfferCard';
import PasswordField from './PasswordField';
import VoiceConsentBox from './VoiceConsentBox';
import StudentAlerts from './StudentAlerts';
import StudentReminders from './StudentReminders';
import { clearStudentLocalData } from '../lib/studentLocalData';

// Portal de alumnas: acceso por invitación (email + contraseña de Supabase Auth) y perfil propio. Los vídeos NO se suben
// aquí: cada alumna los guarda en su propio Drive y solo pega el enlace (por si algún formulario futuro lo pide).
type Profile = { full_name: string | null; city: string | null; target_roles: string[]; languages: string[]; availability: string | null; video_url: string | null; consent_at: string | null };
const LANGS: Array<[string, string]> = [['es', 'Español'], ['en', 'Inglés'], ['pt', 'Portugués'], ['fr', 'Francés'], ['de', 'Alemán'], ['it', 'Italiano'], ['ca', 'Catalán']];

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/student/${path}`, { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(typeof (data as { detail?: string }).detail === 'string' ? (data as { detail: string }).detail : 'La operación falló.'), { status: response.status });
  return data as T;
}
const Brand = ({ preview = false }: { preview?: boolean }) => <a className="brand" href={preview ? '/admin' : '/alumna'} aria-label="Women Digital Closer · Acceso"><img className="brand-logo" src="/brand/wdc-logo.png" alt="" width={367} height={158} /></a>;

function Login({ onLogin }: { onLogin: () => void }) {
  const [mode, setMode] = useState<'login' | 'first' | 'forgot'>('login');
  // El enlace caducado de su correo la trae aquí con esta marca: directa a pedir otro.
  useEffect(() => { if (new URLSearchParams(location.search).get('acceso') === 'nuevo') setMode('forgot'); }, []);
  const change = (next: typeof mode) => { setMode(next); setError(''); setNotice(''); };
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      if (mode === 'login') { await api('session', { method: 'POST', body: JSON.stringify({ email, password }) }); onLogin(); }
      else setNotice((await api<{ message: string }>('auth/recover', { method: 'POST', body: JSON.stringify({ email }) })).message);
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  const heading = { login: 'Entra en tu espacio', first: 'Crea tu contraseña', forgot: 'Recupera tu acceso' }[mode];
  if (notice) return <div className="auth-wrap"><div className="auth-card"><Brand /><div role="status"><h1>Mira tu correo</h1><p>{notice}</p><p>Lo hemos pedido para <strong>{email}</strong>. Si no llega en unos minutos, mira en spam.</p></div>
    <button type="button" onClick={() => setNotice('')}>Usar otro email</button><button type="button" className="link-button" onClick={() => change('login')}>Ya tengo contraseña</button></div></div>;
  return <div className="auth-wrap"><div className="auth-card"><Brand />
    <div><h1>{heading}</h1><p>{mode === 'login' ? 'Tus ofertas, tus candidaturas y tus prácticas.' : 'Escribe el email con el que te diste de alta y te enviamos un enlace.'}</p></div>
    <form onSubmit={submit}>
      <label htmlFor="student-email">Email<input id="student-email" type="email" inputMode="email" autoCapitalize="none" value={email} onChange={e => setEmail(e.target.value)} autoFocus autoComplete="username" required /></label>
      {mode === 'login' && <PasswordField id="student-password" label="Contraseña" value={password} onChange={setPassword} />}
      {error && <div className="alert error" role="alert"><span>{error}</span></div>}
      <button className="primary" disabled={busy || !email || (mode === 'login' && !password)}>{busy ? <LoaderCircle size={16} className="spin" /> : mode === 'login' ? null : <Mail size={16} aria-hidden="true" />}{mode === 'login' ? 'Entrar' : 'Enviarme el enlace'}{mode === 'login' && !busy && <ArrowRight size={16} aria-hidden="true" />}</button>
    </form>
    {mode === 'login' ? <><button type="button" className="link-button" onClick={() => change('forgot')}>¿Has olvidado tu contraseña?</button><div className="auth-first"><span>¿Es tu primera vez?</span><button type="button" onClick={() => change('first')}>Crear mi contraseña</button></div></> : <button type="button" className="link-button" onClick={() => change('login')}>Ya tengo contraseña</button>}
    <p className="card-meta" style={{ margin: 0, textAlign: 'center' }}><a href="/">Ver las ofertas sin entrar</a></p>
  </div></div>;
}

type Match = { opportunity: Offer & { also_seen?: string[] }; score: number; reasons: string[]; unknowns: string[] };
// Ofertas aprobadas por el equipo que encajan con su perfil. Solo recomienda: el envío lo hace ella en la web de la oferta.
function Matches({ refreshKey, onPrepared, onLost }: { refreshKey: number; onPrepared: () => void; onLost: () => void }) {
  const [all, setAll] = useState(false);
  const [msg, setMsg] = useState(''); const [busyId, setBusyId] = useState('');
  async function prepare(offer: Offer) { setBusyId(offer.id); setMsg(''); try { const r = await api<{ created: boolean }>('applications', { method: 'POST', body: JSON.stringify({ offer_id: offer.id, title: offer.original_title, company: offer.company, url: offer.source_url, source: offer.source_code ?? null }) }); setMsg(r.created ? 'Candidatura preparada: la tienes arriba, en «Tus candidaturas».' : 'Ya tenías esta candidatura preparada: está arriba.'); onPrepared(); } catch (e) { const err = e as Error & { status?: number }; if (err.status === 401 || err.status === 403) onLost(); setMsg(err.message); } finally { setBusyId(''); } }
  const [data, setData] = useState<{ ready: boolean; hint?: string; matches: Match[] } | null>(null);
  useEffect(() => { api<{ ready: boolean; hint?: string; matches: Match[] }>('matches').then(setData).catch(() => setData({ ready: false, hint: 'No se pudieron cargar tus ofertas ahora mismo.', matches: [] })); }, [refreshKey]);
  if (!data) return <p className="muted"><LoaderCircle size={14} className="spin" /> Buscando ofertas para ti…</p>;
  const shown = all ? data.matches : data.matches.slice(0, 4);
  return <section aria-label="Ofertas para ti" data-testid="matches">
    {!data.ready ? <p className="card-meta">{data.hint}</p> : !data.matches.length ? <p className="card-meta">Hoy no hay ofertas aprobadas que encajen con tu perfil. Vuelve mañana o añade otro puesto en «Tu perfil».</p>
      : <><div className="opportunity-grid">{shown.map(m => { const { caution, ...offer } = m.opportunity; return <OfferCard key={offer.id} offer={offer} compact openLabel={busyId === offer.id ? 'Preparando…' : 'Preparar candidatura'} onOpen={() => { if (!busyId) void prepare(offer); }}>
        <div className="mt-why">
          {!!m.reasons.length && <p><strong>Encaja contigo:</strong> {m.reasons.join(' · ')}</p>}
          {!!m.unknowns.length && <p>No sabemos: {m.unknowns.join(' · ')}</p>}
          {caution && <p><strong>{caution.title}.</strong> {caution.flags.join(' ')}</p>}
          {!!m.opportunity.also_seen?.length && <p>Vista también en: {m.opportunity.also_seen.join(' · ')}</p>}
        </div></OfferCard>; })}</div>
        {shown.length < data.matches.length && <button type="button" className="mt-more" onClick={() => setAll(true)}>Ver las {data.matches.length} ofertas</button>}</>}
    {msg && <div className="auth-note" role="status">{msg}</div>}
  </section>;
}

function ProfileForm({ email, onLogout, onLost, preview = false }: { email: string; onLogout: () => void; onLost: () => void; preview?: boolean }) {
  const [p, setP] = useState<Profile>({ full_name: '', city: '', target_roles: [], languages: ['es'], availability: '', video_url: '', consent_at: null });
  const [consent, setConsent] = useState(false);
  const [saves, setSaves] = useState(0);
  const [apps, setApps] = useState(0); const [kit, setKit] = useState(0); const [loaded, setLoaded] = useState(false); const [fresh, setFresh] = useState(false);
  const [full, setFull] = useState(false); // solo en la vista previa: primer día o con el perfil hecho
  const profileBox = useRef<HTMLDetailsElement>(null);
  // «Completar mi perfil» apunta a #perfil: un pliegue cerrado no se abre solo con el enlace.
  useEffect(() => { const show = () => { if (location.hash === '#perfil' && profileBox.current) { profileBox.current.open = true; profileBox.current.scrollIntoView(); } }; show(); window.addEventListener('hashchange', show); return () => window.removeEventListener('hashchange', show); }, [loaded]);
  const [busy, setBusy] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const fail = useCallback((err: Error & { status?: number }) => { if (err.status === 401 || err.status === 403) onLost(); setError(err.message); }, [onLost]);
  useEffect(() => { api<{ profile: Profile | null }>('profile').then(d => { if (d.profile) { setP({ ...d.profile, full_name: d.profile.full_name ?? '', city: d.profile.city ?? '', availability: d.profile.availability ?? '', video_url: d.profile.video_url ?? '' }); setConsent(Boolean(d.profile.consent_at)); } }).catch(fail).finally(() => { setBusy(false); setLoaded(true); }); }, [fail]);
  const toggle = (key: 'target_roles' | 'languages', v: string) => setP(old => ({ ...old, [key]: old[key].includes(v) ? old[key].filter(x => x !== v) : [...old[key], v] }));
  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try { await api('profile', { method: 'PUT', body: JSON.stringify({ ...p, consent }) }); const first = !p.consent_at && !saves; setNotice('Perfil guardado.'); setFresh(first); setSaves(n => n + 1); if (first) window.scrollTo({ top: 0 }); } catch (err) { fail(err as Error); } finally { setBusy(false); }
  }
  async function erase() {
    if (!window.confirm('¿Borrar tu perfil y el enlace a tu vídeo? No se puede deshacer.')) return;
    setBusy(true); setError(''); setNotice('');
    try { await api('profile', { method: 'DELETE' }); clearStudentLocalData(); setP({ full_name: '', city: '', target_roles: [], languages: ['es'], availability: '', video_url: '', consent_at: null }); setConsent(false); setNotice('Tu perfil, tu formulario y tus candidaturas se han borrado.'); setFresh(false); setSaves(0); setKit(n => n + 1); setApps(n => n + 1); } catch (err) { fail(err as Error); } finally { setBusy(false); }
  }
  // Sin perfil guardado, el perfil es el primer paso. Después, lo primero es aplicar; el perfil y los avisos quedan plegados.
  const ready = preview ? full : Boolean(p.consent_at) || saves > 0, bump = () => setApps(n => n + 1);
  // Primero lo que decide sus ofertas; lo demás es opcional y va plegado. Si un campo plegado no vale, se abre solo.
  const chips = (key: 'target_roles' | 'languages', legend: string, options: Array<[string, string]>) => <fieldset className="chips"><legend>{legend}</legend><div>{options.map(([k, l]) => <label key={k}><input type="checkbox" checked={p[key].includes(k)} onChange={() => toggle(key, k)} /><span>{l}</span></label>)}</div></fieldset>;
  const form = <form onSubmit={save} onInvalidCapture={openInvalid}>
      {chips('target_roles', '¿Qué puesto buscas?', Object.entries(ROLE_LABELS))}
      {chips('languages', '¿Qué idiomas hablas?', LANGS)}
      <div className="sp-pair"><label htmlFor="sp-name">Nombre<input id="sp-name" maxLength={120} value={p.full_name ?? ''} onChange={e => setP({ ...p, full_name: e.target.value })} autoComplete="name" /></label>
      <label htmlFor="sp-city">Ciudad<input id="sp-city" maxLength={80} value={p.city ?? ''} onChange={e => setP({ ...p, city: e.target.value })} autoComplete="address-level2" /></label></div>
      <details className="sp-more"><summary>Añadir disponibilidad, vídeo o voz <small>opcional</small></summary>
      <label htmlFor="sp-av">Disponibilidad<input id="sp-av" maxLength={200} placeholder="Ej.: tardes, jornada completa desde enero" value={p.availability ?? ''} onChange={e => setP({ ...p, availability: e.target.value })} /></label>
      <label htmlFor="sp-video">Enlace a tu vídeo de presentación (en tu propio Drive)<input id="sp-video" type="url" maxLength={1000} placeholder="https://drive.google.com/…" value={p.video_url ?? ''} onChange={e => setP({ ...p, video_url: e.target.value })} /></label>
      <p className="card-meta">No subimos ni guardamos tu vídeo: solo este enlace, por si una oferta pide un vídeo en su formulario. Comprueba que el enlace se puede abrir con «cualquiera con el enlace».</p>
      <VoiceConsentBox /></details>
      <label className="check-label" style={{ flexDirection: 'row', alignItems: 'flex-start' }}><input type="checkbox" checked={consent} disabled={Boolean(p.consent_at)} onChange={e => setConsent(e.target.checked)} /> <span>Acepto que Women Digital Closer guarde estos datos para recomendarme ofertas y ayudarme a preparar candidaturas. Estos datos no se envían a ninguna empresa ni a modelos de inteligencia artificial; solo viajan a un proveedor de IA si, al pedir ayuda para responder un formulario, marco expresamente esa casilla, y en la sala de práctica para simular la conversación. Puedo corregirlos o borrarlos aquí cuando quiera y retirar este permiso. He leído la <a href="/privacidad" target="_blank" rel="noopener noreferrer">política de privacidad</a> y los <a href="/terminos" target="_blank" rel="noopener noreferrer">términos y condiciones</a>. <em>(Texto provisional, pendiente de revisión legal.)</em></span></label>
      {error && <div className="alert error" role="alert"><span>{error}</span></div>}
      {notice && !fresh && <div className="auth-note" role="status">{notice}</div>}
      <button className="primary" disabled={busy || (!p.consent_at && !consent)}>{busy ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} Guardar perfil</button>
    </form>;
  const view = !loaded ? <p className="muted" role="status"><LoaderCircle size={14} className="spin" /> Cargando…</p> : <>
      {ready && <StudentToday refreshKey={saves + apps} profileHref="#perfil" onPractice={() => { window.location.href = '/?tab=practica'; }} onSent={bump} />}
      {ready && <ApplyKit email={email} refreshKey={kit} onSaved={bump} />}
      {ready && <StudentPipeline refreshKey={apps} onLost={onLost} onChanged={() => setSaves(n => n + 1)} />}
      {!ready && <section id="perfil" className="sp-first"><h2>Dinos qué buscas y te enseñamos ofertas.</h2><p>Un minuto. Puedes cambiarlo o borrarlo cuando quieras.</p>{form}</section>}
      {ready && <div className="sp-folds">
        {ready && <details data-testid="more-offers"><summary>Más ofertas para ti</summary><Matches refreshKey={saves} onPrepared={bump} onLost={onLost} /></details>}
        {ready && <details id="perfil" ref={profileBox}><summary>Tu perfil <small>{p.target_roles.length ? p.target_roles.map(role => ROLE_LABELS[role as keyof typeof ROLE_LABELS] ?? role).join(' · ') : 'sin puesto elegido'}</small></summary>{form}
          <button type="button" className="link-button" onClick={() => void erase()} disabled={busy}><Trash2 size={14} aria-hidden="true" /> Borrar mi perfil</button></details>}
        {ready && <ApplicationForm onLost={onLost} onSaved={() => { setKit(n => n + 1); bump(); }} />}
        {ready && <details data-testid="notices"><summary>Avisos por email</summary><StudentAlerts onLost={onLost} /><StudentReminders onLost={onLost} /></details>}
      </div>}</>;
  return <div className="sp"><header className="sp-top"><Brand preview={preview} /><nav aria-label="Tu espacio"><a href="/">Oportunidades</a><a href="/?tab=practica">Práctica</a><a href="/?tab=entrevista">Entrevistas</a><a href="/?tab=progreso">Mi progreso</a>{preview ? <a href="/admin">Volver al panel</a> : <button type="button" onClick={onLogout}><LogOut size={14} aria-hidden="true" /> Salir</button>}</nav></header>
    <main className="sp-main"><h1>Hola{p.full_name ? `, ${p.full_name.split(' ')[0]}` : ''}</h1>
    {preview && <div className="auth-note" role="status" data-testid="preview-alumna"><strong>Vista previa de alumna.</strong> {full ? 'Así queda su espacio después, todavía sin ofertas ni candidaturas.' : 'Así lo ve el primer día.'} Aquí no se guarda nada. <button type="button" className="link-button" onClick={() => setFull(!full)}>{full ? 'Ver el primer día' : 'Ver después del primer día'}</button></div>}
    {fresh && <p className="auth-note" role="status">Perfil guardado. Ya puedes aplicar.</p>}
    {preview ? <fieldset className="sp-view" disabled>{view}</fieldset> : view}
      <p className="card-meta"><a href="/privacidad">Privacidad</a> · <a href="/terminos">Términos</a></p>
    </main></div>;
}

export default function StudentPortal() {
  const [state, setState] = useState<{ loading: boolean; email: string | null; preview: boolean }>({ loading: true, email: null, preview: false });
  const refresh = useCallback(() => { api<{ authenticated: boolean; email?: string; preview?: boolean }>('session').then(d => setState({ loading: false, email: d.authenticated ? d.email ?? null : null, preview: Boolean(d.preview) })).catch(() => setState({ loading: false, email: null, preview: false })); }, []);
  useEffect(refresh, [refresh]);
  if (state.loading) return <div className="auth-wrap"><p className="muted"><LoaderCircle className="spin" size={18} /> Cargando…</p></div>;
  if (!state.email) return <Login onLogin={refresh} />;
  return <ProfileForm email={state.email} preview={state.preview} onLogout={() => { clearStudentLocalData(); void api('session', { method: 'DELETE' }).finally(() => setState({ loading: false, email: null, preview: false })); }} onLost={() => setState({ loading: false, email: null, preview: false })} />;
}
