'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Bookmark, BriefcaseBusiness, Check, ChevronRight, Compass, GraduationCap, HeartHandshake, LoaderCircle, MessageSquare, ScanLine, Search, ShieldAlert, Sparkles, TrendingUp, Users, X } from 'lucide-react';
import { SENT, type AppStatus } from '../lib/applicationStages';
import OpportunityRadar from './OpportunityRadar';
import StudentPractice from './StudentPractice';
import type { PracticeTrack } from './practiceScenarios';
import StudentProgress from './StudentProgress';
import StudentSuccess from './StudentSuccess';
import StudentTraining from './StudentTraining';
import DailyQuote from './DailyQuote';
import ApplyFollow, { useApplyFollow } from './ApplyFollow';
import { ROLE_LABELS, ROLE_OPTIONS } from '../lib/vocabulary';
import { studentQuery, studentQueryFromParams, savedStudentQuery } from '../lib/studentQuery';
import { applyTo, date, hostOf, jobTitle, motionText, OfferCard, PayBlock, type Offer } from './OfferCard';
import { request } from './client';
import { changeSaved, loadSaved, localSaved, type Saved } from '../lib/savedOffers';
import type { components } from '../../../packages/contracts/api';

type Query = components['schemas']['OpportunityQuery'];
// Lo mínimo de una candidatura para saber si esa oferta ya está enviada y desde cuándo.
type StudentApplication = { id: string; offer_ref: string; status: AppStatus; applied_at?: string | null };
// `degraded` solo lo añade el proxy web cuando el motor no responde y sirve las
// externas aprobadas a solas: no forma parte del contrato del motor.
type Results = components['schemas']['OpportunityList'] & { degraded?: 'motor' };
// El inglés se ofrece por defecto (decisión del propietario, 2026-11-18): la casilla de abajo lo
// apaga si la alumna solo quiere castellano, así que el filtro sigue siendo suyo y está a la vista.
// La definición de «lo que ve una alumna» es una sola (lib/studentQuery): el Resumen cuenta con esta misma
// consulta, así que su titular y esta vista no pueden divergir.
const defaults: Query = studentQuery();
// Una sola lista de familias y etiquetas (lib/vocabulary): el desplegable y la frase no pueden
// decir cosas distintas de lo que filtra el motor.
const label = (role: NonNullable<Query['role']>): string => `las del perfil ${ROLE_LABELS[role]}`;
// El catálogo se recorre por páginas reales: con la lista entera en una tirada, «cuántas hay» no se ve.
// Doce caben en dos columnas sin que la página pese de más y el recuento («Mostrando 1–12 de N») dice la verdad.
const PAGE_SIZE = 12;
function pageNumbers(current: number, count: number): Array<number | 'gap'> {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const keep = new Set([1, count, current - 1, current, current + 1].filter(n => n >= 1 && n <= count));
  const out: Array<number | 'gap'> = [];
  for (let n = 1; n <= count; n += 1) {
    if (keep.has(n)) out.push(n);
    else if (out[out.length - 1] !== 'gap') out.push('gap');
  }
  return out;
}
// La alumna conserva su contexto: los filtros aplicados viven en la URL (compartible/recargable),
// validados contra las opciones reales del desplegable para no inventar estados.
function queryFromUrl(): Query | null {
  if (typeof window === 'undefined') return null;
  return studentQueryFromParams(window.location.search);
}
function urlFromQuery(query: Query): string {
  const params = new URLSearchParams();
  if (query.role) params.set('role', query.role);
  if (query.market !== 'any') params.set('market', query.market);
  if (query.days !== 10) params.set('days', String(query.days));
  params.set('bilingual', query.include_bilingual ? '1' : '0');
  const qs = params.toString();
  return qs ? `?${qs}` : window.location.pathname;
}


