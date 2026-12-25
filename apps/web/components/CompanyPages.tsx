'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpRight, LoaderCircle, RefreshCcw, Search } from 'lucide-react';
import { COMPANY_DAYS, inCompanyView, sortCompanies, type CompanySort, type CompanyView, type Hiring, type Watched } from '../lib/companyBoard';
import { COMPANY_KIND_LABEL, linkedinSearch } from '../lib/companyWatchlist';
import { dateTime, int, pct } from '../lib/fmt';
import { DIMS, sourceInfo } from '../lib/insights';
import { ROLE_LABELS } from '../lib/vocabulary';
import { Kpi, Note, Rows, Segment, Spark } from './charts';

// Empresas: a quién vigilar. Se ordenan por lo que de verdad publican, venga del portal que venga.
type Payload = { companies: Watched[]; hiring: Hiring[] | null; truncated?: boolean; apps_error?: boolean; detail?: string };
type Review = { note: string; sample: Array<{ title: string; url: string }> };
const PAGE = 25;
const VIEWS: Array<[CompanyView, string]> = [['abiertas', 'Con oferta abierta'], ['repiten', 'Repiten'], ['vigiladas', 'Vigiladas'], ['', 'Todas']];
const ago = (days: number | null) => days === null ? '—' : days === 0 ? 'Hoy' : days === 1 ? 'Ayer' : `Hace ${int(days)} días`;
const reviewed = (company: Watched) => company.last_review ? dateTime(company.last_review, 'Europe/Madrid') : company.review_unknown ? 'No se pudo leer' : 'Todavía no';

async function call<T>(init?: RequestInit): Promise<T> {
  const response = await fetch('/api/admin/companies', { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...init });
  const body = await response.json().catch(() => ({})) as T & { detail?: string };
  if (!response.ok) throw Object.assign(new Error(typeof body.detail === 'string' ? body.detail : 'La operación falló.'), { status: response.status });
  return body;
}

