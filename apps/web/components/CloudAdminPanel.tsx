'use client';
import { useEffect, useState } from 'react';
import { draftFromDetail, sendable, type VersionPayload } from '../lib/reviewPayload';
import { ROLE_OPTIONS } from '../lib/vocabulary';
import { Check, ChevronRight, ExternalLink, Eye, LoaderCircle, RefreshCcw, Send, Sparkles, X } from 'lucide-react';

// Panel de administración contra el ENGINE CLOUD (port fase 4). El navegador solo
// habla con /api/admin/* y /api/admin/session (cookie HttpOnly del operador); el
// token X-Admin-Token del engine vive en el servidor y nunca cruza al cliente.
const EDITORIAL: Record<string, string> = { draft: 'Borrador', needs_review: 'A revisar', approved: 'Aprobada', published: 'Publicada', withdrawn: 'Retirada' };
const ACTIVITY: Record<string, string> = { active: 'Activa', verifying: 'Verificando', closed: 'Cerrada' };
const APPLICATION: Record<string, string> = { company_ats: 'ATS de la empresa', external_platform: 'Plataforma externa', marketplace: 'Marketplace', wdc_referral: 'Referida WDC', email: 'Email', contact_form: 'Formulario de contacto', community_contact: 'Contacto de comunidad', unknown: 'Sin determinar' };
// Familias y etiquetas vienen de lib/vocabulary; aquí solo se añade la opción «sin clasificar».
const ROLES: Array<{ value: string; label: string }> = [
  { value: 'uncategorized', label: 'Sin clasificar (título original)' },
  ...ROLE_OPTIONS,
];
const FILTERS = ['', 'draft', 'needs_review', 'approved', 'published', 'withdrawn'] as const;
type Item = { id: string; job_id: string; original_title: string | null; company: string | null; source_url: string | null; source: string; editorial_status: string; opportunity_status: string; connection_type: string; created_at: string; updated_at: string };
// Veredicto espejo del POST /verify (fase 3): mismo shape que VerificationResult local.
type Verification = { result: 'open' | 'closed' | 'unknown'; method: string; checked_at: string; valid_until: string | null; reason_code: string; opportunity_status: string; next_step_enabled: boolean; status_reason: string | null };
const VERDICT: Record<string, string> = { open: 'Activa en el origen', closed: 'Cerrada en el origen', unknown: 'No verificable ahora' };
type Detail = Item & { version: number | null; version_payload: VersionPayload | null; job_snapshot: { title: string | null; company: string | null; location: string | null; salary: string | null; posted_at: string | null; source_url: string | null; source: string }; vigencia: { expires_at: string | null; activa: boolean }; verificacion: { last_verified_at: string | null; verified_until: string | null; status_reason: string | null } };
type Counts = Record<string, number>;
const date = (value?: string | null) => value ? new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short' }).format(new Date(value)) : '—';
const tag = (status: string) => ({ draft: 'source-tag', needs_review: 'review-tag', approved: 'source-tag ok', published: 'source-tag ok', withdrawn: 'source-tag' }[status] || 'source-tag');