// WDC student: compare companies and conditions, then choose her next step.
// Existing paper/terracotta tokens, quiet borders, 24px cards; pay is the focal fact.
export default function StudentOpportunities({ hosted = false, preview = false }: { hosted?: boolean; preview?: boolean }) {
  const [query, setQuery] = useState<Query>(defaults);
  const [applied, setApplied] = useState<Query>(defaults);
  const [items, setItems] = useState<Offer[]>([]);
  const [wider, setWider] = useState<Offer[] | null>(null); // hueco ampliado cuando el filtro estrecho devuelve <10
  const [selectionTotal, setSelectionTotal] = useState(0);
  const [saved, setSaved] = useState(false);
  const [practice, setPractice] = useState<PracticeTrack | null>(null);
  // Tres entradas distintas en el menú: roleplay de práctica (closer/setter/frío), entrevistas y la
  // revisión de una llamada real. Comparten componentes, pero no son la misma tarea.
  const [practiceMode, setPracticeMode] = useState<'roleplay' | 'entrevista' | 'review'>('roleplay');
  const openPractice = (mode: 'roleplay' | 'entrevista' | 'review', track: PracticeTrack) => {
    setPractice(track); setPracticeMode(mode); setSaved(false); setTraining(false); setProgress(false); setSuccess(false);
  };
  const [training, setTraining] = useState(false);
  const [progress, setProgress] = useState(false);
  const [success, setSuccess] = useState(false);
  const [loading, setBusy] = useState(true);
  // Al entrar o salir de Guardadas hay un instante con la lista de la otra vista: cuenta como cargando, para no afirmar nada con ella.
  const [loadedSaved, setLoadedSaved] = useState(false);
  const busy = loading || loadedSaved !== saved;
  const [error, setError] = useState('');
  const [degraded, setDegraded] = useState(false);
  const [detail, setDetail] = useState<Offer | null>(null);
  // Candidaturas de la alumna con sesión, por oferta: el botón «Ya he aplicado» escribe aquí y el estado
  // sobrevive al recargo (la fuente es la base, no el navegador). Sin sesión, el mapa queda vacío.
  const [mine, setMine] = useState<Record<string, StudentApplication>>({});
  const [marking, setMarking] = useState<string | null>(null);
  const [markError, setMarkError] = useState('');
  const [saving, setSaving] = useState<string | null>(null);
  // Modo hospedado: las guardadas son de la alumna (su cuenta o, sin sesión, este navegador) y nunca tocan el
  // catálogo compartido del operador. El motor admin mantiene su marcador propio.
  const [localSaves, setLocalSaves] = useState<string[]>([]);
  // Los cambios van en fila detrás de la primera lectura: dos toques seguidos no se pisan.
  const savedQueue = useRef<Promise<Saved>>(Promise.resolve({ ids: [], account: false }));
  const [page, setPage] = useState(1);
  const follow = useApplyFollow();
  const sequence = useRef(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const resultsRef = useRef<HTMLElement>(null);
  // Tras el montaje (nunca durante la hidratación): la URL restaura el contexto de la alumna.
  useEffect(() => {
    const fromUrl = queryFromUrl();
    if (fromUrl) { setQuery(fromUrl); setApplied(fromUrl); }
    // Enlaces directos del panel de la alumna: /?tab=formacion y /?tab=practica.
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab === 'formacion') setTraining(true);
    else if (tab === 'practica') setPractice('closer');
    else if (tab === 'entrevista') { setPractice('entrevista'); setPracticeMode('entrevista'); }
    else if (tab === 'progreso') setProgress(true);
  }, []);
  useEffect(() => {
    if (preview) return;
    let stopped = false;
    fetch('/api/student/applications', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
      .then((d: { applications?: StudentApplication[] } | null) => {
        if (stopped || !Array.isArray(d?.applications)) return;
        setMine(Object.fromEntries(d.applications.map(a => [a.offer_ref, a])));
      }).catch(() => undefined);
    return () => { stopped = true; };
  }, [preview]);
  async function markApplication(offer: Offer) {
    setMarking(offer.id); setMarkError('');
    try {
      const response = await fetch('/api/student/applications', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ offer_id: offer.id, applied: true, title: offer.original_title, company: offer.company, url: applyTo(offer), source: offer.source_code ?? null }) });
      const data = await response.json().catch(() => null) as { application?: StudentApplication; detail?: string } | null;
      if (!response.ok || !data?.application) {
        setMarkError(response.status === 401 ? 'Entra en tu espacio de alumna para marcar tus candidaturas.' : data?.detail ?? 'No se pudo marcar la candidatura. Inténtalo de nuevo.');
        return;
      }
      setMine(old => ({ ...old, [data.application!.offer_ref]: data.application! }));
    } catch { setMarkError('No se pudo marcar la candidatura. Inténtalo de nuevo.'); }
    finally { setMarking(null); }
  }
  const isApplied = (id: string) => { const a = mine[id]; return Boolean(a && (SENT as readonly string[]).includes(a.status)); };
  const appliedDate = (id: string) => mine[id]?.applied_at ?? null;
  useEffect(() => {
    if (!hosted) return;
    let stopped = false;
    setLocalSaves(localSaved());
    savedQueue.current = loadSaved();
    void savedQueue.current.then(now => { if (!stopped) setLocalSaves(now.ids); });
    return () => { stopped = true; };
  }, [hosted]);
  async function updateSaved(change: (ids: string[]) => { add?: string[]; remove?: string[] }) {
    const before = savedQueue.current;
    const next = before.then(now => changeSaved(now, change(now.ids)));
    savedQueue.current = next.catch(() => before);
    const { ids } = await next;
    setLocalSaves(ids);
    return ids;
  }
  useEffect(() => {
    let stopped = false;
    const id = ++sequence.current;
    setBusy(true); setLoadedSaved(saved); setError(''); setWider(null); setDegraded(false); setPage(1);
    // Hosted: Guardadas son las de la alumna (filtrado en cliente);
    // el marcador starred_only del engine queda como curación del operador.
    request<Results>('opportunities/search', saved ? savedStudentQuery(hosted) : applied)
      .then(result => {
        if (!stopped && sequence.current === id) { setItems(result.items); setSelectionTotal(result.selection_total ?? 0); setDegraded(result.degraded === 'motor'); }
        // Filtro estrecho con pocas ofertas: presentamos también el hueco más amplio
        // (mismo mercado y días, sin filtro de rol) rotulado como tal, con los mismos
        // datos reales del motor — la alumna compara sin creer que el catálogo se vació.
        if (!stopped && !saved && result.items.length < 10 && (applied.role || applied.market !== 'any')) {
          return new Promise<Results>((resolve, reject) => {
            // Se relaja SOLO el rol (y el marcador de guardadas): el mercado, los días y el idioma
            // siguen siendo los de la alumna. Encender bilingües aquí colaba anuncios en inglés
            // que nadie había pedido, así que el relleno nunca cambia el idioma.
            request<Results>('opportunities/search', { ...applied, role: null, starred_only: false })
              .then(resolve, reject);
          }).then(widerResult => {
            if (stopped || sequence.current !== id) return null;
            const seen = new Set(result.items.map(item => item.id));
            setWider(widerResult.items.filter(item => !seen.has(item.id)).slice(0, Math.max(0, 20 - result.items.length)));
            return null;
          });
        }
        return null;
      })
      .catch(e => { if (!stopped) setError(e.message); })
      .finally(() => { if (!stopped) setBusy(false); });
    return () => { stopped = true; };
  }, [applied, saved, hosted]);
  useEffect(() => {
    if (detail && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [detail]);
  // Al volver de aplicar, la ficha se cierra: si no, taparía la pregunta y la celebración.
  useEffect(() => { if (follow.app) dialog.current?.close(); }, [follow.app]);
  // Una sola puerta de aplicación: el formulario y el radar escriben el mismo estado real.
  function applyQuery(next: Query) {
    setQuery(next); setApplied(next);
    history.replaceState(null, '', urlFromQuery(next));
  }
  const isStarred = (offer: Offer) => hosted ? localSaves.includes(offer.id) : offer.starred;
  async function star(offer: Offer) {
    setSaving(offer.id); setError('');
    try {
      if (hosted) {
        const adding = !isStarred(offer);
        const next = await updateSaved(() => adding ? { add: [offer.id] } : { remove: [offer.id] });
        const after = (item: Offer): Offer => ({ ...item, starred: next.includes(item.id) });
        setItems(old => old.map(after).filter(item => !saved || next.includes(item.id)));
        setDetail(old => old ? { ...old, starred: next.includes(old.id) } : old);
      } else {
        await request(`jobs/${offer.id}/star`, { starred: !offer.starred }, 'PATCH');
        setItems(old => old.map(item => item.id === offer.id ? { ...item, starred: !item.starred } : item).filter(item => !saved || item.starred));
        setDetail(old => old?.id === offer.id ? { ...old, starred: !old.starred } : old);
      }
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(null); }
  }
  // En «Oportunidades», una oferta que ella ya marcó como aplicada no vuelve a salir (ni en el relleno ni en el radar).
  // En «Guardadas» sigue a la vista: es su lista, y quitarla de ahí le quitaría la forma de recuperarla.
  const visible = (saved && hosted ? items.filter(isStarred) : items).filter(offer => saved || !isApplied(offer.id));
  const widerShown = (wider ?? []).filter(offer => !isApplied(offer.id));
  // El hueco vacío de Oportunidades se explica si había ofertas y todas se ocultaron por estar ya aplicadas.
  const allApplied = !saved && !visible.length && !widerShown.length && (items.length > 0 || (wider?.length ?? 0) > 0);
  const gone = saved && hosted ? localSaves.length - visible.length : 0;
  async function forgetGone() {
    const there = visible.map(offer => offer.id);
    try { await updateSaved(ids => ({ remove: ids.filter(id => !there.includes(id)) })); } catch (e) { setError((e as Error).message); }
  }
  // Familias del relleno, en el orden en que aparecen: el rótulo del bloque y cada tarjeta las nombran.
  const widerFamilies = [...new Set(widerShown.map(offer => offer.role_label || label(offer.role)))];
  // Página actual, acotada al recuento real: un filtro que devuelve menos ofertas no deja la lista en blanco.
  const total = visible.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const start = (current - 1) * PAGE_SIZE;
  const paged = visible.slice(start, start + PAGE_SIZE);
  function goToPage(next: number) {
    setPage(Math.min(Math.max(next, 1), pageCount));
    resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  return <div className="shell student-shell">
    <aside className="sidebar">
      <a className="brand" href={preview ? '/admin' : '/'} aria-label="Women Digital Closer · Inicio"><img className="brand-logo" src="/brand/wdc-logo.png" alt="" width={367} height={158} /></a>
      <div className="workspace-label">TU SIGUIENTE PASO</div>
      <nav aria-label="Navegación principal"><button className={`nav ${!saved && !practice && !training && !progress && !success ? 'active' : ''}`} aria-current={!saved && !practice && !training && !progress && !success ? 'page' : undefined} onClick={() => { setSaved(false); setPractice(null); setTraining(false); setProgress(false); setSuccess(false); }}><Compass size={18} />Oportunidades</button><button className={`nav ${saved && !practice && !training ? 'active' : ''}`} aria-current={saved && !practice && !training ? 'page' : undefined} onClick={() => { setSaved(true); setPractice(null); setTraining(false); setProgress(false); setSuccess(false); }}><Bookmark size={18} />Guardadas</button><button className={`nav ${practice && practiceMode === 'roleplay' ? 'active' : ''}`} aria-current={practice && practiceMode === 'roleplay' ? 'page' : undefined} onClick={() => openPractice('roleplay', practiceMode === 'roleplay' && practice && practice !== 'entrevista' ? practice : 'closer')}><MessageSquare size={18} />Práctica</button><button className={`nav ${practice && practiceMode === 'entrevista' ? 'active' : ''}`} aria-current={practice && practiceMode === 'entrevista' ? 'page' : undefined} onClick={() => openPractice('entrevista', 'entrevista')}><Users size={18} />Entrevistas</button><button className={`nav ${practice && practiceMode === 'review' ? 'active' : ''}`} aria-current={practice && practiceMode === 'review' ? 'page' : undefined} onClick={() => openPractice('review', practice ?? 'closer')}><ScanLine size={18} />Revisión de llamada</button><button className={`nav ${training ? 'active' : ''}`} aria-current={training ? 'page' : undefined} onClick={() => { setTraining(true); setSaved(false); setPractice(null); setProgress(false); setSuccess(false); }}><GraduationCap size={18} />Formación</button><button className={`nav ${success ? 'active' : ''}`} aria-current={success ? 'page' : undefined} onClick={() => { setSuccess(true); setSaved(false); setPractice(null); setTraining(false); setProgress(false); }}><Sparkles size={18} />Salón del éxito</button><button className={`nav ${progress ? 'active' : ''}`} aria-current={progress ? 'page' : undefined} onClick={() => { setProgress(true); setSaved(false); setPractice(null); setTraining(false); setSuccess(false); }}><TrendingUp size={18} />Mi progreso</button></nav>
      <div className="sidebar-note"><span className="eyebrow">TU TALENTO.<br />TU PRÓXIMA EMPRESA.</span><p>Has trabajado para llegar hasta aquí. Ahora elige dónde quieres dar tu siguiente paso.</p></div>
      <div className="local-user"><HeartHandshake size={22} /><div><strong>Comunidad WDC</strong><small>Te acompañamos en el camino</small></div></div>
    </aside>
    <div className="main-shell">
      <header className="topbar"><div>Women Digital Closer <ChevronRight size={14} /><strong>{saved ? 'Tus guardadas' : practice ? (practiceMode === 'review' ? 'Revisión de llamada' : practiceMode === 'entrevista' ? 'Entrevistas' : 'Práctica') : training ? 'Formación' : success ? 'Salón del éxito' : progress ? 'Tu progreso' : 'Oportunidades'}</strong></div><span className="topbar-right">{preview ? <><a className="local-badge" href="/alumna">Portal de alumnas</a> <a className="local-badge" href="/admin">Volver al panel</a></> : <a className="local-badge" href="/alumna">Acceso de alumnas</a>}<span className="student-tag">De la formación a tu próximo trabajo</span></span></header>
      <main>
        {preview && <div className="auth-note" role="status" data-testid="preview-alumna" style={{ marginBottom: 16 }}><strong>Vista previa de alumna.</strong> Así ve la app una alumna. Puedes abrir todas las secciones; los cambios no se guardan en la cuenta de ninguna alumna.</div>}
        {progress ? <StudentProgress onPractice={() => openPractice('roleplay', 'closer')} /> : success ? <StudentSuccess onOffers={() => { setSuccess(false); window.scrollTo({ top: 0 }); }} onPractice={() => openPractice('roleplay', 'closer')} /> : training ? <StudentTraining onPractice={track => openPractice(track === 'entrevista' ? 'entrevista' : 'roleplay', track)} /> : practice ? <StudentPractice track={practice} mode={practiceMode} onTrackChange={track => { setPractice(track); setPracticeMode(track === 'entrevista' ? 'entrevista' : 'roleplay'); }} /> : <>
        {!saved && <DailyQuote />}
        <div className="page-heading"><div><span className="eyebrow">EMPRESAS QUE BUSCAN TALENTO COMERCIAL</span><h1>{saved ? 'Las que te interesan.' : 'Elige tu próxima oportunidad.'}</h1><p>{saved ? 'Elige una y aplica hoy: las ofertas duran pocos días en el catálogo.' : 'WDC reúne oportunidades en español para que encuentres dónde quieres crecer.'}</p></div><span className="heading-icon"><Compass size={30} strokeWidth={1.2} /></span></div>
        {!saved && <div className="search-panel student-search">
          {/* Sin campo de frase: con pocas opciones reales, elegir en los desplegables es más rápido y no promete
              una comprensión que el catálogo no siempre puede cumplir. Los filtros son la única puerta. */}
          <form onSubmit={e => { e.preventDefault(); setApplied({ ...query }); history.replaceState(null, '', urlFromQuery(query)); }}>
          <div className="search-grid"><label>Perfil profesional<select value={query.role || ''} onChange={e => setQuery({ ...query, role: (e.target.value || null) as Query['role'] })}><option value="">Todos los perfiles</option>{ROLE_OPTIONS.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label><label>Desde dónde quieres trabajar<select value={query.market} onChange={e => setQuery({ ...query, market: e.target.value as Query['market'] })}><option value="any">Todos los mercados</option><option value="ES">España</option><option value="EU">Europa</option><option value="LATAM">Latinoamérica</option><option value="US">Estados Unidos</option></select></label><label>Publicación<select value={query.days} onChange={e => setQuery({ ...query, days: Number(e.target.value) })}><option value={1}>Últimas 24 horas</option><option value={3}>Últimos 3 días</option><option value={7}>Últimos 7 días</option><option value={10}>Últimos 10 días</option></select></label></div>
          <div className="student-preferences">
            <label className="check-label"><input type="checkbox" checked={query.include_bilingual} onChange={e => setQuery({ ...query, include_bilingual: e.target.checked })} />También oportunidades bilingües español / inglés</label>
            <button className="primary" disabled={busy}>{busy ? <LoaderCircle className="spin" size={17} /> : <Search size={17} />}Ver oportunidades</button></div>
          </form>
        </div>}
        {error && <p className="alert error" role="alert">{error}</p>}
        {degraded && !busy && <p className="selection-note" role="status">El catálogo general no responde ahora mismo. Estas son las ofertas externas ya revisadas y aprobadas; el resto volverá cuando el buscador se recupere.</p>}
        {!saved && <OpportunityRadar offers={[...visible, ...widerShown]} busy={busy} role={applied.role ?? null} onRole={next => applyQuery({ ...applied, role: next })} />}
        <section className="student-results" aria-busy={busy} ref={resultsRef}><div className="results-heading"><h2>{saved ? 'Tus oportunidades guardadas' : 'Oportunidades para explorar'} <span>{busy ? '…' : visible.length + widerShown.length}</span></h2><span className="student-freshness">Actualización diaria</span></div>
          {!saved && !busy && selectionTotal > 0 && <p className="selection-note">Selección del día: las {selectionTotal} que mejor cumplen los requisitos van primero. Puedes explorar el resto del catálogo debajo.</p>}
          {/* Una guardada que ya no está en el catálogo no puede desaparecer en silencio. Con el catálogo a medias no se afirma nada. */}
          {saved && hosted && !busy && !error && !degraded && gone > 0 && <p className="selection-note" role="status">{gone === 1 ? 'Una de tus guardadas ya no está en el catálogo.' : `${gone} de tus guardadas ya no están en el catálogo.`} Las ofertas duran pocos días: aplica cuanto antes a las que te interesen. <button type="button" className="link-button" onClick={() => void forgetGone()}>Quitarla{gone === 1 ? '' : 's'}</button></p>}
          {busy ? <div className="opportunity-grid" aria-hidden="true"><div className="opportunity-card is-skeleton"><span className="shimmer-line wide" /><span className="shimmer-line" /><span className="shimmer-line" /><span className="shimmer-line short" /></div><div className="opportunity-card is-skeleton is-late"><span className="shimmer-line wide" /><span className="shimmer-line" /><span className="shimmer-line" /><span className="shimmer-line short" /></div></div> : !visible.length ? (!widerShown.length ? <div className="empty"><Compass size={32} strokeWidth={1.3} /><h3>{saved ? 'Guarda las que te hagan dar el siguiente paso.' : allApplied ? 'Ya marcaste como aplicadas todas las ofertas de esta búsqueda.' : 'Aún no hay oportunidades con estos criterios.'}</h3><p>{saved ? 'Pulsa el marcador de una oferta para volver a verla aquí.' : allApplied ? 'Las tienes en tu tablero. Para ver otras, elige otro perfil o mercado.' : 'Puedes elegir otro perfil o mercado. Seguimos buscando nuevas oportunidades en español.'}</p>{saved && <button type="button" className="primary" onClick={() => setSaved(false)}>Ver ofertas</button>}</div> : null) :          <div className="opportunity-grid">{paged.map((offer, index) => <div key={offer.id} style={{ animationDelay: `${Math.min(index, 10) * 30}ms` }}><OfferCard offer={offer}
              starred={isStarred(offer)} applied={isApplied(offer.id)} saving={saving === offer.id}
              onStar={() => void star(offer)} onOpen={() => { setDetail(offer); setMarkError(''); }} /></div>)}</div>}
          {!busy && total > PAGE_SIZE && <nav className="pager" aria-label="Páginas de oportunidades">
            <button type="button" disabled={current === 1} onClick={() => goToPage(current - 1)}>Anterior</button>
            {pageNumbers(current, pageCount).map((n, i) => n === 'gap'
              ? <span key={`gap-${i}`} className="pager-gap" aria-hidden="true">…</span>
              : <button type="button" key={n} className={n === current ? 'is-current' : ''} aria-current={n === current ? 'page' : undefined} onClick={() => goToPage(n)}>{n}</button>)}
            <button type="button" disabled={current === pageCount} onClick={() => goToPage(current + 1)}>Siguiente</button>
            <span className="pager-count">Mostrando {start + 1}–{Math.min(start + PAGE_SIZE, total)} de {total}</span>
          </nav>}
          {!saved && !busy && widerShown.length ? <div className="wider-bucket">
            <h3>{visible.length} con tu filtro · {widerShown.length} más del catálogo {applied.market !== 'any' ? 'con tu mercado' : 'comercial en español'}</h3>
            <p>Con tu filtro de perfil no aparecían suficientes {applied.role ? `ofertas de ${label(applied.role)}` : 'ofertas en tu mercado'}; estas vienen del mismo catálogo real con el filtro ampliado, en {applied.include_bilingual ? 'español o inglés' : 'español'}{widerFamilies.length ? ` y de ${widerFamilies.join(', ')}` : ''}.</p>
            <div className="opportunity-grid">{widerShown.map(offer => <OfferCard key={offer.id} offer={offer} compact
                starred={isStarred(offer)} applied={isApplied(offer.id)} saving={saving === offer.id}
                onStar={() => void star(offer)} onOpen={() => { setDetail(offer); setMarkError(''); }} />)}</div>
          </div> : null}
        </section>
        <p className="footnote"><BriefcaseBusiness size={14} />Tú eliges dónde avanzar. Revisa las condiciones y presenta tu candidatura en el proceso de la empresa.</p>
        </>}
      </main>
    </div>
    <dialog ref={dialog} onClose={() => setDetail(null)} onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>{detail && <div className="detail"><div className="detail-top"><span className="eyebrow">TU SIGUIENTE PASO</span><button className="icon-button" aria-label="Cerrar oportunidad" onClick={() => dialog.current?.close()}><X size={20} /></button></div><p className="job-company">{detail.company}</p><h2>{jobTitle(detail)}</h2><p className="role-chip detail-role">{detail.role_label}</p>{detail.caution && <div className="offer-caution is-detail" role="note"><ShieldAlert size={16} /><div><strong>{detail.caution.title}</strong><ul>{detail.caution.flags.map(flag => <li key={flag}>{flag}</li>)}</ul><p>{detail.caution.note}</p></div></div>}<PayBlock offer={detail} /><p>{detail.modality} · {detail.location} · {detail.language}{detail.sales_motion ? ` · ${motionText(detail.sales_motion)}` : ''}</p><h3>Lo que cuenta la empresa</h3><div className="description">{detail.description}</div><div className="provenance"><span>Publicada: {date(detail.published_at)}</span><span>Publicación de {detail.source_name}. Confirma que el proceso siga abierto antes de enviar tu candidatura.</span></div><div className="detail-actions"><a className="primary" href={applyTo(detail)} target="_blank" rel="noopener noreferrer" onClick={() => follow.track(detail.id, { title: detail.original_title, company: detail.company, url: applyTo(detail), source: detail.source_code ?? null })}>Aplicar en {hostOf(applyTo(detail))}<ArrowUpRight size={16} /></a>{detail.company_url && <a className="link-button" href={detail.company_url} target="_blank" rel="noopener noreferrer">Web publicada en el anuncio ({hostOf(detail.company_url)})<ArrowUpRight size={14} /></a>}<button disabled={saving === detail.id} onClick={() => void star(detail)}><Bookmark size={16} />{isStarred(detail) ? 'Quitar de guardadas' : 'Guardar oportunidad'}</button>{isApplied(detail.id) ? <span className="status ok" data-testid="applied-state"><Check size={15} aria-hidden="true" />Aplicada{appliedDate(detail.id) ? ` el ${date(appliedDate(detail.id))}` : ''}</span> : <button type="button" data-testid="mark-applied" disabled={marking === detail.id} onClick={() => void markApplication(detail)}>{marking === detail.id ? <LoaderCircle size={16} className="spin" /> : <Check size={16} aria-hidden="true" />}Ya he aplicado</button>}</div>{markError && <p className="alert error" role="alert">{markError} <a href="/alumna">Ir a mi espacio</a></p>}{(detail.contact?.emails?.length || detail.contact?.phones?.length) ? <div className="contact-published"><h3>Contacto publicado en el anuncio</h3>{!!detail.contact?.emails?.length && <p>Email: {detail.contact.emails.join(' · ')}</p>}{!!detail.contact?.phones?.length && <p>Teléfono: {detail.contact.phones.join(' · ')}</p>}<p className="inline-hint">Tal como lo publica la empresa en el anuncio. WDC no lo completa ni lo verifica.</p></div> : null}<p className="inline-hint">Abrir el enlace no envía tu candidatura: se envía en el portal o en la web de la empresa.</p></div>}</dialog>
    <ApplyFollow app={follow.app} onClose={follow.close} onApplied={app => setMine(old => ({ ...old, [app.offer_ref]: app }))} />
  </div>;
}
