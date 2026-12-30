'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronRight, LoaderCircle, RefreshCcw } from 'lucide-react';
import { Bars, Change, DimFilters, Gauge, Kpi, Legend, Meter, Note, Panel, Rows, Segment, toggle } from './charts';
import { date, int, pct as fmtPct, usd } from '../lib/fmt';
import { countBy, daily, dayIso, dimLabel, hasFilters, inPeriod, matches, outcome, people, sourceInfo, weekly, type DimKey, type Filters, type Insights } from '../lib/insights';
import { studentQuery, type StudentQuery } from '../lib/studentQuery';
import { summarizeFreeSources } from '../lib/platformHealth';

// Resumen: «¿vamos a llegar y qué toco ahora?». Seis cifras con su cambio, lo que espera a una persona y los gráficos
// que lo explican. Los filtros recalculan todo en el navegador (`lib/insights`), sin volver a consultar. El motor parado
// se avisa UNA vez, en la franja común del panel (`EngineAlertBanner`): aquí solo queda «—» donde falta el dato.
export const TARGET_CLOSERS_ES = 20;
// Solo lo que esta pantalla lee: la tabla por fuente y el reparto del catálogo viven en Fuentes.
type Overview = { external?: { pending: number; counts?: Record<string, number> | null }; engine: Record<string, unknown> | null; free_sources?: unknown; sources: Array<{ code: string; name: string; run_status: string | null }> };
type Student = { items: Array<{ id: string }> };
type Go = (tab: 'inbox' | 'apify' | 'review' | 'sources' | 'apis' | 'students') => void;

const SEARCH = '/api/backend/opportunities/search';

async function get<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const fail = data as { detail?: string; engine_down?: boolean };
    const error = new Error(typeof fail.detail === 'string' ? fail.detail : 'La consulta falló.');
    // Un fallo del motor se cuenta UNA vez: en el aviso con su causa. Repetirlo como error suelto hacía que el
    // resumen pareciera roto por dos sitios y escondía si había además un problema real de otra sección.
    (error as Error & { engine?: boolean }).engine = fail.engine_down === true;
    throw error;
  }
  return data as T;
}
// El titular cuenta con la MISMA definición que la vista de alumna (`lib/studentQuery`): sin perfiles extra
// (AE, SDR, mando) y con las bilingües incluidas.
const search = (role: StudentQuery['role']) => get<Student>(SEARCH, { method: 'POST', body: JSON.stringify(studentQuery({ role, market: 'ES', days: 10 })) });

// Objetivo del día y dinero del mes: lo que decide si hay que tocar algo en APIs. Dos lecturas independientes; si una
// falla, esa cifra es «—» con su causa, nunca 0 (y el resto del resumen sigue igual).
type Money = { qualified: number | null; target: number | null; gap: number | null; spent: number | null; cap: number | null; why: string };
async function readMoney(): Promise<Money> {
  const [wf, sp] = await Promise.all([
    get<{ state: { qualified_today: number | null; gap: number | null; target: { target: number } } }>('/api/admin/waterfall').catch((e: Error) => e),
    get<{ spent_readable: boolean; providers: Array<{ spent_usd: number | null; cap_usd: number }>; apify: { spent_usd: number | null; cap_usd: number } }>('/api/admin/spend').catch((e: Error) => e),
  ]);
  const why: string[] = [];
  let qualified: number | null = null, target: number | null = null, gap: number | null = null, spent: number | null = null, cap: number | null = null;
  if (wf instanceof Error) why.push(`objetivo: ${wf.message}`);
  else { qualified = wf.state.qualified_today; target = wf.state.target.target; gap = wf.state.gap; }
  if (sp instanceof Error) why.push(`gasto: ${sp.message}`);
  else {
    const all = [...sp.providers, sp.apify];
    cap = all.reduce((sum, row) => sum + row.cap_usd, 0);
    spent = all.every(row => row.spent_usd !== null) ? all.reduce((sum, row) => sum + (row.spent_usd ?? 0), 0) : null;
    if (spent === null) why.push('gasto: algún proveedor no se pudo leer, no se suma un total parcial');
  }
  return { qualified, target, gap, spent, cap, why: why.join(' · ') };
}

