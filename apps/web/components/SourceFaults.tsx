'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, LoaderCircle, Play, RefreshCcw, Search } from 'lucide-react';
import { faultsOf, inFaultView, placeOf, STATE, STOPPED_DAYS, type Fault, type FaultTab, type FaultView } from '../lib/faults';
import { int, usd } from '../lib/fmt';
import type { Board } from '../lib/sourceBoard';
import type { ControlItem } from '../lib/sourceControl';
import { Kpi, Note, Rows, Segment } from './charts';

// Fuentes: qué está roto, por qué y quién lo arregla. Mismo cálculo que el Panel de fuentes, así que no pueden discrepar.
type Payload = { items: ControlItem[]; window_days: number; recent_note: string | null };
const KIND = { pago: 'De pago', gratuitas: 'Gratis', empresas: 'Empresas' } as const;
const WHO = { propietario: 'Te toca a ti', claude: 'Equipo técnico' } as const;
const PAGE = 25;
const VIEWS: Array<[FaultView, string]> = [['arreglar', 'Por arreglar'], ['tuyas', 'Te tocan a ti'], ['paradas', 'Paradas'], ['bien', 'Funcionan'], ['', 'Todas']];
const lastText = (row: Fault) => row.engine ? row.state === 'rota' ? '—' : 'Catálogo de hoy' : !row.lastKnown ? '—' : row.last === null ? 'Ninguna en 30 días' : row.last === 0 ? 'Hoy' : row.last === 1 ? 'Ayer' : `Hace ${int(row.last)} días`;