async function admin<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/admin/${path}`, { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof (data as { detail?: string }).detail === 'string' ? (data as { detail: string }).detail : 'La operación contra el engine falló.');
  return data as T;
}

export default function CloudAdminPanel({ onSessionLost }: { onSessionLost: () => void }) {
  const [items, setItems] = useState<Item[]>([]);
  const [counts, setCounts] = useState<Counts>({});
  // Lo que la alumna puede recibir AHORA. Lo calcula el engine con la misma función que pinta su
  // vista (rol, idioma, mercado y vigencia), así que no puede discrepar del embudo; si no llega, se
  // pinta «—» y nunca 0.
  const [servable, setServable] = useState<number | null>(null);
  // Sin esta marca, el número es el COUNT(*) histórico de un engine anterior: no se pinta.
  const [servableSource, setServableSource] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  // La cola humana son las excepciones: los borradores los clasifica la máquina.
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('needs_review');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [detail, setDetail] = useState<Detail | null>(null);
  const [draft, setDraft] = useState<VersionPayload | null>(null);
  const [saving, setSaving] = useState(false);
  const [verification, setVerification] = useState<Verification | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [activating, setActivating] = useState(false);
  const [progress, setProgress] = useState('');

  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(''), 4000); return () => clearTimeout(t); }, [notice]);

  function refresh(status: (typeof FILTERS)[number] = filter) {
    setBusy(true);
    admin<{ items: Item[]; total: number; counts: Counts; servable?: number; servable_source?: string }>(`opportunities?limit=50${status ? `&status=${status}` : ''}`)
      .then(d => {
        setItems(d.items); setTotal(d.total); setCounts(d.counts ?? {});
        setServable(typeof d.servable === 'number' ? d.servable : null);
        setServableSource(typeof d.servable_source === 'string' ? d.servable_source : null);
        setError('');
      })
      .catch(err => { if ((err as Error).message.includes('Sesión')) onSessionLost(); setError((err as Error).message); })
      .finally(() => setBusy(false));
  }
  useEffect(() => { refresh(filter); /* eslint-disable-line react-hooks/exhaustive-deps */ }, [filter]);

  // Fase 3: verificación REAL de vigencia contra el engine (un GET acotado con
  // corroboración de contenido). El veredicto llega con su vigencia y razón.
  async function verify() {
    if (!detail) return;
    setVerifying(true); setError('');
    try {
      const outcome = await admin<Verification>(`opportunities/${detail.id}/verify`, { method: 'POST', body: '{}' });
      setVerification(outcome);
      setDetail(old => old ? { ...old, opportunity_status: outcome.opportunity_status, verificacion: { last_verified_at: outcome.checked_at, verified_until: outcome.valid_until, status_reason: outcome.status_reason } } : old);
    } catch (err) { setError((err as Error).message); }
    finally { setVerifying(false); }
  }
  async function open(item: Item) {
    setError(''); setVerification(null);
    try {
      const d = await admin<Detail>(`opportunities/${item.id}`);
      setDetail(d);
      // Mapeo del payload real (raw-shape del collector o presentación) al formulario de edición.
      setDraft(draftFromDetail(d));
    } catch (err) { setError((err as Error).message); }
  }

  // Clasificación automática del pool: deriva perfil y payload con reglas deterministas, verifica el
  // enlace y publica lo abierto. Lo que no encaja se retira con su motivo; solo los casos dudosos
  // quedan en la cola humana. Varias pasadas porque cada una escribe un lote acotado y el motor dice
  // si cortó; se para en cuanto deja de cortar o deja de publicar y retirar.
  async function autoClassify() {
    if (!window.confirm('¿Clasificar y publicar solas las ofertas que cumplan las reglas? Lo que no encaje se retira con su motivo; lo dudoso queda en tu cola. Se puede deshacer una por una.')) return;
    setActivating(true); setError(''); setNotice(''); setProgress('');
    const total = { published: 0, withdrawn: 0, needs_review: 0 };
    const started = Date.now();
    try {
      for (let pass = 1; pass <= 12 && Date.now() - started < 150_000; pass++) {
        const r = await admin<{ counts?: Record<string, number>; scan?: { truncated?: boolean } }>('opportunities/activate', {
          method: 'POST', body: JSON.stringify({ dry_run: false, verify: true, market: 'any' }),
        });
        total.published += r.counts?.published ?? 0;
        total.withdrawn += r.counts?.withdrawn ?? 0;
        total.needs_review += r.counts?.needs_review ?? 0;
        setProgress(`Pasada ${pass}: ${total.published} publicadas · ${total.withdrawn} retiradas · ${total.needs_review} a revisar.`);
        if (!r.scan?.truncated) break;
        if ((r.counts?.published ?? 0) + (r.counts?.withdrawn ?? 0) + (r.counts?.needs_review ?? 0) === 0) break;
      }
      setNotice(`Clasificación terminada: ${total.published} publicadas solas · ${total.withdrawn} retiradas por no encajar · ${total.needs_review} quedan en tu cola.`);
      // La lista muestra las excepciones: el selector debe decir lo mismo (cambiarlo recarga solo).
      if (filter === 'needs_review') refresh('needs_review'); else setFilter('needs_review');
    } catch (err) {
      if ((err as Error).message.includes('Sesión')) onSessionLost();
      setError((err as Error).message);
    } finally { setActivating(false); setProgress(''); }
  }

  async function submit(status: string) {
    if (!detail || !draft) return;
    setSaving(true); setError('');
    try {
      const outcome = await admin<{ version: number }>(`opportunities/${detail.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ editorial_status: status, version_payload: sendable(draft), locale: 'es', reviewed_by: 'admin-web' }),
      });
      setNotice(`Guardado: ${EDITORIAL[status]} · versión ${outcome.version} creada.`);
      setDetail(null);
      refresh(filter);
    } catch (err) { setError((err as Error).message); }
    finally { setSaving(false); }
  }

  // Tres números que cambian una decisión: qué queda por clasificar, qué se puede servir ya y qué
  // se descartó. Los cinco estados históricos no decidían nada (no bajan cuando un anuncio caduca).
  const pending = (counts.draft ?? 0) + (counts.needs_review ?? 0);
  const discarded = counts.withdrawn ?? 0;

  return <section aria-label="Revisión editorial del catálogo cloud">
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    {notice && <div className="toast" role="status"><Check size={16} />{notice}</div>}
    <div className="admin-toolbar" style={{ justifyContent: 'space-between' }}>
      <div className="stat-strip" style={{ margin: 0 }}>
        <span title="Borradores que la máquina aún no ha clasificado más los que esperan tu revisión. Es la cola de trabajo: baja al pulsar «Clasificar y publicar solas»."><strong>{pending}</strong>Pendiente de clasificar</span>
        <span title={servableSource === 'student-surface'
          ? 'Ofertas aprobadas o publicadas que pasan las mismas puertas que la vista de alumna (rol, español, mercado y vigencia): es literalmente lo que ella recibiría ahora.'
          : 'El motor desplegado aún no calcula esta cifra con la vista de alumna; se verá con el próximo despliegue del engine.'}><strong>{servableSource === 'student-surface' && servable !== null ? servable : '—'}</strong>Servible a la alumna</span>
        <span title="Retiradas por la puerta determinista o por ti. No se borran: un PATCH puede devolverlas a revisión."><strong>{discarded}</strong>Descartado</span>
      </div>
      <div className="admin-toolbar" style={{ margin: 0 }}>
        <label htmlFor="review-filter" style={{ minWidth: 200 }}><select id="review-filter" aria-label="Filtrar por estado editorial" value={filter} onChange={e => setFilter(e.target.value as typeof filter)}>
          {FILTERS.map(f => <option key={f} value={f}>{f ? EDITORIAL[f] : 'Todos los estados'}</option>)}
        </select></label>
        <button className="primary" disabled={activating || busy} onClick={() => void autoClassify()} title="Reglas deterministas: perfil, español, mercado, frescura y enlace vivo. Publica lo verificado y retira lo que no encaja; solo lo dudoso llega a tu cola.">
          {activating ? <LoaderCircle size={15} className="spin" /> : <Sparkles size={15} />} Clasificar y publicar solas
        </button>
        <button disabled={busy || activating} onClick={() => refresh()}>{busy ? <LoaderCircle size={15} className="spin" /> : <RefreshCcw size={15} />} Actualizar</button>
      </div>
    </div>
    <p className="muted" style={{ margin: '4px 0 0', fontSize: 12 }}>
      Los tres números no suman el total: en medio quedan las aprobadas o publicadas cuyo anuncio caducó, que se
      recuperan al re-verificarlas. «Clasificar y publicar solas» trabaja por lotes: cada pasada mira hasta 400
      borradores y verifica el enlace de los que caben en la cuota de escrituras.
    </p>
    {progress && <p className="muted" role="status"><LoaderCircle size={14} className="spin" /> {progress}</p>}
    {busy && <p className="muted"><LoaderCircle size={14} className="spin" /> Cargando…</p>}
    {!busy && !items.length ? <div className="empty"><Eye size={32} strokeWidth={1.3} /><h3>Nada que revisar con este filtro.</h3><p>El catálogo del engine llega aquí como borrador literal; sin textos inventados.</p></div> :
      !busy && <div className="job-list">{items.map(item => <article className="job-row" key={item.id}>
        <div className="company-monogram" aria-hidden="true">{(item.company || '??').slice(0, 2).toUpperCase()}</div>
        <div className="job-info">
          <div className="job-company">{item.company} <span>· {item.source}</span></div>
          <button className="job-title" onClick={() => open(item)}>{item.original_title} <ChevronRight size={16} /></button>
          <div className="job-signals">
            <span className={tag(item.editorial_status)}>{EDITORIAL[item.editorial_status]}</span>
            <span className="source-tag">{ACTIVITY[item.opportunity_status]}</span>
            <span className="source-tag">{date(item.created_at)}</span>
          </div>
        </div>
      </article>)}</div>}
    <dialog open={!!detail} aria-label="Revisar oportunidad" style={{ width: 'min(920px, 94vw)' }}>
      {detail && draft && <div className="detail">
        <div className="detail-top"><span className="eyebrow">REVISIÓN EDITORIAL · catálogo cloud{detail.version ? ` · v${detail.version}` : ''}</span>
          <button className="icon-button" aria-label="Cerrar revisión" onClick={() => setDetail(null)}><X size={20} /></button></div>
        <p className="job-company">{detail.job_snapshot.company} · {ACTIVITY[detail.opportunity_status]} · vigencia: {detail.vigencia.activa ? `activa hasta ${date(detail.vigencia.expires_at)}` : 'sin vigencia activa'}
          {detail.verificacion?.last_verified_at && <span className="muted" style={{ fontSize: 12 }}> · verificado: {date(detail.verificacion.last_verified_at)}{detail.verificacion.verified_until ? ` · vigente hasta: ${date(detail.verificacion.verified_until)}` : ''}{detail.verificacion.status_reason ? ` · ${detail.verificacion.status_reason}` : ''}</span>}</p>
        {verification && <p className="muted" style={{ fontSize: 12 }} role="status">{VERDICT[verification.result]} · {verification.reason_code} · vigente hasta: {date(verification.valid_until)} → {ACTIVITY[verification.opportunity_status]}{verification.next_step_enabled ? ' · CTA habilitado' : ' · CTA deshabilitado'}</p>}
        <h2>{draft.headline}</h2>
        <label>Título (headline)<input maxLength={180} value={draft.headline} onChange={e => setDraft({ ...draft, headline: e.target.value })} /></label>
        <label>Rol<em className="muted" style={{ fontSize: 11 }}>Vocabulario canónico</em>
          <select value={ROLES.some(r => r.value === draft.role) ? draft.role : 'uncategorized'} onChange={e => setDraft({ ...draft, role: e.target.value })}>
            {ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select></label>
        <label>Resumen corto<textarea rows={3} maxLength={500} value={draft.short_summary} onChange={e => setDraft({ ...draft, short_summary: e.target.value })} /></label>
        <div className="review-grid">
          <label>Compensación<textarea rows={2} maxLength={200} value={draft.compensation_summary} onChange={e => setDraft({ ...draft, compensation_summary: e.target.value })} /></label>
          <label>Ubicación<textarea rows={2} maxLength={200} value={draft.location_summary} onChange={e => setDraft({ ...draft, location_summary: e.target.value })} /></label>
        </div>
        <label>Por qué puede interesar (una línea por punto)<textarea rows={3} value={(draft.why_it_may_be_interesting ?? []).join('\n')} onChange={e => setDraft({ ...draft, why_it_may_be_interesting: e.target.value.split('\n').map(l => l.trimStart()).filter(Boolean) })} /></label>
        <div className="review-grid">
          <label>Modalidad de candidatura<em className="muted" style={{ fontSize: 11 }}>Publicar exige que no quede «sin determinar»</em>
            <select value={draft.application_type} onChange={e => setDraft({ ...draft, application_type: e.target.value })}>
              {Object.entries(APPLICATION).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select></label>
          <label>Enlace de candidatura<input value={draft.application_url ?? ''} onChange={e => setDraft({ ...draft, application_url: e.target.value || null })} /></label>
        </div>
        {detail.job_snapshot.source_url && <p className="muted" style={{ fontSize: 12 }}>Anuncio original: <a href={detail.job_snapshot.source_url} target="_blank" rel="noopener noreferrer">{detail.job_snapshot.source_url.slice(0, 70)}… <ExternalLink size={12} /></a></p>}
        <div className="detail-actions" style={{ flexWrap: 'wrap' }}>
          <button disabled={verifying} onClick={() => void verify()} title="Un GET acotado a la URL del anuncio: activa solo con contenido corroborante; guardado con evidencia y TTL por fuente"><RefreshCcw size={15} />{verifying ? 'Verificando…' : 'Verificar vigencia'}</button>
          <button disabled={saving} onClick={() => submit('needs_review')}><Send size={14} /> Guardar como a revisar</button>
          <button disabled={saving} onClick={() => submit('draft')}>Guardar borrador</button>
          <button className="primary" disabled={saving} onClick={() => submit('approved')}><Check size={15} /> Aprobar</button>
          <button disabled={saving} onClick={() => submit('published')}>Publicar</button>
          {detail.editorial_status === 'published' && <button disabled={saving} onClick={() => submit('withdrawn')}>Retirar</button>}
        </div>
        <p className="muted" style={{ fontSize: 12 }}>Caracteres por límite: los campos llegan tal cual al engine y sus guardas validan el vocabulario y la vigencia; errores visibles arriba.</p>
      </div>}
    </dialog>
  </section>;
}
