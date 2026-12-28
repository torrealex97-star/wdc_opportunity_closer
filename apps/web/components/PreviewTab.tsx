'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { CircleCheck, ExternalLink, FileDown, LoaderCircle, RefreshCcw } from 'lucide-react';
import { download, toCsv } from '../lib/csv';
import { int } from '../lib/fmt';
import type { PreviewBoard, PreviewProfile } from '../lib/preview';
import { ROLE_OPTIONS, type RoleFamily } from '../lib/vocabulary';
import { displayTitle, payText } from '../lib/offerText';
import CatalogTab from './CatalogTab';
import OfferBrief from './OfferBrief';
import { OfferCard, type Offer } from './OfferCard';
import { Fold, Kpi, Note, Rows, Segment } from './charts';

// Probar ofertas: eliges un perfil inventado y ves lo que vería esa alumna, y por qué no ve el resto.
const START: PreviewProfile = { roles: ['closer'], english: false, city: '', market: 'any', modality: 'any', days: 10 };
const ROLE_SHORT: Partial<Record<RoleFamily, string>> = { setter: 'Setter', management: 'Mando comercial' };
const STEP = 12;
const age = (iso: string | null) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86_400_000)) : null; };
const ago = (iso: string | null) => { const n = age(iso); return n === null ? 'Sin fecha' : n === 0 ? 'Hoy' : n === 1 ? 'Ayer' : `Hace ${n} días`; };
const noPay = (pay: string) => payText(pay) === null;

