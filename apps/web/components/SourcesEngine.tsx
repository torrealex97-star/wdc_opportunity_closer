'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, LoaderCircle, RefreshCcw, Search } from 'lucide-react';
import { Bars, Kpi, Note, Panel, Rows, Segment, Spark, SpendLine } from './charts';
import { date, dec, int, month, pct, usd } from '../lib/fmt';
import { dayIso, DIMS, sourceInfo } from '../lib/insights';
import { madridDay } from '../lib/madridWeek';
import { REASONS, type SourceControlPayloadLite } from '../lib/sourceControl';
import { BOARD_DAYS, boardRows, DECISION, goodByDay, monthSpend, ORDER, reasonsOf, RULES, type Board, type Decision, type Row } from '../lib/sourceBoard';

// Panel de fuentes: en qué fuente invertir, cuál arreglar y cuál parar. Solo mide y recomienda; los cambios se hacen en la pantalla de cada tipo.
type Tab = 'sources' | 'apify' | 'companies';
const KIND = { pago: 'De pago', gratuitas: 'Gratis', empresas: 'Empresas' } as const;
const ACTION: Record<Row['kind'], { label: string; tab: Tab }> = { pago: { label: 'Gestionar en Búsqueda automática', tab: 'apify' }, gratuitas: { label: 'Gestionar en Fuentes', tab: 'sources' }, empresas: { label: 'Gestionar en Empresas', tab: 'companies' } };
const reason = (why: string) => { const text = REASONS[why]?.label ?? why.replace(/_/g, ' '); return text.charAt(0).toUpperCase() + text.slice(1); };
const ago = (days: number | null) => days === null ? '—' : days === 0 ? 'Hoy' : days === 1 ? 'Ayer' : `Hace ${int(days)} días`;

async function read<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' });
  const body = await response.json().catch(() => ({})) as T & { detail?: string };
  if (!response.ok) throw Object.assign(new Error(body.detail ?? 'No se pudo cargar.'), { status: response.status });
  return body;
}