export default function SourceFaults({ owner, onSessionLost, go }: { owner: boolean; onSessionLost: () => void; go: (tab: FaultTab) => void }) {
  const [data, setData] = useState<Payload | null>(null);
  const [board, setBoard] = useState<Board | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(true);
  const [view, setView] = useState<FaultView>('arreglar');
  const [kind, setKind] = useState('');
  const [text, setText] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState(false);
  const [testing, setTesting] = useState('');
  const [result, setResult] = useState<Record<string, { ok: boolean; text: string }>>({});

  const load = useCallback(() => {
    setBusy(true); setErrors([]);
    const read = <T,>(url: string, set: (value: T) => void) => fetch(url, { cache: 'no-store' }).then(async response => {
      const body = await response.json().catch(() => ({})) as T & { detail?: string };
      if (response.status === 401 || response.status === 403) onSessionLost();
      if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'No se pudo leer el estado de las fuentes.');
      set(body);
    }).catch((e: Error) => setErrors(old => [...new Set([...old, e.message])]));
    void Promise.all([read<Payload>('/api/admin/source-control', setData), read<Board>('/api/admin/source-board', setBoard)]).finally(() => setBusy(false));
  }, [onSessionLost]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [open]);

  const all = useMemo(() => faultsOf(data?.items ?? [], board?.groups ?? null), [data, board]);
  // El mismo portal puede entrar por dos vías: sin distinguirlas parecen filas repetidas.
  const twice = useMemo(() => new Set(all.filter((row, i) => all.findIndex(other => other.name === row.name) !== i).map(row => row.name)), [all]);
  const rows = useMemo(() => { const find = text.trim().toLocaleLowerCase('es'); return all.filter(row => (!kind || row.kind === kind) && (!find || `${row.name} ${row.source}`.toLocaleLowerCase('es').includes(find))); }, [all, kind, text]);
  const count = (id: FaultView) => rows.filter(row => inFaultView(row, id)).length;
  const shown = rows.filter(row => inFaultView(row, view));
  const row = shown.find(item => item.source === picked) ?? shown[0];
  const place = row ? placeOf(row) : null, wait = busy && !data ? '…' : '—', broken = rows.filter(item => item.state === 'rota').length;
  const show = (next: FaultView) => { setView(next); setPicked(''); setLimit(PAGE); };

  async function test(item: Fault) {
    if (!item.route || !window.confirm(`Probar ${item.name} ahora${item.kind === 'pago' ? '. Es de pago: puede gastar un poco de saldo' : ''}. ¿Seguir?`)) return;
    setTesting(item.source);
    const done = (ok: boolean, message: string) => setResult(old => ({ ...old, [item.source]: { ok, text: message } }));
    try {
      const response = await fetch('/api/admin/source-routes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'test', source: item.source, route: item.route.id }) });
      const body = await response.json().catch(() => ({})) as { ok?: boolean; note?: string; detail?: string };
      if (response.status === 401 || response.status === 403) onSessionLost();
      done(response.ok && body.ok !== false, body.detail ?? body.note ?? (response.ok ? 'Prueba terminada.' : 'La prueba no respondió.'));
      if (response.ok) load();
    } catch { done(false, 'No se pudo hacer la prueba. Vuelve a intentarlo.'); } finally { setTesting(''); }
  }

  return <section aria-label="Fuentes" className="pn sa" data-testid="source-faults">
    <div className="pn-bar"><h1>Fuentes</h1>
      <div className="pn-filters">
        <select aria-label="Tipo de fuente" className={kind ? 'is-on' : undefined} value={kind} onChange={e => { setKind(e.target.value); setLimit(PAGE); }}><option value="">Todos los tipos</option>{Object.entries(KIND).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <label className="so-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Buscar fuente" placeholder="Buscar fuente" value={text} onChange={e => { setText(e.target.value); setLimit(PAGE); }} /></label></div>
      <button type="button" className="pn-refresh" disabled={busy} aria-label="Actualizar fuentes" title="Actualizar fuentes" onClick={load}>{busy ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
    {errors.map(error => <div key={error} className="alert error" role="alert"><span>{error}</span><button type="button" onClick={load}>Reintentar</button></div>)}
    {data?.recent_note && <p className="pn-hint" role="status">{data.recent_note}</p>}
    <div className="pn-detail-split">
      <div>
        <div className="pn-kpis is-four">
          <Kpi testId="faults-ok" label="Dan ofertas buenas" value={data ? int(count('bien')) : wait} of={data ? `de ${int(rows.length)}` : undefined} sub={data ? `en los últimos ${int(data.window_days)} días` : busy ? 'Leyendo…' : 'No se pudo leer'} />
          <Kpi testId="faults-broken" label="No funcionan" value={data ? int(broken) : wait} sub="fallan al recoger" />
          <Kpi testId="faults-stopped" label="Se han parado" value={board?.groups && data ? int(count('paradas')) : wait} sub={`más de ${STOPPED_DAYS} días sin nada nuevo`} />
          <Kpi testId="faults-yours" label="Te tocan a ti" value={data ? int(count('tuyas')) : wait} sub="falta un dato o una clave" />
        </div>
        <div className="pn-compare"><Segment label="Ver" options={VIEWS.map(([id, label]) => [id, data ? `${label} ${id === 'paradas' && !board?.groups ? '—' : count(id)}` : label] as [FaultView, string])} value={view} onChange={show} /></div>
        <div className="pn-table"><table data-testid="faults-table">
          <caption className="sr-only">Fuentes con su estado, su última oferta nueva y quién tiene el siguiente paso, de la más urgente a la menos</caption>
          <thead><tr><th scope="col">Fuente</th><th scope="col" className="is-left">Qué pasa</th><th scope="col" className="is-left is-extra">Última oferta nueva</th><th scope="col" className="is-extra">Buenas de recogidas</th><th scope="col" className="is-left is-extra">Quién</th></tr></thead>
          <tbody>{shown.slice(0, limit).map(item => <tr key={item.source} data-source={item.source} data-state={item.state} className={row?.source === item.source ? 'is-on' : undefined} onClick={() => { setPicked(item.source); setOpen(true); }}>
            <th scope="row"><button type="button" aria-pressed={row?.source === item.source}>{item.name}</button><small>{KIND[item.kind]}{twice.has(item.name) ? item.source.startsWith('apify-') ? ' · por Apify' : ' · otra vía' : ''}</small></th>
            <td className="is-left"><span className={`so-pill ${STATE[item.state].tone}`}>{STATE[item.state].label}</span></td>
            <td className="is-left is-extra">{item.stopped ? <b>{lastText(item)}</b> : lastText(item)}</td>
            <td className="is-extra"><b>{int(item.qualified)}</b> <span className="pn-sub">de {int(item.collected)}</span></td>
            <td className="is-left is-extra">{item.owner ? WHO[item.owner] : 'Nadie: va bien'}</td></tr>)}
            {!shown.length && <tr className="is-label"><td colSpan={5}><Note>{busy ? 'Leyendo…' : !data ? 'No se pudo leer' : view === 'paradas' && !board?.groups ? 'No se pudo leer cuándo trajo ofertas cada fuente' : view === 'arreglar' && !text && !kind ? 'Nada que arreglar' : 'Ninguna fuente aquí'}</Note></td></tr>}</tbody></table></div>
        {shown.length > limit && <div className="sf-more"><button type="button" onClick={() => setLimit(limit + PAGE)}>Ver {int(Math.min(PAGE, shown.length - limit))} fuentes más</button><span className="pn-sub">{int(limit)} de {int(shown.length)}</span></div>}
      </div>
      <aside className={open ? 'pn-detail is-open' : 'pn-detail'} aria-label="Detalle de la fuente" data-testid="faults-detail">{row && <>
        <div className="pn-detail-head"><button type="button" className="pn-back" onClick={() => setOpen(false)}><ArrowLeft size={18} aria-hidden="true" /> Volver</button>
          <h2>{row.name}</h2><span className={`so-pill ${STATE[row.state].tone}`}>{STATE[row.state].label}</span>
          {row.stopped && <p><strong>Se ha parado:</strong> su última oferta nueva es de hace {int(row.last)} días.</p>}</div>
        <section><h3>Por qué</h3><p className="so-text">{row.cause}</p></section>
        {!row.done && <section><h3>Siguiente paso</h3><p className="so-text">{row.next}</p>{row.owner && <p className="pn-sub">{WHO[row.owner]}</p>}</section>}
        {row.reasons.length > 0 && <section><h3>Por qué se descartan</h3><Rows rows={row.reasons.map(why => ({ key: why.why, label: why.label.charAt(0).toUpperCase() + why.label.slice(1), value: why.n }))} /></section>}
        <section><h3>Coste</h3><p className="so-text">{row.cost_usd === null ? row.kind === 'pago' ? 'Sin gasto anotado todavía.' : 'No tiene ningún gasto anotado.' : <>{usd(row.cost_usd)} en total{row.cost_per_qualified === null ? '; aún no ha dado ninguna buena para calcular cuánto cuesta cada una.' : <>, <b>{usd(row.cost_per_qualified, 2)}</b> por oferta buena.</>}</>}</p></section>
        {result[row.source] && <section data-testid="faults-result" role="status"><h3>{result[row.source].ok ? 'Resultado de la prueba' : 'La prueba ha fallado'}</h3><p className="so-text">{result[row.source].text}</p></section>}
        {(place || row.route) && <div className="pn-detail-foot sa-foot">
          {place && <button type="button" className="primary" onClick={() => go(place.tab)}>{place.label}</button>}
          {row.route && <button type="button" className={place ? undefined : 'primary'} disabled={!owner || testing !== ''} onClick={() => void test(row)}>{testing === row.source ? <LoaderCircle size={14} className="spin" /> : <Play size={14} />} Probar ahora</button>}
          {row.route && !owner && <p className="pn-sub">Solo el propietario puede probar.</p>}</div>}
      </>}</aside>
    </div>
  </section>;
}
