'use client';
import { dateYear, int } from '../lib/fmt';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, BriefcaseBusiness, Building2, CloudCog, Globe2, ChevronRight, FileCheck2, LayoutDashboard, ListChecks, KeyRound, LoaderCircle, LogOut, Mail, Mic, Plug, RefreshCcw, Search, ShieldCheck, SlidersHorizontal, Trash2, UserPlus, Users, GraduationCap, Target } from 'lucide-react';
import CloudAdminPanel from './CloudAdminPanel';
import EngineAlertBanner from './EngineAlertBanner';
import ApifyTab from './ApifyTab';
import ApisTab from './ApisTab';
import VoicePanel from './VoicePanel';
import CatalogTab from './CatalogTab';
import ExternalTab from './ExternalTab';
import InboxTab from './InboxTab';
import QuickReview from './QuickReview';
import StudentsTab from './StudentsTab';
import EmailsTab from './EmailsTab';
import SourceScorecard from './SourceScorecard';
import SummaryTab from './SummaryTab';
import SourceFaults from './SourceFaults';
import SourcesCenter from './SourcesCenter';
import ReprocessSources from './ReprocessSources';
import SourcesDigest from './SourcesDigest';
import CommandCenter from './CommandCenter';
import MissionPanel from './MissionPanel';
import QualificationPanel from './QualificationPanel';
import SourcesEngine from './SourcesEngine';
import CompanyPages from './CompanyPages';
import PracticeSettings from './PracticeSettings';