export default function PreviewTab({ onSessionLost }: { onSessionLost: () => void }) {
  const [profile, setProfile] = useState(START), [city, setCity] = useState('');
  const [data, setData] = useState<PreviewBoard | null>(null);
  const [error, setError] = useState(''), [busy, setBusy] = useState(true);
  const [reason, setReason] = useState(''), [limit, setLimit] = useState(STEP), [read, setRead] = useState('');
  const turn = useRef(0);
  const load = useCallback(async (p: PreviewProfile, fresh: boolean) => {
    const mine = ++turn.current; setBusy(true);
    const query = new URLSearchParams({ roles: p.roles.join(','), english: p.english ? '1' : '0', city: p.city, market: p.market, modality: p.modality, days: String(p.days), ...(fresh ? { fresh: '1' } : {}) });
    try {
      const response = await fetch(`/api/admin/preview?${query}`, { cache: 'no-store' }), body = await response.json().catch(() => ({})) as PreviewBoard & { detail?: string };
      if (response.status === 401 || response.status === 403) onSessionLost();
      if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'No se pudieron leer las ofertas publicadas.');
      if (mine === turn.current) { setData(body); setError(''); }
    } catch (e) { if (mine === turn.current) { setData(null); setError((e as Error).message); } } finally { if (mine === turn.current) setBusy(false); }
  }, [onSessionLost]);
  const first = useRef(true);
  useEffect(() => { const fresh = first.current; first.current = false; void load(profile, fresh); }, [profile, load]);
  // La ciudad espera a que se deje de escribir.
  useEffect(() => { if (city.trim() === profile.city) return; const timer = setTimeout(() => setProfile(p => ({ ...p, city: city.trim() })), 500); return () => clearTimeout(timer); }, [city, profile.city]);
  const change = (part: Partial<PreviewProfile>) => { setProfile(p => ({ ...p, ...part })); setLimit(STEP); };
  const role = (value: RoleFamily) => change({ roles: profile.roles.includes(value) ? profile.roles.filter(r => r !== value) : [...profile.roles, value] });

  const seen = data?.seen ?? [], picked = data?.hidden.find(row => row.reason === reason) ?? null, wait = busy && !data ? '…' : '—';
  const hidden = data ? data.total - seen.length : 0, paid = seen.filter(o => !noPay(o.compensation)).length, fresh = seen.filter(o => { const n = age(o.published_at); return n !== null && n < 7; }).length;
  const exportCsv = () => download(`vista-alumna-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(seen, [{ header: 'Título', value: r => displayTitle(r.original_title, 'Puesto no indicado') }, { header: 'Empresa', value: r => r.company }, { header: 'Encaje', value: r => r.score }, { header: 'Compensación', value: r => payText(r.compensation) ?? 'No publicado' }, { header: 'Ubicación', value: r => r.location }, { header: 'Modalidad', value: r => r.modality }, { header: 'Publicada', value: r => r.published_at }, { header: 'Enlace', value: r => r.source_url }]));

  return <>
    <section aria-label="Probar ofertas" className="pn sa pv" data-testid="preview">
      <div className="pn-bar"><h1>Probar ofertas</h1>
        <button type="button" className="pn-clear" disabled={!seen.length} onClick={exportCsv}><FileDown size={15} aria-hidden="true" /> Exportar CSV</button>
        <button type="button" className="pn-refresh" disabled={busy} aria-label="Actualizar ofertas" title="Actualizar ofertas" onClick={() => void load(profile, true)}>{busy ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
      {error && <div className="alert error" role="alert"><span>{error}</span><button type="button" onClick={() => void load(profile, true)}>Reintentar</button></div>}
      {data && !data.engine && <p className="pn-hint" role="status">El motor propio no responde: aquí faltan sus ofertas, y a la alumna también.</p>}
      <div className="pn-split">
        <aside className="pn-side" aria-label="Perfil de prueba">
          <form className="pv-form" onSubmit={e => e.preventDefault()}>
            <h2>Una alumna que…</h2>
            <fieldset><legend>Busca</legend><div className="training-chips">{ROLE_OPTIONS.map(option => <button type="button" key={option.value} aria-pressed={profile.roles.includes(option.value)} onClick={() => role(option.value)}>{ROLE_SHORT[option.value] ?? option.label}</button>)}</div>
              {!profile.roles.length && <p className="pn-sub">Sin puesto elegido, ve todos.</p>}</fieldset>
            <fieldset><legend>Habla</legend><Segment label="Idioma" options={[['es', 'Español'], ['en', 'Y también inglés']]} value={profile.english ? 'en' : 'es'} onChange={value => change({ english: value === 'en' })} /></fieldset>
            <label htmlFor="pv-city">Vive en<input id="pv-city" value={city} maxLength={80} placeholder="Ciudad (opcional)" onChange={e => setCity(e.target.value)} /></label>
            <label htmlFor="pv-market">Quiere trabajar en<select id="pv-market" value={profile.market} onChange={e => change({ market: e.target.value as PreviewProfile['market'] })}><option value="any">Cualquier mercado</option><option value="ES">España</option><option value="LATAM">Latinoamérica</option><option value="US">En dólares</option></select></label>
            <label htmlFor="pv-modality">Modalidad<select id="pv-modality" value={profile.modality} onChange={e => change({ modality: e.target.value as PreviewProfile['modality'] })}><option value="any">Le da igual</option><option value="remote">Remoto</option><option value="hybrid">Híbrido</option><option value="onsite">Presencial</option></select></label>
            <label htmlFor="pv-days">Publicadas en<select id="pv-days" value={profile.days} onChange={e => change({ days: Number(e.target.value) })}><option value={10}>Los últimos 10 días</option><option value={7}>Los últimos 7 días</option><option value={3}>Los últimos 3 días</option><option value={1}>Las últimas 24 horas</option></select></label>
          </form>
        </aside>
        <div className="pv-main">
          <div className="pn-kpis is-four">
            <Kpi testId="pv-seen" label="Vería" value={data ? int(seen.length) : wait} of={data ? `de ${int(data.total)}` : undefined} sub="ofertas publicadas" />
            <Kpi testId="pv-fresh" label="De esta semana" value={data ? int(fresh) : wait} sub="publicadas hace menos de 7 días" />
            <Kpi testId="pv-paid" label="Dicen el sueldo" value={data ? int(paid) : wait} sub="con importe en el anuncio" />
            <Kpi testId="pv-hidden" label="No vería" value={data ? int(hidden) : wait} sub={data?.hidden[0] ? `sobre todo: ${data.hidden[0].label.toLowerCase()}` : 'nada oculto'} />
          </div>
          <section className="pv-why" aria-label="Por qué no ve el resto"><h2>Por qué no ve el resto</h2>
            {data && (hidden ? <Rows rows={data.hidden.map(row => ({ key: row.reason, label: row.label, value: row.total }))} picked={reason} onPick={key => setReason(old => old === key ? '' : key)} /> : <Note>Vería todo lo publicado.</Note>)}
            {data && hidden > 0 && <p className="pn-sub">Toca un motivo para ver sus ofertas. Cada una cuenta una vez, por el primero que la frena.</p>}</section>
          <div className="pv-list" data-testid="pv-list">
            <h2 className="pv-title">{picked ? picked.label : 'Lo que vería, tal cual'}{picked && <button type="button" className="link-button" onClick={() => setReason('')}>Volver a lo que vería</button>}</h2>
            {picked ? <><ul className="pv-hidden">{picked.sample.map(o => <li key={o.id}><a href={o.url} target="_blank" rel="noopener noreferrer"><OfferBrief title={o.title} company={o.company} location={o.location} modality={o.modality} pay={o.pay} when={ago(o.published_at)} text={o.text} aside={<ExternalLink size={16} aria-label="Ver anuncio" />} /></a></li>)}</ul>
              {picked.total > picked.sample.length && <Note>Se enseñan {int(picked.sample.length)} de {int(picked.total)}.</Note>}</>
              : data && !seen.length ? <Note>Con este perfil no vería ninguna oferta. Mira arriba qué se lo impide.</Note>
              : <><div className="opportunity-grid">{seen.slice(0, limit).map(o => <OfferCard key={o.id} offer={o as unknown as Offer} openLabel={read === o.id ? 'Recoger' : 'Leer más'} onOpen={() => setRead(old => old === o.id ? '' : o.id)}>
                <p className={read === o.id ? 'pv-text is-open' : 'pv-text'}>{o.description}</p>
                {o.reasons.length > 0 && <p className="pv-fit"><CircleCheck size={15} aria-hidden="true" />{o.reasons.join(' · ')}</p>}</OfferCard>)}</div>
                {seen.length > limit && <button type="button" className="pv-more" onClick={() => setLimit(n => n + STEP)}>Ver {int(Math.min(STEP, seen.length - limit))} más</button>}</>}
          </div>
        </div>
      </div>
    </section>
    <div className="sf-extra"><Fold title="Catálogo completo del motor" sub="Todo lo recogido, borradores incluidos, con filtros y descarga"><CatalogTab onSessionLost={onSessionLost} /></Fold></div>
  </>;
}