export default function CompanyPages({ owner, onSessionLost }: { owner: boolean; onSessionLost: () => void }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>('load');
  const [reviews, setReviews] = useState<Record<string, Review>>({});
  const [view, setView] = useState<CompanyView>('abiertas');
  const [sort, setSort] = useState<CompanySort>('buenas');
  const [role, setRole] = useState('');
  const [market, setMarket] = useState('');
  const [text, setText] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState(false);

  const fail = useCallback((e: Error & { status?: number }) => { if (e.status === 401 || (e.status === 403 && e.message.includes('Sesión'))) onSessionLost(); setError(e.message); }, [onSessionLost]);
  const load = useCallback(() => { setBusy('load'); setError(''); call<Payload>().then(setData).catch(fail).finally(() => setBusy(null)); }, [fail]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [open]);
  async function review(company: Watched) {
    setBusy(company.code); setError('');
    try { const result = await call<Review>({ method: 'POST', body: JSON.stringify({ action: 'review', code: company.code }) }); setReviews(old => ({ ...old, [company.code]: result })); setData(await call<Payload>()); }
    catch (e) { fail(e as Error); } finally { setBusy(null); }
  }

  const rows = useMemo(() => { const find = text.trim().toLocaleLowerCase('es'); return (data?.hiring ?? []).filter(row => (!role || row.roles.includes(role)) && (!market || row.markets.includes(market)) && (!find || row.name.toLocaleLowerCase('es').includes(find))); }, [data, role, market, text]);
  const shown = useMemo(() => sortCompanies(rows.filter(row => inCompanyView(row, view)), sort), [rows, view, sort]);
  const count = (id: CompanyView) => rows.filter(row => inCompanyView(row, id)).length;
  const row = shown.find(item => item.key === picked) ?? shown[0], watch = row?.watch ?? null, result = watch ? reviews[watch.code] : undefined;
  const ready = Boolean(data?.hiring), loading = busy === 'load', wait = loading && !data ? '…' : '—', apps = ready && !data?.apps_error;
  const sum = (pick: (row: Hiring) => number | null) => rows.reduce((n, item) => n + (pick(item) ?? 0), 0), sent = sum(item => item.sent), replied = sum(item => item.replied);
  const reset = () => { setLimit(PAGE); setPicked(''); };

  return <section aria-label="Empresas" className="pn sa" data-testid="company-pages">
    <div className="pn-bar"><h1>Empresas</h1>
      <div className="pn-filters is-pairs">
        <select aria-label="Ordenar por" value={sort} onChange={e => { setSort(e.target.value as CompanySort); reset(); }}><option value="buenas">Más puestos</option><option value="reciente">Más recientes</option><option value="candidaturas">Más candidaturas</option></select>
        <select aria-label="Puesto" className={role ? 'is-on' : undefined} value={role} onChange={e => { setRole(e.target.value); reset(); }}><option value="">Puesto</option>{Object.entries(ROLE_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select aria-label="Mercado" className={market ? 'is-on' : undefined} value={market} onChange={e => { setMarket(e.target.value); reset(); }}><option value="">Mercado</option>{DIMS.m.options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <label className="so-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Buscar empresa" placeholder="Buscar empresa" value={text} onChange={e => { setText(e.target.value); reset(); }} /></label></div>
      <button type="button" className="pn-refresh" disabled={busy !== null} aria-label="Actualizar empresas" title="Actualizar empresas" onClick={load}>{loading ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
    {error && <div className="alert error" role="alert"><span>{error}</span><button type="button" onClick={load}>Reintentar</button></div>}
    {data?.detail && <p className="pn-hint" role="status">{data.detail}</p>}
    <div className="pn-detail-split">
      <div>
        <div className="pn-kpis is-four">
          <Kpi testId="company-open" label="Con oferta abierta" value={ready ? int(count('abiertas')) : wait} sub={ready ? 'empresas ahora mismo' : loading ? 'Leyendo…' : 'No se pudo leer'} />
          <Kpi testId="company-repeat" label="Repiten" value={ready ? int(count('repiten')) : wait} of={ready ? `de ${int(rows.filter(item => item.good > 0).length)}` : undefined} sub={`más de un puesto en ${COMPANY_DAYS} días`} />
          <Kpi testId="company-sent" label="Candidaturas" value={apps ? int(sent) : wait} sub={apps ? `enviadas a ${int(rows.filter(item => item.sent).length)} empresas` : loading ? 'Leyendo…' : 'No se pudo leer'} />
          <Kpi testId="company-replied" label="Responden" value={apps && sent ? pct(replied / sent * 100) : wait} sub={apps ? sent ? `${int(replied)} de ${int(sent)} candidaturas` : 'Aún no hay candidaturas' : loading ? 'Leyendo…' : 'No se pudo leer'} />
        </div>
        <div className="pn-compare"><Segment label="Ver" options={VIEWS.map(([id, label]) => [id, ready ? `${label} ${int(count(id))}` : label] as [CompanyView, string])} value={view} onChange={next => { setView(next); reset(); }} /></div>
        <div className="pn-table"><table data-testid="company-table">
          <caption className="sr-only">Empresas con sus puestos buenos, los abiertos ahora, su última oferta y las respuestas a las alumnas</caption>
          <thead><tr><th scope="col">Empresa</th><th scope="col">Puestos buenos</th><th scope="col">Abiertos</th><th scope="col" className="is-left is-extra">{COMPANY_DAYS} días</th><th scope="col" className="is-left is-extra">Última oferta</th><th scope="col" className="is-extra">Respuestas</th></tr></thead>
          <tbody>{shown.slice(0, limit).map(item => <tr key={item.key} data-company={item.key} className={row?.key === item.key ? 'is-on' : undefined} onClick={() => { setPicked(item.key); setOpen(true); }}>
            <th scope="row"><button type="button" aria-pressed={row?.key === item.key}>{item.name}</button><small>{[item.watch ? 'Vigilada' : '', item.roles.slice(0, 2).map(id => (ROLE_LABELS as Record<string, string>)[id] ?? id).join(', ')].filter(Boolean).join(' · ') || 'Sin perfil claro'}</small></th>
            <td><b>{int(item.good)}</b></td><td>{int(item.live)}</td>
            <td className="is-left is-extra">{item.trend.some(Boolean) ? <Spark values={item.trend} /> : '—'}</td><td className="is-left is-extra">{ago(item.last)}</td>
            <td className="is-extra">{item.sent === null ? '—' : item.sent ? <><b>{int(item.replied)}</b> <span className="pn-sub">de {int(item.sent)}</span></> : <span className="pn-sub">Nadie ha aplicado</span>}</td></tr>)}
            {!shown.length && <tr className="is-label"><td colSpan={6}><Note>{loading ? 'Leyendo…' : !ready ? 'No se pudieron leer las ofertas de las empresas' : 'Ninguna empresa con estos filtros'}</Note></td></tr>}</tbody></table></div>
        {shown.length > limit && <div className="sf-more"><button type="button" onClick={() => setLimit(limit + PAGE)}>Ver {int(Math.min(PAGE, shown.length - limit))} empresas más</button><span className="pn-sub">{int(limit)} de {int(shown.length)}</span></div>}
        <p className="pn-sub so-rule">El mismo puesto en varios portales cuenta una sola vez. No salen los anuncios sin empresa o con empresa confidencial.</p>
      </div>
      <aside className={open ? 'pn-detail is-open' : 'pn-detail'} aria-label="Detalle de la empresa" data-testid="company-detail">{row && <>
        <div className="pn-detail-head"><button type="button" className="pn-back" onClick={() => setOpen(false)}><ArrowLeft size={18} aria-hidden="true" /> Volver</button>
          <h2>{row.name}</h2><p>{row.good ? `${int(row.good)} ${row.good === 1 ? 'puesto bueno' : 'puestos buenos'} en ${COMPANY_DAYS} días.` : `Ningún puesto bueno en ${COMPANY_DAYS} días.`}{row.sent ? ` ${int(row.sent)} ${row.sent === 1 ? 'candidatura enviada' : 'candidaturas enviadas'} y ${int(row.replied)} con respuesta.` : row.sent === 0 && row.live ? ' Nadie ha aplicado todavía.' : ''}</p></div>
        <section><h3>Abiertos ahora</h3>{row.open.length ? <ul className="sa-recent">{row.open.map(job => <li key={job.url}><a href={job.url} target="_blank" rel="noopener noreferrer">{job.title} <ArrowUpRight size={13} aria-hidden="true" /></a></li>)}</ul> : <Note>Ninguno</Note>}{row.live > row.open.length && <p className="pn-sub">Y {int(row.live - row.open.length)} más.</p>}</section>
        {row.sources.length > 0 && <section><h3>Dónde publica</h3><Rows rows={row.sources.slice(0, 5).map(item => ({ key: item.source, label: sourceInfo(item.source).name, value: item.n }))} /></section>}
        {watch && <section><h3>Vigilancia</h3><p className="so-text">{COMPANY_KIND_LABEL[watch.kind]}{watch.kind === 'ats' ? watch.live === null ? '. Sin datos del motor.' : `. ${int(watch.live)} anuncios en su página.` : '.'}</p>
          {watch.kind !== 'linkedin' && <p className="pn-sub" data-testid={`company-review-${watch.code}`}>Última revisión: {reviewed(watch)}</p>}
          {result && <p className="so-text" role="status" data-testid="company-result">{result.note}{result.sample.length > 0 && ` ${result.sample.slice(0, 2).map(job => job.title).join(' · ')}`}</p>}</section>}
        <div className="pn-detail-foot sa-foot">
          {watch && owner && watch.kind === 'careers' && watch.url && <button type="button" className="primary" disabled={busy !== null} onClick={() => void review(watch)}>{busy === watch.code && <LoaderCircle size={14} className="spin" />} Revisar ahora</button>}
          <a className="sa-link" href={linkedinSearch(row.name)} target="_blank" rel="noopener noreferrer">Buscar sus ofertas en LinkedIn <ArrowUpRight size={14} aria-hidden="true" /></a></div>
      </>}</aside>
    </div>
  </section>;
}