// Panel hospedado: mismo marco que el panel local (barra lateral, cabecera, título en serif), con acceso por
// email + contraseña de Supabase Auth (solo usuarios invitados) y las secciones de gestión de la app.
export type Me = { email: string; role: 'owner' | 'admin' };
type Tab = 'summary' | 'inbox' | 'engine' | 'quick' | 'external' | 'apify' | 'review' | 'catalog' | 'sources' | 'companies' | 'scorecard' | 'apis' | 'voice' | 'students' | 'emails' | 'practice' | 'users';

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/admin/${path}`, { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof (data as { detail?: string }).detail === 'string' ? (data as { detail: string }).detail : 'La operación falló.');
  return data as T;
}

const Brand = () => <a className="brand" href="/admin" aria-label="Women Digital Closer · Panel"><img className="brand-logo" src="/brand/wdc-logo.png" alt="" width={367} height={158} /></a>;

function Login({ onLogin }: { onLogin: (me: Me) => void }) {
  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(''); setNotice('');
    try {
      if (mode === 'login') onLogin(await api<Me>('session', { method: 'POST', body: JSON.stringify({ email, password }) }));
      else setNotice((await api<{ message: string }>('auth/recover', { method: 'POST', body: JSON.stringify({ email }) })).message);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="auth-wrap"><div className="auth-card">
    <Brand />
    <div><span className="eyebrow">{mode === 'login' ? 'ACCESO DEL EQUIPO' : 'RECUPERAR ACCESO'}</span>
      <h1>{mode === 'login' ? 'Panel de administración' : 'Crea una contraseña nueva'}</h1>
      <p>{mode === 'login' ? 'Solo pueden entrar las personas invitadas por el propietario.' : 'Escribe tu email y te enviamos un enlace para elegir una contraseña nueva.'}</p></div>
    <form onSubmit={submit}>
      <label htmlFor="admin-email">Email<input id="admin-email" type="email" value={email} onChange={e => setEmail(e.target.value)} autoFocus autoComplete="username" required /></label>
      {mode === 'login' && <label htmlFor="admin-password">Contraseña<input id="admin-password" type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required /></label>}
      {error && <div className="alert error" role="alert"><span>{error}</span></div>}
      {notice && <div className="auth-note" role="status">{notice}</div>}
      <button className="primary" disabled={busy || !email || (mode === 'login' && !password)}>
        {busy ? <LoaderCircle size={16} className="spin" /> : mode === 'login' ? <ShieldCheck size={16} /> : <KeyRound size={16} />}{mode === 'login' ? 'Entrar' : 'Enviar enlace'}</button>
    </form>
    <button type="button" className="link-button" onClick={() => { setMode(mode === 'login' ? 'forgot' : 'login'); setError(''); setNotice(''); }}>
      {mode === 'login' ? '¿Has olvidado tu contraseña?' : 'Volver a entrar'}</button>
  </div></div>;
}

type Overview = {
  engine: { catalog_active: number; raw_items: number; raw_items_by_route: { collection: number | null; verification: number | null } | null; last_run: { day: string; status: string; completed_at: string | null } | null } | null;
  sources: Array<{ code: string; name: string; run_status: string | null; fetched: number | null; catalog: number; eligible: number; selected: number; warning: string | null }>;
  audit: { day: string; slugs: Array<{ source: string; slug: string; status: string; http_status: number | null; canonical_url: string | null }> } | null;
  connections: Array<{ id: string; name: string; status: 'ok' | 'error' | 'not_configured'; detail: string; ms?: number }>;
  paid: Array<{ id: string; name: string; status: 'ok' | 'error' | 'not_configured'; detail: string; ms?: number }>;
  // `counts` y `pool` los publica el mismo endpoint: se leen aquí una vez y se pasan a quien los necesita,
  // en lugar de pedir `/api/admin/overview` otra vez dentro de la misma pantalla.
  external?: { pending: number; counts?: Record<string, number> | null; sources: ExtSource[]; paused?: string[] };
  pool?: { eligible: number | null; by_role: Record<string, number> };
};
const CONN: Record<string, string> = { ok: 'Conectado', error: 'Con fallo', not_configured: 'Sin configurar' };
// `deferred`: el motor aplazó la fuente porque se acabó el presupuesto de peticiones de esa
// ejecución (no es un fallo ni una fuente apagada); entra en la siguiente pasada.
const RUN: Record<string, string> = { completed: 'Completada', failed: 'Fallida', running: 'En curso', queued: 'En cola', skipped: 'Omitida', deferred: 'Aplazada' };
const statusClass = (s: string | null) => s === 'ok' || s === 'completed' ? 'status ok' : s === 'error' || s === 'failed' ? 'status bad' : 'status';

type ExtSource = { source: string; live: number; approved: number; last_seen: string | null };
type CloudSource = Overview['sources'][number];

function SourcesTab({ onSessionLost, onOpenApis, owner, go }: { onSessionLost: () => void; onOpenApis: () => void; owner: boolean; go: (tab: Tab) => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const load = useCallback(() => {
    setBusy(true);
    api<Overview>('overview').then(d => { setData(d); setError(''); })
      .catch(err => { if ((err as Error).message.includes('Sesión')) onSessionLost(); setError((err as Error).message); })
      .finally(() => setBusy(false));
  }, [onSessionLost]);
  const asked = useRef(false);
  const need = () => { if (!asked.current) { asked.current = true; load(); } };
  // Lo demás se lee solo al abrirlo: antes se pedían nueve bloques de golpe para mirar una avería.
  const wait = busy && !data ? <p className="muted"><LoaderCircle size={14} className="spin" /> Comprobando…</p> : null;
  return <>
    <SourceFaults owner={owner} onSessionLost={onSessionLost} go={go} />
    <div className="sf-extra" data-testid="sources-more">
      {error && <div className="alert error" role="alert"><span>{error}</span><button type="button" onClick={load}>Reintentar</button></div>}
      <Fold title="Conectar y probar fuentes" sub="Vías, claves y guía de cada fuente" onOpen={need}>{wait ?? (data && <>
        {data.engine && <div className="stat-strip" style={{ margin: 0 }}><span><strong>{int(data.engine.catalog_active)}</strong>ofertas activas</span><span><strong>{int(data.engine.raw_items_by_route?.collection)}</strong>anuncios recogidos</span><span><strong>{int(data.engine.raw_items_by_route?.verification)}</strong>evidencias de verificación</span>
          {data.engine.last_run && <span>Última recogida <strong>{data.engine.last_run.day}</strong>{RUN[data.engine.last_run.status] ?? data.engine.last_run.status}</span>}</div>}
        <SourcesCenter sources={data.sources} external={data.external?.sources} paused={data.external?.paused} engineDown={data.engine === null}
          connections={data.connections} paid={data.paid} engine={data.engine} owner={owner} onOpenApis={onOpenApis} /></>)}</Fold>
      <Fold title="Embudo, motivos y gasto" sub="Qué se recoge, qué se descarta y cuánto cuesta" onOpen={need}>
        <MissionPanel onSessionLost={onSessionLost} go={tab => go(tab)} />
        <CommandCenter onResolve={() => go('inbox')} onSessionLost={onSessionLost} />
        <QualificationPanel onSessionLost={onSessionLost} />
        {wait ?? (data && <SourcesDigest overview={data} onSessionLost={onSessionLost} />)}</Fold>
      <Fold title="Mantenimiento" sub="Recalcular ofertas guardadas y revisar enlaces" onOpen={need}>
        <ReprocessSources owner={owner} onSessionLost={onSessionLost} />
        {wait ?? (data && <><h3>Enlaces de JobToday{data.audit ? ` · ${data.audit.day}` : ''}</h3>
          {!data.audit ? <p className="muted">Hoy no se han revisado.</p> : <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Fuente</th><th>Enlace</th><th>Estado</th><th className="num">Respuesta</th></tr></thead>
            <tbody>{data.audit.slugs.map(a => <tr key={a.source}><td className="primary-cell"><strong>{a.source}</strong></td><td>{a.slug}{a.canonical_url && <span className="sub">→ {a.canonical_url}</span>}</td>
              <td><span className={a.status === 'ok' ? 'status ok' : 'status bad'}>{a.status === 'ok' ? 'Bien' : 'Con fallo'}</span></td><td className="num">{a.http_status ?? '—'}</td></tr>)}</tbody></table></div>}</>)}</Fold>
    </div>
  </>;
}

/** Bloque plegado que no carga nada hasta que se abre por primera vez. */
function Fold({ title, sub, onOpen, children }: { title: string; sub: string; onOpen: () => void; children: React.ReactNode }) {
  const [seen, setSeen] = useState(false);
  return <details onToggle={e => { if (e.currentTarget.open && !seen) { setSeen(true); onOpen(); } }}><summary>{title}<small>{sub}</small></summary>{seen && <div>{children}</div>}</details>;
}

type Row = { email: string; role: 'owner' | 'admin'; invited_by: string | null; created_at: string };
function UsersTab({ me, onSessionLost }: { me: Me; onSessionLost: () => void }) {
  const [users, setUsers] = useState<Row[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'admin' | 'owner'>('admin');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | 'owner' | 'admin'>('all');
  const [loadFailed, setLoadFailed] = useState(false);
  const owner = me.role === 'owner';
  const load = useCallback(() => {
    setBusy(true); setLoadFailed(false); setError('');
    api<{ users: Row[] }>('users').then(d => { setUsers(d.users); setError(''); })
      .catch(err => { setLoadFailed(true); if ((err as Error).message.includes('Sesión')) onSessionLost(); setError((err as Error).message); })
      .finally(() => setBusy(false));
  }, [onSessionLost]);
  useEffect(load, [load]);
  async function invite(e: React.FormEvent) {
    e.preventDefault(); setError(''); setNotice('');
    try {
      const r = await api<{ email_sent: boolean }>('users', { method: 'POST', body: JSON.stringify({ email, role }) });
      setNotice(r.email_sent ? `Invitación enviada a ${email}.` : `${email} añadido, pero el correo no salió: pídele que use «¿Has olvidado tu contraseña?».`);
      setEmail(''); load();
    } catch (err) { setError((err as Error).message); }
  }
  async function remove(target: string) {
    if (!window.confirm(`¿Quitar el acceso a ${target}?`)) return;
    setError(''); setNotice('');
    try { await api(`users?email=${encodeURIComponent(target)}`, { method: 'DELETE' }); setNotice(`Acceso retirado a ${target}.`); load(); }
    catch (err) { setError((err as Error).message); }
  }
  const owners = users.filter(u => u.role === 'owner').length;
  const admins = users.filter(u => u.role === 'admin').length;
  const dataReady = !busy && !loadFailed;
  const queryNorm = query.trim().toLowerCase();
  const filteredUsers = users.filter(u => (roleFilter === 'all' || u.role === roleFilter) && (!queryNorm || `${u.email} ${u.invited_by ?? ''}`.toLowerCase().includes(queryNorm)));
  return <section aria-label="Usuarios del panel" className="users-panel">
    {error && <div className="alert error" role="alert"><span>{error}</span>{loadFailed && <button type="button" onClick={load} disabled={busy}><RefreshCcw size={14} /> Reintentar</button>}</div>}
    {notice && <div className="auth-note" role="status" style={{ marginBottom: 20 }}>{notice}</div>}
    <div className="stat-strip" aria-label="Resumen de accesos">
      <span><strong>{dataReady ? users.length : '—'}</strong>personas con acceso</span>
      <span><strong>{dataReady ? owners : '—'}</strong>propietarios</span>
      <span><strong>{dataReady ? admins : '—'}</strong>administradores</span>
    </div>
    <div className="users-top">
      {owner ? <form className="search-panel users-invite" onSubmit={invite}>
        <label htmlFor="invite-email">Invitar a una persona<input id="invite-email" type="email" required placeholder="nombre@empresa.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label htmlFor="invite-role">Rol<select id="invite-role" value={role} onChange={e => setRole(e.target.value as 'admin' | 'owner')}><option value="admin">Administrador</option><option value="owner">Propietario</option></select></label>
        <button className="primary" disabled={!email}><UserPlus size={16} /> Enviar invitación</button></form>
        : <p className="card-meta users-readonly">Solo el propietario puede invitar o quitar personas.</p>}
      <section className="users-role-chart" aria-label="Personas por rol">
        <div><span className="eyebrow">REPARTO DE ACCESOS</span><h2>Personas por rol</h2></div>
        {busy ? <p className="card-meta">Cargando…</p> : loadFailed ? <p className="card-meta">— No se pudo leer la lista de personas.</p> : !users.length ? <p className="card-meta">— Sin accesos todavía.</p> : <ul className="users-role-bars">
          <li className="users-role-row"><span>Propietario</span><span className="users-role-track" aria-hidden="true"><span style={{ width: `${Math.round(owners / users.length * 100)}%` }} /></span><b>{owners}</b></li>
          <li className="users-role-row"><span>Administrador</span><span className="users-role-track" aria-hidden="true"><span style={{ width: `${Math.round(admins / users.length * 100)}%` }} /></span><b>{admins}</b></li>
        </ul>}
      </section>
    </div>
    <div className="dash-filter-bar" data-testid="users-filter">
      <span className="filter-chips" role="group" aria-label="Filtrar personas por rol">
        {([['all', 'Todos'], ['owner', 'Propietario'], ['admin', 'Administrador']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={roleFilter === id} onClick={() => setRoleFilter(id)}>{label}</button>)}
      </span>
      <label htmlFor="users-search">Buscar persona<input id="users-search" type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="email o quién invitó" /></label>
      <span className="filter-count">{dataReady ? `${filteredUsers.length} de ${users.length}` : '—'}</span>
    </div>
    {busy ? <p className="muted"><LoaderCircle size={14} className="spin" /> Cargando…</p>
      : loadFailed ? null
      : !filteredUsers.length ? <p className="empty" role="status">{users.length ? 'Ninguna persona coincide con el filtro.' : '— Todavía no hay personas con acceso.'}</p>
      : <div className="table-wrap"><table className="data-table">
      <thead><tr><th>Persona</th><th>Rol</th><th>Alta</th><th /></tr></thead>
      <tbody>{filteredUsers.map(u => <tr key={u.email}>
        <td className="primary-cell"><strong>{u.email}{u.email === me.email && <span className="source-tag" style={{ marginLeft: 8 }}>tú</span>}</strong>{u.invited_by && u.invited_by !== 'bootstrap' && <span>invitado por {u.invited_by}</span>}</td>
        <td><span className={u.role === 'owner' ? 'status ok' : 'status'}>{u.role === 'owner' ? 'Propietario' : 'Administrador'}</span></td>
        <td>{dateYear(u.created_at)}</td>
        <td style={{ textAlign: 'right' }}>{owner && u.email !== me.email && <button onClick={() => void remove(u.email)} aria-label={`Quitar acceso a ${u.email}`}><Trash2 size={14} /> Quitar</button>}</td></tr>)}</tbody></table></div>}
  </section>;
}

// Cuatro módulos de trabajo (decisión del dueño, 2026-11-23) en vez de trece destinos sueltos: Centro de mando (mirar cómo va), Bandeja
// de revisión (resolver dudas), Motor de fuentes (de dónde vienen las ofertas) e Infraestructura (claves y conexiones). Cada módulo agrupa
// sus pantallas como pestañas; las secciones siguen teniendo su enlace (#quick, #sources…) y «Equipo» queda aparte porque trata de personas.
type Group = 'Centro de mando' | 'Bandeja de revisión' | 'Motor de fuentes' | 'Reglas e infraestructura' | 'Voz' | 'Equipo';
const GROUPS: Group[] = ['Centro de mando', 'Bandeja de revisión', 'Motor de fuentes', 'Reglas e infraestructura', 'Voz', 'Equipo'];
/** Módulos que se muestran como UN botón en la barra lateral y llevan pestañas; «Equipo» lista sus tres secciones directas. */
const MODULE_ICON: Record<Exclude<Group, 'Equipo'>, React.ReactNode> = {
  'Centro de mando': <LayoutDashboard size={18} />, 'Bandeja de revisión': <ListChecks size={18} />, 'Motor de fuentes': <Globe2 size={18} />, 'Reglas e infraestructura': <Plug size={18} />, 'Voz': <Mic size={18} />,
};

// `hidden`: la pantalla existe como enlace (se conservan `#quick` y `#review`, que otros sitios y pruebas ya
// usan) pero no se anuncia como pestaña propia: es una VISTA de la Bandeja (incremento 3), no otra pantalla.
const TABS: Array<{ id: Tab; label: string; group: Group; icon: React.ReactNode; eyebrow: string; title: string; lead: string; hidden?: boolean }> = [
  { id: 'summary', group: 'Centro de mando', label: 'Resumen', icon: <LayoutDashboard size={18} />, eyebrow: 'TU OBJETIVO', title: 'Cómo vamos.', lead: 'Ofertas Closer visibles en España y siguiente paso para llegar a 20.' },
  { id: 'inbox', group: 'Bandeja de revisión', label: 'Bandeja', icon: <ListChecks size={18} />, eyebrow: 'GESTIÓN POR EXCEPCIÓN', title: 'Resuelve solo las dudas.', lead: 'Lo claro se publica solo; aquí queda lo que necesita criterio humano.' },
  { id: 'quick', group: 'Bandeja de revisión', label: 'Bandeja', hidden: true, icon: <ListChecks size={18} />, eyebrow: 'GESTIÓN POR EXCEPCIÓN', title: 'Resuelve solo las dudas.', lead: 'Lo claro se publica solo; aquí queda lo que necesita criterio humano.' },
  { id: 'external', group: 'Motor de fuentes', label: 'Recogida y reglas', icon: <Globe2 size={18} />, eyebrow: 'APIS OFICIALES, JOBSPY Y GOOGLE JOBS', title: 'Ofertas de España y del mercado en dólares.', lead: 'Aprobadas solas por reglas hasta 100 al día; aquí solo las excepciones.' },
  { id: 'apify', group: 'Motor de fuentes', label: 'Búsqueda automática', icon: <CloudCog size={18} />, eyebrow: 'MÁS OFERTAS SIN TRABAJO MANUAL', title: 'Buscar ofertas.', lead: 'Busca en portales; si uno falla, prueba otro y lo encontrado entra como borrador.' },
  { id: 'review', group: 'Bandeja de revisión', label: 'Bandeja', hidden: true, icon: <FileCheck2 size={18} />, eyebrow: 'GESTIÓN POR EXCEPCIÓN', title: 'Resuelve solo las dudas.', lead: 'Lo claro se publica solo; aquí queda lo que necesita criterio humano.' },
  { id: 'catalog', group: 'Bandeja de revisión', label: 'Probar ofertas', icon: <Search size={18} />, eyebrow: 'LO QUE RECOGE EL MOTOR', title: 'Prueba las ofertas.', lead: 'El catálogo completo o lo que ve una alumna con los mismos filtros.' },
  { id: 'engine', group: 'Motor de fuentes', label: 'Panel de fuentes', icon: <Globe2 size={18} />, eyebrow: 'DE DÓNDE VIENEN LAS OFERTAS', title: 'Todas las fuentes, en una tabla.', lead: 'Conexión, recogida y coste de cada fuente, en una sola tabla.' },
  { id: 'sources', group: 'Motor de fuentes', label: 'Fuentes', icon: <Activity size={18} />, eyebrow: 'TU MESA DE TRABAJO', title: 'Fuentes de datos.', lead: 'Estado real, rutas por coste y guía para conectar cada fuente.' },
  { id: 'companies', group: 'Motor de fuentes', label: 'Empresas', icon: <Building2 size={18} />, eyebrow: 'FEED ATS, PÁGINA PROPIA O LINKEDIN', title: 'Empresas, una a una.', lead: 'ATS públicos, páginas propias y solo LinkedIn, cada una por su vía.' },
  { id: 'scorecard', group: 'Centro de mando', label: 'Resultados por fuente', icon: <Target size={18} />, eyebrow: 'LO QUE PASA DESPUÉS DE PUBLICAR', title: 'Qué fuente trae entrevistas.', lead: 'Candidaturas cruzadas con la fuente del anuncio. Solo mide; no retira fuentes.' },
  { id: 'apis', group: 'Reglas e infraestructura', label: 'APIs', icon: <Plug size={18} />, eyebrow: 'CLAVES Y PROVEEDORES', title: 'APIs y conexiones.', lead: 'Guarda las claves de los proveedores y comprueba que funcionan.' },
  { id: 'voice', group: 'Voz', label: 'Panel de voz', icon: <Mic size={18} />, eyebrow: 'PROVEEDORES, USO Y GASTO', title: 'Voz: proveedores, uso y gasto.', lead: 'Proveedor activo, gasto y fallos; las claves se guardan en APIs.' },
  { id: 'students', group: 'Equipo', label: 'Alumnas', icon: <GraduationCap size={18} />, eyebrow: 'QUIÉN ENTRA A SU ESPACIO', title: 'Alumnas con acceso.', lead: 'Altas, accesos, pausas y actividad. Cada alumna ve solo su perfil.' },
  { id: 'emails', group: 'Equipo', label: 'Correos', icon: <Mail size={18} />, eyebrow: 'LO QUE RECIBEN LAS ALUMNAS', title: 'Correos del portal.', lead: 'Plantillas, flujos, recordatorios y salud de envío por Resend.' },
  { id: 'practice', group: 'Equipo', label: 'Criterios de práctica', icon: <SlidersHorizontal size={18} />, eyebrow: 'CÓMO SE PUNTÚA Y QUÉ SE CORRIGE', title: 'Los criterios de las salas.', lead: 'Rúbricas, pesos, cualificación y corrección prioritaria de las salas.' },
  { id: 'users', group: 'Equipo', label: 'Usuarios', icon: <Users size={18} />, eyebrow: 'QUIÉN ENTRA', title: 'Equipo con acceso.', lead: 'Solo las personas de esta lista pueden entrar al panel.' },
];