export default function SourcesEngine({ onSessionLost, go }: { onSessionLost: () => void; go: (tab: Tab) => void }) {
  const [board, setBoard] = useState<Board | null>(null);
  const [control, setControl] = useState<SourceControlPayloadLite | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [days, setDays] = useState(BOARD_DAYS);
  const [kind, setKind] = useState('');
  const [market, setMarket] = useState('');
  const [role, setRole] = useState('');
  const [text, setText] = useState('');
  const [decision, setDecision] = useState<Decision | ''>('');
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    setBusy(true); setErrors([]);
    const fail = (e: Error & { status?: number }) => { if (e.status === 401 || e.status === 403) onSessionLost(); setErrors(old => [...new Set([...old, e.message])]); };
    void Promise.all([read<Board>('/api/admin/source-board').then(setBoard).catch(fail), read<SourceControlPayloadLite>('/api/admin/source-control').then(setControl).catch(fail)]).finally(() => setBusy(false));
  }, [onSessionLost]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [open]);

  const filtered = Boolean(market || role);
  const now = useMemo(() => board ? new Date(board.generated_at) : new Date(), [board]);
  const empty = useMemo<Board>(() => ({ generated_at: '', groups: null, runs: null, queries: null, spend: null, cap_usd: 0, truncated: false }), []);
  const all = useMemo(() => !board && !control ? [] : boardRows(board ?? empty, control?.items ?? null, days, { m: market, r: role }, source => sourceInfo(source).name, source => sourceInfo(source).paid), [board, control, empty, days, market, role]);
  const rows = useMemo(() => { const find = text.trim().toLocaleLowerCase('es'); return all.filter(row => (!kind || row.kind === kind) && (!find || row.name.toLocaleLowerCase('es').includes(find))); }, [all, kind, text]);
  const tally = (value: Decision) => rows.filter(row => row.decision === value).length;
  // Las que nunca han recogido no estorban: están a un toque, en «Sin estrenar».
  const shown = rows.filter(row => decision ? row.decision === decision : row.decision !== 'nueva');
  const group = all.find(row => row.source === picked) ?? shown[0] ?? null;
  const names = new Set(rows.map(row => row.source));
  const groups = (board?.groups ?? []).filter(g => names.has(g.s) && g.a < days && (!market || g.m === market) && (!role || g.r === role));

  const dated = rows.filter(row => !row.snapshot), known = Boolean(board?.groups);
  const total = (pick: (row: Row) => number | null) => dated.reduce((n, row) => n + (pick(row) ?? 0), 0);
  const good = total(row => row.good), seen = total(row => row.seen), spent = total(row => row.spend), runs = total(row => row.runs), failed = total(row => row.failed), quota = total(row => row.quota);
  const money = !filtered && Boolean(board?.spend);
  const giving = rows.filter(row => row.snapshot ? (row.good ?? 0) > 0 : row.lastGood !== null && row.lastGood < 7).length, opened = rows.filter(row => row.decision !== 'nueva').length;
  const wait = busy && !board ? '…' : '—';
  const day = (n: number) => date(dayIso(n, now), 'Europe/Madrid');
  const daily = (values: number[]) => values.map((n, i) => ({ short: day(values.length - 1 - i), tip: `${day(values.length - 1 - i)}: ${n} buenas`, values: [n] }));
  const purse = board ? monthSpend(board.spend, madridDay(now)) : null;
  const value = rows.filter(row => row.perDollar !== null).sort((a, b) => (b.perDollar ?? 0) - (a.perDollar ?? 0));
  const wasted = rows.filter(row => (row.spend ?? 0) > 0 && row.good === 0);
  const queries = (board?.queries ?? []).filter(query => query.s === group?.source).sort((a, b) => b.fresh - a.fresh).slice(0, 8);
  const pick = (source: string) => { setPicked(source); setOpen(true); };

  return <section aria-label="Panel de fuentes" className="pn" data-testid="sources-engine">
    <div className="pn-bar"><h1>Panel de fuentes</h1>
      <Segment label="Periodo" options={[[7, '7 días'], [30, '30 días']]} value={days} onChange={setDays} />
      <div className="pn-filters">
        <select aria-label="Tipo de fuente" className={kind ? 'is-on' : undefined} value={kind} onChange={e => setKind(e.target.value)}><option value="">Gratis y de pago</option>{Object.entries(KIND).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select aria-label="Mercado" className={market ? 'is-on' : undefined} value={market} onChange={e => setMarket(e.target.value)}><option value="">Mercado</option>{DIMS.m.options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select aria-label="Puesto" className={role ? 'is-on' : undefined} value={role} onChange={e => setRole(e.target.value)}><option value="">Puesto</option>{DIMS.r.options.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <label className="so-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Buscar fuente" placeholder="Buscar fuente" value={text} onChange={e => setText(e.target.value)} /></label>
        {(kind || filtered || text) && <button type="button" className="pn-clear" onClick={() => { setKind(''); setMarket(''); setRole(''); setText(''); }}>Quitar filtros</button>}</div>
      <button type="button" className="pn-refresh" disabled={busy} aria-label="Actualizar" title="Actualizar" onClick={load}>{busy ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
    {errors.map(error => <div key={error} className="alert error" role="alert"><span>{error}</span><button type="button" onClick={load}>Reintentar</button></div>)}
    {board?.truncated && <p className="pn-hint" role="status">Hay más datos de los que se pueden leer de una vez: las cifras son un mínimo.</p>}
    <div className="pn-detail-split">
      <div>
        <div className="pn-kpis is-five">
          <Kpi testId="engine-good" label="Ofertas buenas" value={known ? int(good) : wait} sub={known ? `de ${int(seen)} recogidas` : busy ? 'Leyendo…' : 'No se pudo leer'} series={goodByDay(groups, days)} />
          <Kpi testId="engine-hit" label="Aciertos" value={known && seen ? pct(good / seen * 100) : wait} sub="de lo recogido sirve" />
          <Kpi testId="engine-cost" label="Coste por buena" value={money && good && spent ? dec(spent / good, 2) : wait} of={money && good && spent ? 'US$' : undefined} sub={filtered ? 'El gasto no se separa así' : money ? `Gasto: ${usd(spent)}` : busy ? 'Leyendo…' : 'No se pudo leer el gasto'} />
          <Kpi testId="engine-fails" label="Búsquedas que fallan" value={board?.runs ? int(failed) : wait} of={board?.runs ? `de ${int(runs)}` : undefined} sub={!board?.runs ? busy ? 'Leyendo…' : 'No se pudo leer' : quota ? `${int(quota)} por falta de saldo` : failed ? 'Ninguna por falta de saldo' : 'Todas terminaron bien'} />
          <Kpi testId="engine-giving" label="Dando buenas" value={known && control ? int(giving) : wait} of={known && control ? `de ${int(opened)}` : undefined} sub="en los últimos 7 días" />
        </div>
        <div className="pn-charts">
          <Panel title="Qué compra 1 US$" legend={<span className="pn-sub">ofertas buenas</span>} testId="engine-value">
            {filtered ? <Note>El gasto se anota por fuente: quita mercado y puesto para verlo</Note> : <>
              <Rows rows={value.slice(0, 7).map(row => ({ key: row.source, label: row.name, value: Math.round(row.perDollar ?? 0) }))} picked={group?.source} onPick={pick} empty={busy ? 'Leyendo…' : money ? 'Sin gasto con resultado en este periodo' : 'No se pudo leer el gasto'} />
              {wasted.length > 0 && <p className="pn-sub so-wasted"><strong>{usd(wasted.reduce((n, row) => n + (row.spend ?? 0), 0))} sin ninguna buena:</strong> {wasted.map(row => row.name).join(', ')}</p>}</>}</Panel>
          <Panel title={`Gasto de ${month(madridDay(now)).replace(/\s.*$/, '')}`} testId="engine-spend">{purse && board ? <SpendLine {...purse} cap={board.cap_usd} /> : <Note>{busy ? 'Leyendo…' : 'No se pudo leer el gasto'}</Note>}</Panel>
          <Panel title="Por qué se descartan" testId="engine-reasons">{known ? <Rows rows={reasonsOf(groups).slice(0, 5).map(row => ({ key: row.why, label: reason(row.why), value: row.n }))} empty="Nada descartado con estos filtros" /> : <Note>{busy ? 'Leyendo…' : 'No se pudo leer'}</Note>}</Panel>
        </div>
        <div className="pn-compare"><Segment label="Decisión" options={[['', `Todas ${rows.length - tally('nueva')}`], ...ORDER.filter(id => tally(id)).map(id => [id, `${DECISION[id]} ${tally(id)}`] as [Decision, string])] as Array<[Decision | '', string]>} value={decision} onChange={next => { setDecision(next); setPicked(''); }} /></div>
        <div className="pn-table"><table data-testid="engine-table">
          <caption className="sr-only">Fuentes con sus ofertas buenas, coste y decisión recomendada</caption>
          <thead><tr><th scope="col">Fuente</th><th scope="col" className="is-left">Buenas de recogidas</th><th scope="col" className="is-left is-extra">Tendencia</th><th scope="col" className="is-extra">Vivas</th><th scope="col" className="is-extra">Última buena</th><th scope="col" className="is-extra">US$ por buena</th><th scope="col" className="is-left">Decisión</th></tr></thead>
          <tbody>{shown.map(row => <tr key={row.source} data-source={row.source} className={group?.source === row.source ? 'is-on' : undefined} onClick={() => pick(row.source)}>
            <th scope="row"><button type="button" aria-pressed={group?.source === row.source}>{row.name}</button><small>{KIND[row.kind]}{row.snapshot ? ' · catálogo de hoy' : ''}</small></th>
            <td className="is-left"><span className="so-hit"><span className="pn-track" aria-hidden="true"><i style={{ width: `${row.seen && row.good ? row.good / row.seen * 100 : 0}%` }} /></span><span><b>{int(row.good)}</b> <span className="pn-sub">de {int(row.seen)}</span></span></span></td>
            <td className="is-left is-extra">{row.trend.some(Boolean) ? <Spark values={row.trend} /> : '—'}</td>
            <td className="is-extra">{int(row.live)}</td><td className="is-extra">{ago(row.lastGood)}</td>
            <td className="is-extra">{row.perGood !== null ? dec(row.perGood, 2) : row.kind !== 'pago' && !row.spend ? 'Gratis' : '—'}</td>
            <td className="is-left"><span className={`so-pill is-${row.decision}`}>{DECISION[row.decision]}</span></td></tr>)}
            {!shown.length && <tr className="is-label"><td colSpan={7}><Note>{busy ? 'Leyendo…' : errors.length ? 'No se pudo leer' : 'Ninguna fuente con estos filtros'}</Note></td></tr>}</tbody></table></div>
        <p className="pn-sub so-rule">La decisión mira siempre los últimos {BOARD_DAYS} días. Una fuente de pago no se propone parar con menos de {int(RULES.toStop)} recogidas. Solo recomienda: nada cambia hasta que lo decidas tú.</p>
      </div>
      <aside className={open ? 'pn-detail is-open' : 'pn-detail'} aria-label="Detalle de la fuente" data-testid="engine-detail">{group && <>
        <div className="pn-detail-head"><button type="button" className="pn-back" onClick={() => setOpen(false)}><ArrowLeft size={18} aria-hidden="true" /> Volver</button>
          <h2>{group.name}</h2><span className={`so-pill is-${group.decision}`}>{DECISION[group.decision]}</span><p>{group.because}</p></div>
        {group.item && !group.item.done && <section><h3>Siguiente paso</h3><p className="so-text">{group.item.next}</p>{group.item.cause !== group.because && <p className="pn-sub">{group.item.cause}</p>}</section>}
        {!group.snapshot && <section><h3>Buenas por día</h3>{group.trend.some(Boolean) ? <Bars rows={daily(group.trend)} label={`Ofertas buenas por día de ${group.name}`} height={96} ticks={4} empty="" /> : <Note>Ninguna en este periodo</Note>}</section>}
        {group.reasons.length > 0 && <section><h3>Por qué se descartan</h3><Rows rows={group.reasons.slice(0, 5).map(row => ({ key: row.why, label: reason(row.why), value: row.n }))} /></section>}
        {group.runs > 0 && <section><h3>Sus búsquedas</h3><p className="so-text"><b>{int(group.runs - group.failed)}</b> de {int(group.runs)} terminaron bien{group.quota ? `; ${int(group.quota)} no arrancaron por falta de saldo` : ''}.</p>
          {queries.length > 0 && <><h3 className="so-sub">Ofertas nuevas por búsqueda</h3><Rows rows={queries.map(query => ({ key: query.q, label: `${query.q} (${query.runs})`, value: query.fresh }))} empty="Ninguna trajo ofertas nuevas" /><p className="pn-sub">Últimos {BOARD_DAYS} días. Entre paréntesis, las veces que se lanzó.</p></>}</section>}
        <div className="pn-detail-foot"><button type="button" className="primary" onClick={() => go(ACTION[group.kind].tab)}>{ACTION[group.kind].label}</button></div>
      </>}</aside>
    </div>
  </section>;
}
