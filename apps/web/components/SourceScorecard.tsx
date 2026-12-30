'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, LoaderCircle, RefreshCcw } from 'lucide-react';
import { Bars, DimFilters, Kpi, Legend, Note, Panel, Rows, Segment, toggle } from './charts';
import { date, int, pct, usd } from '../lib/fmt';
import { MIN_SENDS_TO_COMPARE } from '../lib/sourceScorecard';
import { compare, countBy, dayIso, DELETED, dimLabel, DIMS, hasFilters, inPeriod, matches, outcome, people, sourceInfo, weekly, type CompareKey, type DimKey, type Filters, type Group, type Insights } from '../lib/insights';

// Resultados por fuente: qué pasa DESPUÉS de publicar y dónde merece la pena insistir. Solo mide, no retira fuentes.
// El gasto es el ya registrado en el periodo (`/api/admin/qualified-cost`); se anota por fuente, así que con filtros
// de mercado, puesto, cobro o modalidad se declara «—» en vez de repartirlo a ojo.
type Spend = { spend_usd: number | null; partial: boolean; by_source: Array<{ source: string; spend_usd: number | null }> };

async function read<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: 'no-store' });
  const body = await response.json().catch(() => ({})) as T & { detail?: string };
  if (!response.ok) throw Object.assign(new Error(body.detail ?? 'No se pudo cargar.'), { status: response.status });
  return body;
}
const steps = (o: Group | ReturnType<typeof outcome>) => [{ key: 'a', label: 'Enviadas', value: o.sent }, { key: 'b', label: 'Con respuesta', value: o.responded }, { key: 'c', label: 'Con entrevista', value: o.interviews }, { key: 'd', label: 'Con oferta recibida', value: o.offers }];