export default function AdminShell() {
  const [state, setState] = useState<'checking' | 'out' | 'in' | 'unconfigured'>('checking');
  const [me, setMe] = useState<Me | null>(null);
  // «Actualizar» también vuelve a mirar el motor: el aviso no puede quedarse con el estado de antes.
  const [tick, setTick] = useState(0);
  const [tab, setTab] = useState<Tab>('summary');
  // Última pantalla visitada de cada módulo: pulsar el módulo vuelve a donde estabas.
  const [lastIn, setLastIn] = useState<Partial<Record<Group, Tab>>>({});
  // La sección vive en el hash (#quick, #sources…): recargar, guardar el enlace, pulsar un módulo o
  // volver atrás devuelve al operador al mismo sitio en vez de a Resumen. El hash es **la única fuente
  // de verdad**: `applyHash` es el único que mueve `tab`, tanto al pulsar como al cambiar la URL.
  //
  // Lo que había antes: `go` hacía `setTab` **y** `history.replaceState(null, …)`. Dos cosas salían mal.
  // (1) Dos escritores: una lectura de `hashchange` pendiente podía pisar el `setTab` del clic. (2) El
  // `state` nulo borraba el estado interno del App Router de Next, que en el commit siguiente reescribe
  // su URL canónica y **descarta** el hash recién puesto: el `hashchange` llegaba con la URL ya
  // revertida y la sección se quedaba atrás (medido: `replaceState('/admin#external')` desde el
  // `LayoutRouter` entre la asignación y el evento). Por eso ahora se preserva `history.state`, se toma
  // el hash del propio evento (`newURL`) y se reafirma la URL pedida si el router la movió.
  const applyHash = useCallback((raw?: string | null) => {
    const wanted = (raw ?? window.location.hash).replace('#', '');
    const found = TABS.find(t => t.id === wanted);
    if (!found) return;
    setTab(found.id);
    setLastIn(old => ({ ...old, [found.group]: found.id }));
    // Sin evento: no hay bucle. Solo devuelve el hash si el router lo había reescrito.
    if (window.location.hash !== `#${found.id}`) history.replaceState(history.state, '', `#${found.id}`);
  }, []);
  useEffect(() => {
    applyHash();
    // `hashchange` cubre enlaces, asignaciones y atrás/adelante (con el hash del evento, que es el
    // pedido aunque el router ya lo haya movido); `popstate` cubre la restauración de una entrada.
    const onHash = (event: HashChangeEvent) => applyHash(event.newURL ? new URL(event.newURL).hash : null);
    const onPop = () => applyHash();
    window.addEventListener('hashchange', onHash);
    window.addEventListener('popstate', onPop);
    return () => { window.removeEventListener('hashchange', onHash); window.removeEventListener('popstate', onPop); };
  }, [applyHash]);
  const go = useCallback((id: Tab) => {
    // Se sustituye la entrada actual (una por módulo, no una por clic) conservando el `state` de Next.
    if (window.location.hash !== `#${id}`) history.replaceState(history.state, '', `#${id}`);
    applyHash(`#${id}`);
  }, [applyHash]);
  useEffect(() => {
    fetch('/api/admin/session').then(r => r.json()).then((s: { configured?: boolean; authenticated?: boolean; email?: string; role?: Me['role'] }) => {
      if (s.authenticated && s.email && s.role) { setMe({ email: s.email, role: s.role }); setState('in'); } else setState(s.configured ? 'out' : 'unconfigured');
    }).catch(() => setState('out'));
  }, []);
  const lost = useCallback(() => { setMe(null); setState('out'); }, []);
  function logout() { fetch('/api/admin/session', { method: 'DELETE' }).finally(lost); }

  if (state === 'checking') return <div className="auth-wrap"><p className="muted"><LoaderCircle size={18} className="spin" /> Comprobando sesión…</p></div>;
  if (state === 'unconfigured') return <div className="auth-wrap"><div className="auth-card"><Brand /><h1>Acceso sin configurar</h1><p>Faltan las variables de Supabase (URL, clave pública y service role) en el servidor de este despliegue.</p></div></div>;
  if (state === 'out' || !me) return <Login onLogin={m => { setMe(m); setState('in'); }} />;
  const current = TABS.find(t => t.id === tab)!;
  const screen = tab === 'summary' || tab === 'scorecard' || tab === 'students' || tab === 'engine' || tab === 'apify' || tab === 'sources' || tab === 'companies';
  return <div className="shell" data-surface="admin" data-tab={tab}>
    <aside className="sidebar">
      <Brand />
      <div className="workspace-label">PANEL DE ADMINISTRACIÓN</div>
      <nav aria-label="Secciones del panel">{GROUPS.map(group => {
        const tabs = TABS.filter(t => t.group === group);
        // Un módulo es UN botón: abre su pantalla principal (la última que usaste dentro de él) y sus otras pantallas son pestañas arriba.
        if (group !== 'Equipo') {
          const inside = current.group === group;
          const target = (lastIn[group] && tabs.some(t => t.id === lastIn[group]) ? lastIn[group] : tabs[0].id) as Tab;
          return <div className="nav-group" key={group}>
            <button className={inside ? 'nav active' : 'nav'} aria-current={inside ? 'page' : undefined} title={tabs.filter(t => !t.hidden).map(t => t.label).join(' · ')} onClick={() => go(target)}>{MODULE_ICON[group]} {group}</button>
          </div>;
        }
        return <div className="nav-group" key={group}>
          <p className="nav-group-label">{group}</p>
          {tabs.map(t => <button key={t.id} className={t.id === tab ? 'nav active' : 'nav'} aria-current={t.id === tab ? 'page' : undefined} title={t.lead} onClick={() => go(t.id)}>{t.icon} {t.label}</button>)}
        </div>;
      })}</nav>
      <div className="sidebar-note"><span className="eyebrow">DE LA PREPARACIÓN<br />A LA OPORTUNIDAD</span><p>El siguiente paso profesional empieza con una buena selección.</p></div>
      <div className="local-user"><span className="avatar-sm" aria-hidden="true">{me.email.slice(0, 2).toUpperCase()}</span><div><strong>{me.email}</strong><small>{me.role === 'owner' ? 'Propietario' : 'Administrador'}</small></div>
        <button onClick={logout}><LogOut size={14} /> Salir</button></div>
    </aside>
    <div className="main-shell">
      <header className="topbar">
        {/* Las pantallas del módulo son las pestañas de la cabecera; con una sola, su nombre. */}
        <div className="admin-tabs" role="tablist" aria-label={`Pantallas de ${current.group}`}>
          {(current.group === 'Equipo' ? [current] : TABS.filter(t => t.group === current.group && !t.hidden)).map(t => <button key={t.id} type="button" role="tab" aria-selected={t.id === tab || t.label === current.label} onClick={() => go(t.id)}>{t.label}</button>)}
        </div>
        <label className="admin-jump">Sección<select value={tab} onChange={e => go(e.target.value as Tab)}>{GROUPS.map(group => <optgroup label={group} key={group}>{TABS.filter(t => t.group === group && !t.hidden).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</optgroup>)}</select></label>
        <a className="local-badge" href="/" target="_blank" rel="noopener noreferrer" aria-label="Ver la app de alumnas" title="Ver la app de alumnas"><BriefcaseBusiness size={14} /> Ver la app</a></header>
      <main className={screen ? 'is-screen' : undefined}>
        {/* Las pantallas ya rediseñadas traen su propia barra (título, periodo y filtros). */}
        {!screen && <div className="page-heading"><div><span className="eyebrow">{current.eyebrow}</span><h1>{current.title}</h1><p>{current.lead}</p></div></div>}
        {/* El aviso del motor vive aquí, no dentro de una pestaña: si el motor se pausa o deja de responder,
            el operador lo ve en cualquiera de ellas sin ir a buscarlo a «Fuentes». */}
        <EngineAlertBanner go={() => go('sources')} tick={tick} />
        {tab === 'summary' && <SummaryTab go={go} onSessionLost={lost} onRefresh={() => setTick(n => n + 1)} />}
        {(tab === 'inbox' || tab === 'quick' || tab === 'review') && <InboxTab
          view={tab === 'quick' ? 'bloque' : tab === 'review' ? 'motor' : 'externas'}
          go={view => go(view === 'bloque' ? 'quick' : view === 'motor' ? 'review' : 'inbox')}
          owner={me.role === 'owner'} onSessionLost={lost} />}
        {tab === 'external' && <ExternalTab owner={me.role === 'owner'} onSessionLost={lost} />}
        {tab === 'apify' && <ApifyTab owner={me.role === 'owner'} onSessionLost={lost} goApis={() => go('apis')} />}
        {tab === 'catalog' && <CatalogTab onSessionLost={lost} />}
        {tab === 'engine' && <SourcesEngine onSessionLost={lost} go={go} />}
        {tab === 'sources' && <SourcesTab onSessionLost={lost} onOpenApis={() => go('apis')} owner={me.role === 'owner'} go={tab => go(tab)} />}
        {tab === 'companies' && <CompanyPages owner={me.role === 'owner'} onSessionLost={lost} />}
        {tab === 'voice' && <VoicePanel onSessionLost={lost} goApis={() => go('apis')} />}
        {tab === 'apis' && <ApisTab owner={me.role === 'owner'} onSessionLost={lost} />}
        {tab === 'scorecard' && <SourceScorecard onSessionLost={lost} go={go} />}
        {tab === 'students' && <StudentsTab owner={me.role === 'owner'} onSessionLost={lost} />}
        {tab === 'emails' && <EmailsTab owner={me.role === 'owner'} onSessionLost={lost} go={go} me={me} />}
        {tab === 'practice' && <PracticeSettings onSessionLost={lost} />}
        {tab === 'users' && <UsersTab me={me} onSessionLost={lost} />}
      </main>
    </div>
  </div>;
}