export default function SummaryTab({ go, onSessionLost, onRefresh }: { go: Go; onSessionLost: () => void; onRefresh?: () => void }) {
  const [closers, setClosers] = useState<number | null>(null);
  // null = no se pudo leer (se muestra «—», nunca 0): la cola del motor y la de fuentes externas son distintas.
  const [engineCounts, setEngineCounts] = useState<Record<string, number> | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [data, setData] = useState<Insights | null>(null);
  const [money, setMoney] = useState<Money | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [days, setDays] = useState(30);
  const [filters, setFilters] = useState<Filters>({});
  const load = useCallback(() => {
    setBusy(true); setError(''); setMoney(null);
    void readMoney().then(setMoney);
    // Cada consulta es independiente: si una falla, el resto del resumen se muestra igual.
    const errors: string[] = [];
    const safe = <T,>(p: Promise<T>) => p.catch((err: Error & { engine?: boolean }) => { if (!err.engine) errors.push(err.message); return null; });
    const insights = safe(get<Insights>('/api/admin/insights')).then(setData);
    Promise.all([safe(search('closer')), safe(get<{ counts: Record<string, number> }>('/api/admin/opportunities?limit=1')), safe(get<Overview>('/api/admin/overview')), insights])
      .then(([c, o, ov]) => {
        // Una lectura fallida deja el hueco en «—», no el número de la carga anterior.
        setClosers(c ? c.items.length : null);
        setEngineCounts(o ? o.counts : null);
        setOverview(ov);
        if (errors.some(m => m.includes('Sesión'))) onSessionLost();
        setError(errors[0] ?? '');
      }).finally(() => setBusy(false));
  }, [onSessionLost]);
  useEffect(load, [load]);

  const view = useMemo(() => {
    const now = data ? new Date(data.generated_at) : new Date();
    const offers = data?.offers?.filter(row => matches(row, filters)) ?? null;
    const apps = data?.apps?.filter(row => matches(row, filters)) ?? null;
    const span = Math.max(7, days), day = (ago: number) => date(dayIso(ago, now), 'Europe/Madrid');
    const of = <T extends { a: number }>(rows: T[] | null, back: number) => rows?.filter(row => inPeriod(row.a, days, back)) ?? [];
    const paid = daily(offers?.filter(row => sourceInfo(row.s).paid) ?? [], span), free = daily(offers?.filter(row => !sourceInfo(row.s).paid) ?? [], span);
    return {
      offers, apps, live: offers?.filter(row => row.live) ?? null, news: of(offers, 0), newsBefore: of(offers, 1), sent: of(apps, 0), sentBefore: of(apps, 1),
      // Sin historial completo del periodo anterior, comparar daría una subida falsa.
      comparable: data?.history_days != null && data.history_days >= days * 2 - 1,
      newsTrend: daily(offers ?? [], span), appsTrend: weekly(apps ?? [], 8),
      perDay: paid.map((n, i) => ({ short: day(span - 1 - i), tip: `${day(span - 1 - i)}: ${n} de pago y ${free[i]} gratis`, values: [n, free[i]] })),
      perWeek: weekly(apps ?? [], 12).map((n, i) => ({ short: day((11 - i) * 7 + 6), tip: `${i === 11 ? 'Últimos 7 días' : `Semana del ${day((11 - i) * 7 + 6)}`}: ${n}`, values: [n] })),
    };
  }, [data, filters, days]);

  const now = outcome(view.sent), before = outcome(view.sentBefore), today = days === 1;
  const wait = busy && !data;
  const offerKpi = (value: number) => wait ? '…' : view.offers ? int(value) : '—';
  const appKpi = (value: number) => wait ? '…' : view.apps ? int(value) : '—';
  const appSub = (value: number, prev: number) => wait ? 'Leyendo…' : view.apps ? <Change now={value} before={prev} today={today} /> : 'No se pudo leer';
  const liveBy = (key: DimKey) => view.live
    ? <Rows rows={countBy(view.live, row => row[key] ?? '').map(([id, value]) => ({ key: id, label: dimLabel(key, id), value }))} picked={filters[key]} onPick={id => setFilters(old => toggle(old, key, id))} />
    : <Note>{wait ? 'Leyendo…' : 'No se pudo leer'}</Note>;

  // Las dudas humanas viven en DOS sitios (motor y fuentes externas). Una suma con un sumando desconocido no es un total.
  const extCounts = overview?.external?.counts ?? null;
  const engineDoubts = engineCounts ? engineCounts.needs_review ?? 0 : null, extDoubts = extCounts ? extCounts.needs_review ?? 0 : null;
  const doubts = engineDoubts !== null && extDoubts !== null ? engineDoubts + extDoubts : null;
  const failed = overview?.engine ? overview.sources.filter(source => source.run_status === 'failed') : null;
  const students = data?.students ?? null;
  const free = summarizeFreeSources(overview?.free_sources);
  const reached = closers !== null && closers >= TARGET_CLOSERS_ES;
  const tasks: Array<{ id: string; value: number | null; title: string; sub: string; tab: Parameters<Go>[0] }> = [
    { id: 'kpi-no-entry', value: students && students.total - students.entered, title: 'Alumnas sin entrar', sub: 'Están de alta y aún no han activado su acceso', tab: 'students' },
    { id: 'kpi-idle', value: students && students.entered - students.applied, title: 'Entraron y no aplican', sub: 'Todavía no han enviado ninguna candidatura', tab: 'students' },
    { id: 'kpi-exceptions', value: doubts, title: 'Ofertas por decidir', sub: `${engineDoubts ?? '—'} del motor · ${extDoubts ?? '—'} de fuentes externas`, tab: extDoubts || !engineDoubts ? 'inbox' : 'review' },
    { id: 'kpi-failed', value: failed && failed.length, title: 'Fuentes por arreglar', sub: failed === null ? 'Sin datos del motor' : failed.length ? `Fallan: ${failed.slice(0, 2).map(source => source.name).join(', ')}${failed.length > 2 ? '…' : ''}` : `Ninguna de ${overview?.sources.length ?? 0} falla`, tab: 'sources' },
  ];
  // «Buscar más» solo se propone con las dos colas leídas y vacías: con una sin leer no se puede afirmar que no queda nada.
  if (!busy && closers !== null && !reached && doubts === 0) tasks.push({ id: 'kpi-more', value: TARGET_CLOSERS_ES - closers, title: 'Ofertas que faltan para la meta', sub: 'No queda nada por decidir: lanza una búsqueda', tab: 'apify' });

  return <section aria-label="Resumen" className="pn">
    <div className="pn-bar"><h1>Resumen</h1>
      <Segment label="Periodo" options={[[1, 'Hoy'], [7, '7 días'], [30, '30 días']]} value={days} onChange={setDays} />
      <DimFilters filters={filters} onChange={setFilters} />
      <button type="button" className="pn-refresh" disabled={busy} aria-label="Actualizar" title="Actualizar" onClick={() => { load(); onRefresh?.(); }}>{busy ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
    {error && <div className="alert error" role="alert"><span>{error}</span><button type="button" onClick={load}>Reintentar</button></div>}
    {data?.truncated && <p className="pn-hint" role="status">Hay más datos de los que se pueden leer de una vez: las cifras son un mínimo.</p>}
    <div className="pn-kpis">
      <Kpi testId="kpi-live" label="Ofertas vivas" value={offerKpi(view.live?.length ?? 0)} sub="Se puede aplicar hoy" />
      <Kpi testId="kpi-new" label="Buenas nuevas" value={offerKpi(view.news.length)} sub={wait ? 'Leyendo…' : view.offers ? <Change now={view.news.length} before={view.comparable ? view.newsBefore.length : null} today={today} /> : 'No se pudo leer'} series={view.newsTrend} />
      <Kpi testId="kpi-applying" label="Alumnas que aplican" value={appKpi(people(view.sent))} sub={appSub(people(view.sent), people(view.sentBefore))} />
      <Kpi testId="kpi-sent" label="Candidaturas" value={appKpi(now.sent)} sub={appSub(now.sent, before.sent)} series={view.appsTrend} />
      <Kpi testId="kpi-interviews" label="Entrevistas" value={appKpi(now.interviews)} sub={appSub(now.interviews, before.interviews)} />
      <Kpi testId="kpi-offers" label="Ofertas recibidas" value={appKpi(now.offers)} sub={appSub(now.offers, before.offers)} />
    </div>
    <div className="pn-split">
      <div className="pn-side"><section className="pn-tasks" aria-label="Qué hacer ahora"><h2>Qué hacer ahora</h2>
        {tasks.map(task => <button type="button" key={task.id} data-testid={task.id} className={task.value === 0 ? 'pn-task is-done' : 'pn-task'} onClick={() => go(task.tab)}>
          <b>{busy && task.value === null ? '…' : task.value ?? '—'}</b><span><strong>{task.title}</strong><small>{busy && task.value === null ? 'Leyendo…' : task.sub}</small></span><ChevronRight size={16} aria-hidden="true" /></button>)}</section>
        <Panel title="Dinero y objetivo de hoy" testId="summary-money">
          {money === null ? <Note>Leyendo el objetivo y el gasto…</Note> : <div className="pn-rows">
            <Meter label="Gasto del mes" value={money.spent} max={money.cap} text={money.spent !== null && money.cap !== null ? `${usd(money.spent).replace(/\s*US\$$/, '')} de ${usd(money.cap)}` : usd(money.spent)} />
            <Meter label="Cualificadas hoy (24 h)" value={money.qualified} max={money.target} text={`${money.qualified ?? '—'}${money.target !== null ? ` de ${money.target}` : ''}`} />
            <p className="pn-sub">{money.why || (money.gap === null ? 'Sin saber cuánto falta no se gasta más.' : money.gap > 0 ? `Faltan ${money.gap}: siguen las búsquedas de pago.` : 'Objetivo cubierto: hoy no se gasta más.')}</p></div>}
          <button type="button" className="pn-link" onClick={() => go('apis')}>Ver APIs y topes</button></Panel>
        <Panel title="Fuentes gratis que dan ofertas" testId="summary-free-sources">
          {busy ? <Note>Leyendo…</Note> : free && free.pct !== null ? <div className="pn-rows">
            <Meter label={`${free.dando ?? '—'} de ${free.total ?? '—'} fuentes`} value={free.pct} max={100} text={fmtPct(free.pct, 1)} />
            <p className="pn-sub">{free.cumple === true ? 'Supera la meta del 80 %' : free.cumple === false ? 'No llega a la meta: más del 80 %' : 'Sin veredicto todavía'}{free.windowPct !== null ? ` · 7 días: ${fmtPct(free.windowPct, 1)}` : ''}</p></div>
            : <Note>{free?.alerta || 'Sin datos del motor'}</Note>}
          <button type="button" className="pn-link" onClick={() => go('sources')}>Ver fuentes</button></Panel></div>
      <div className="pn-charts">
        <Panel title={today ? 'Ofertas buenas por día · 7 días' : 'Ofertas buenas por día'} wide legend={<Legend items={['De pago', 'Gratis']} />}>
          {view.offers ? <Bars rows={view.perDay} label="Ofertas buenas por día" empty="Ninguna oferta buena con estos filtros" /> : <Note>{wait ? 'Leyendo…' : 'No se pudo leer'}</Note>}</Panel>
        <Panel title="Meta: closer en España" testId="goal">
          <Gauge value={closers} target={TARGET_CLOSERS_ES} label="Ofertas de closer en España, publicadas en los últimos 10 días" />
          <p className="pn-center"><span className={reached ? 'status ok' : 'status bad'}>{closers === null ? (busy ? 'Leyendo…' : 'Sin datos') : reached ? 'Cumplido' : `Faltan ${TARGET_CLOSERS_ES - closers}`}</span></p>
          <p className="pn-sub pn-center">Lo que ve una alumna: últimos 10 días</p></Panel>
        <Panel title="De alta a oferta" legend={hasFilters(filters) ? <span className="pn-sub">Todas, sin filtrar</span> : undefined}>
          {students ? <Rows empty="Todavía no hay alumnas dadas de alta" rows={[['total', 'Dadas de alta'], ['entered', 'Han entrado'], ['applied', 'Han aplicado'], ['interview', 'Con entrevista'], ['offer', 'Con oferta recibida']].map(([key, label]) => ({ key, label, value: students[key as keyof typeof students] }))} /> : <Note>{wait ? 'Leyendo…' : 'No se pudo leer'}</Note>}
          <p className="pn-sub" data-testid="summary-applications-note">Cada candidatura cuenta por la fuente guardada al marcarla, también las del motor.</p></Panel>
        <Panel title="Vivas por mercado">{liveBy('m')}</Panel>
        <Panel title="Vivas por cobro">{liveBy('p')}</Panel>
        <Panel title="Candidaturas por semana">
          {view.apps ? <Bars rows={view.perWeek} label="Candidaturas enviadas por semana" height={150} ticks={4} empty={hasFilters(filters) ? 'Ninguna candidatura con estos filtros' : 'Aún no se ha enviado ninguna. Empieza por que las alumnas activen su acceso.'} /> : <Note>{wait ? 'Leyendo…' : 'No se pudo leer'}</Note>}</Panel>
        <Panel title="Vivas por puesto">{liveBy('r')}</Panel>
        <Panel title="Vivas por modalidad">{liveBy('w')}</Panel>
      </div>
    </div>
  </section>;
}