export default function SourceScorecard({ onSessionLost, go }: { onSessionLost: () => void; go: (tab: 'engine') => void }) {
  const [data, setData] = useState<Insights | null>(null);
  const [spend, setSpend] = useState<{ days: number; data: Spend | null } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [days, setDays] = useState(30);
  const [filters, setFilters] = useState<Filters>({});
  const [by, setBy] = useState<CompareKey>('s');
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    setBusy(true); setError('');
    read<Insights>('/api/admin/insights').then(setData).catch((e: Error & { status?: number }) => { if (e.status === 401 || e.status === 403) onSessionLost(); setError(e.message); }).finally(() => setBusy(false));
  }, [onSessionLost]);
  useEffect(load, [load]);
  useEffect(() => {
    let alive = true; setSpend(null);
    read<Spend>(`/api/admin/qualified-cost?days=${days}`).then(result => { if (alive) setSpend({ days, data: result }); }).catch(() => { if (alive) setSpend({ days, data: null }); });
    return () => { alive = false; };
  }, [days]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [open]);

  const filtered = hasFilters(filters);
  const money = spend?.data ?? null;
  const spentBy = useMemo(() => new Map((money?.by_source ?? []).map(row => [row.source, row.spend_usd])), [money]);
  const view = useMemo(() => {
    const now = data ? new Date(data.generated_at) : new Date();
    const offers = data?.offers?.filter(row => matches(row, filters)) ?? [], all = data?.apps?.filter(row => matches(row, filters)) ?? [];
    const apps = all.filter(row => inPeriod(row.a, days));
    // Una fuente que gasta sin dejar nada vivo también se enseña: es justo la que hay que mirar.
    const spenders = by === 's' && !filtered ? [...spentBy].filter(([, usd]) => (usd ?? 0) > 0).map(([source]) => source) : [];
    const day = (ago: number) => date(dayIso(ago, now), 'Europe/Madrid');
    const total = weekly(all, 12), good = weekly(all.filter(row => outcome([row]).interviews), 12);
    return { offers, apps, groups: compare(by, offers, apps, spenders), trend: weekly(all, 8),
      weeks: total.map((n, i) => ({ short: day((11 - i) * 7 + 6), tip: `${i === 11 ? 'Últimos 7 días' : `Semana del ${day((11 - i) * 7 + 6)}`}: ${n} enviadas, ${good[i]} con entrevista`, values: [good[i], n - good[i]] })) };
  }, [data, filters, filtered, days, by, spentBy]);

  const total = outcome(view.apps), known = Boolean(data?.apps);
  const show = (value: number) => busy && !data ? '…' : known ? int(value) : '—';
  const share = (value: number) => !known ? 'No se pudo leer' : total.sent >= MIN_SENDS_TO_COMPARE ? pct(value / total.sent * 100) : total.sent ? 'Pocos casos todavía' : 'Aún sin envíos';
  const perInterview = !filtered && money?.spend_usd != null && total.interviews ? money.spend_usd / total.interviews : null;
  const nameOf = (key: string) => key === DELETED ? 'Oferta ya borrada' : by === 's' ? sourceInfo(key).name : dimLabel(by, key);
  const cost = (key: string) => filtered || !money ? null : spentBy.get(key) ?? null;
  const group = view.groups.find(row => row.key === picked) ?? view.groups[0] ?? null;
  const enough = view.groups.filter(row => row.sent >= MIN_SENDS_TO_COMPARE), few = view.groups.filter(row => row.sent < MIN_SENDS_TO_COMPARE);
  const cols = by === 's' ? 8 : 6;
  const line = (row: Group) => {
    const spent = cost(row.key), info = by === 's' && row.key !== DELETED ? sourceInfo(row.key) : null;
    return <tr key={row.key} className={group?.key === row.key ? 'is-on' : undefined} onClick={() => { setPicked(row.key); setOpen(true); }}>
      <th scope="row"><button type="button" aria-pressed={group?.key === row.key}>{nameOf(row.key)}</button>{info && <small>{info.via}</small>}</th>
      <td>{int(row.live)}</td>
      <td className="is-left">{row.sent ? <span className="pn-stack" role="img" aria-label={`${row.interviews} con entrevista, ${row.responded - row.interviews} con otra respuesta, ${row.silent} sin respuesta`} title={`${row.interviews} con entrevista, ${row.responded - row.interviews} con otra respuesta, ${row.silent} sin respuesta`}>
        {[row.interviews, row.responded - row.interviews, row.silent].map((n, i) => n > 0 && <i key={i} className={`pn-c${i}`} style={{ flex: n }} />)}</span> : <span className="pn-sub">Sin envíos</span>}</td>
      <td><b>{int(row.interviews)}</b> <span className="pn-sub">de {int(row.sent)}</span></td>
      <td className="is-extra">{int(row.responded)}</td><td className="is-extra">{int(row.offers)}</td>
      {by === 's' && <><td className="is-extra">{usd(spent)}</td><td className="is-extra">{spent !== null && row.interviews ? usd(spent / row.interviews) : '—'}</td></>}</tr>;
  };

  return <section aria-label="Resultados por fuente" className="pn" data-testid="source-scorecard">
    <div className="pn-bar"><h1>Resultados por fuente</h1>
      <Segment label="Periodo" options={[[30, '30 días'], [90, '90 días']]} value={days} onChange={setDays} />
      <DimFilters filters={filters} onChange={setFilters} />
      <button type="button" className="pn-refresh" disabled={busy} aria-label="Actualizar" title="Actualizar" onClick={load}>{busy ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
    {error && <div className="alert error" role="alert"><span>{error}</span><button type="button" onClick={load}>Reintentar</button></div>}
    {data?.truncated && <p className="pn-hint" role="status">Hay más datos de los que se pueden leer de una vez: las cifras son un mínimo.</p>}
    <div className="pn-detail-split">
      <div>
        <div className="pn-kpis is-five">
          <Kpi testId="score-sent" label="Candidaturas" value={show(total.sent)} sub={known ? `${int(people(view.apps))} alumnas` : busy ? 'Leyendo…' : 'No se pudo leer'} series={view.trend} />
          <Kpi label="Responden" value={show(total.responded)} of={known ? `de ${int(total.sent)}` : undefined} sub={share(total.responded)} />
          <Kpi label="Entrevistas" value={show(total.interviews)} of={known ? `de ${int(total.sent)}` : undefined} sub={share(total.interviews)} />
          <Kpi label="Ofertas recibidas" value={show(total.offers)} sub="en el periodo" />
          <Kpi testId="score-cost" label="Coste por entrevista" value={!spend && !filtered ? '…' : perInterview === null ? '—' : usd(perInterview).replace(/\s*US\$$/, '')} of={perInterview === null ? undefined : 'US$'}
            sub={filtered ? 'El gasto no se separa así' : !spend ? 'Leyendo el gasto…' : money?.spend_usd == null ? 'No se pudo leer el gasto' : `Gasto: ${money.partial ? 'al menos ' : ''}${usd(money.spend_usd)}`} />
        </div>
        <div className="pn-charts is-two">
          <Panel title="Candidaturas por semana" legend={<Legend items={['Con entrevista', 'Resto']} />}>
            {known ? <Bars rows={view.weeks} label="Candidaturas por semana" height={120} empty={filtered ? 'Ninguna candidatura con estos filtros' : 'Aún no se ha enviado ninguna candidatura'} /> : <Note>{busy ? 'Leyendo…' : 'No se pudo leer'}</Note>}</Panel>
          <Panel title="Dónde se quedan">{known ? <Rows rows={steps(total)} empty="Se verá con la primera candidatura enviada" /> : <Note>{busy ? 'Leyendo…' : 'No se pudo leer'}</Note>}</Panel>
        </div>
        <div className="pn-compare"><strong>Comparar por</strong>
          <Segment label="Comparar por" options={[['s', 'Fuente'], ...(Object.keys(DIMS) as DimKey[]).map(key => [key, DIMS[key].name] as [DimKey, string])] as Array<[CompareKey, string]>} value={by} onChange={value => { setBy(value); setPicked(''); setOpen(false); }} />
          <Legend items={['Entrevista', 'Respuesta', 'Sin respuesta']} /></div>
        <div className="pn-table"><table data-testid="scorecard-table">
          <caption className="sr-only">Ofertas vivas externas y resultado de las candidaturas del periodo</caption>
          <thead><tr><th scope="col">{by === 's' ? 'Fuente' : DIMS[by].name}</th><th scope="col">Vivas</th><th scope="col" className="is-left">Qué pasó</th><th scope="col">Entrevistas</th><th scope="col" className="is-extra">Respuestas</th><th scope="col" className="is-extra">Ofertas recibidas</th>{by === 's' && <><th scope="col" className="is-extra">Gasto</th><th scope="col" className="is-extra">Coste por entrevista</th></>}</tr></thead>
          <tbody>{enough.map(line)}
            {few.length > 0 && <tr className="is-label"><td colSpan={cols}><strong>Pocos datos para decidir</strong> · menos de {MIN_SENDS_TO_COMPARE} candidaturas</td></tr>}
            {few.map(line)}
            {!view.groups.length && <tr className="is-label"><td colSpan={cols}><Note>{busy ? 'Leyendo…' : error ? 'No se pudo leer' : 'Nada con estos filtros'}</Note></td></tr>}</tbody></table></div>
        {by === 's' && <p className="pn-hint" data-testid="scorecard-source-note">Cada candidatura cuenta por la fuente guardada al marcarla, también en ofertas del motor. Si falta, se busca en la oferta externa. «Vivas» cuenta anuncios del catálogo externo.</p>}
      </div>
      <aside className={open ? 'pn-detail is-open' : 'pn-detail'} aria-label="Detalle" data-testid="scorecard-detail">{group && <>
        <div className="pn-detail-head"><button type="button" className="pn-back" onClick={() => setOpen(false)}><ArrowLeft size={18} aria-hidden="true" /> Volver</button>
          <h2>{nameOf(group.key)}</h2><p className="pn-sub">{group.sent >= MIN_SENDS_TO_COMPARE ? 'Hay datos suficientes para decidir.' : `Faltan ${MIN_SENDS_TO_COMPARE - group.sent} candidaturas para sacar conclusiones.`}</p></div>
        <section><h3>Recorrido</h3><Rows rows={steps(group)} empty={group.live ? `Nadie ha aplicado en este periodo a sus ${int(group.live)} ofertas vivas` : 'Sin candidaturas en este periodo'} /></section>
        {by === 's' && group.key !== DELETED && group.sent > 0 && group.live === 0 && <p className="pn-hint">Esta fuente tiene candidaturas por la fuente guardada al marcarlas; sus ofertas vivas no están en el catálogo externo.</p>}
        {group.sent > 0 && <section><h3>Qué pasó con el resto</h3><Rows rows={[{ key: 'a', label: 'Sin respuesta', value: group.silent }, { key: 'b', label: 'Dijeron que no', value: group.rejected }, { key: 'c', label: 'En conversación', value: group.talking }]} empty="Todas han llegado a entrevista" /></section>}
        {(by === 'r' ? ['m', 'p'] as const : by === 'm' ? ['r', 'p'] as const : ['r', 'm'] as const).map(key => <section key={key}><h3>Sus vivas por {DIMS[key].name.toLowerCase()}</h3>
          <Rows rows={countBy(view.offers.filter(row => row.live && String(row[by]) === group.key), row => row[key] ?? '').map(([id, value]) => ({ key: id, label: dimLabel(key, id), value }))} picked={filters[key]} onPick={id => setFilters(old => toggle(old, key, id))} empty="Ninguna oferta viva ahora" /></section>)}
        {by === 's' && group.key !== DELETED && <div className="pn-detail-foot"><button type="button" className="primary" onClick={() => go('engine')}>Ver en Panel de fuentes</button></div>}
      </>}</aside>
    </div>
  </section>;
}
