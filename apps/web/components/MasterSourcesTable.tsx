'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LoaderCircle, RefreshCcw, PlayCircle } from 'lucide-react';
import { KIND_LABEL, type SourceKind } from '../lib/sourceKinds';
import { int, usd } from '../lib/fmt';

// Tabla maestra de fuentes: UNA fila por fuente con lo que hace falta para decidir hoy — estado real,
// causa y siguiente paso, de quién es el trabajo, cuánto costó y cuánto cuesta cada oferta cualificada —
// y la acción que lo arregla o lo comprueba desde aquí. Los datos salen del mismo cálculo que el Control
// de fuentes (`/api/admin/source-control`), así que no puede discrepar de él; el coste y las cualificadas
// se dividen con la MISMA base (muestra acumulada) y el panel dice cuál es.
type State = 'cualificadas' | 'recoge_sin_cualificar' | 'sin_recoger' | 'rota' | 'necesita_dato' | 'sin_via';
type Item = {
  source: string; name: string; kind: SourceKind; state: State; owner: 'claude' | 'propietario' | null;
  collected: number | null; qualified: number | null; cause: string; next: string; done: boolean;
  cost_usd: number | null; cost_per_qualified: number | null; cost_basis: 'muestra_acumulada' | null;
  route: { id: string; label: string; provider: string } | null;
};
type Payload = { total: number; qualified: number; counts: Record<State, number>; todo: Item[]; items: Item[]; headline: string; window_days: number; recent_note: string | null };

const STATE: Record<State, { text: string; cls: string }> = {
  cualificadas: { text: 'Da cualificadas', cls: 'status ok' },
  recoge_sin_cualificar: { text: 'Recoge y no cualifica', cls: 'status bad' },
  sin_recoger: { text: 'Sin recoger', cls: 'status bad' },
  rota: { text: 'Rota', cls: 'status bad' },
  necesita_dato: { text: 'Falta un dato', cls: 'status' },
  sin_via: { text: 'Sin vía', cls: 'status' },
};
const OWNER: Record<'claude' | 'propietario', string> = { propietario: 'Tú', claude: 'Agente' };
const FILTERS = [{ id: 'todas', label: 'Todas' }, { id: 'trabajo', label: 'A trabajar' }, { id: 'ok', label: 'Ya cualifican' }] as const;
type Filter = (typeof FILTERS)[number]['id'];

// Coste por cualificada: la causa del hueco, escrita. Un «—» sin motivo no se puede accionar.
const costReason = (item: Item) => item.cost_usd === null
  ? 'Sin coste registrado para esta fuente: podría ser gratuita o no haber ejecuciones con importe. No se pone 0.'
  : item.cost_per_qualified === null
    ? `Hay ${usd(item.cost_usd)} registrados, pero ninguna cualificada en la muestra acumulada: no hay denominador.`
    : `${usd(item.cost_usd)} registrados entre las cualificadas acumuladas de la muestra.`;

export default function MasterSourcesTable({ owner, onSessionLost, go }: { owner: boolean; onSessionLost: () => void; go: (tab: 'sources' | 'apify' | 'companies') => void }) {
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [filter, setFilter] = useState<Filter>('todas');
  const [text, setText] = useState('');
  // 102 fuentes de una tirada son 15.000 px de tabla: se enseñan por tandas y el recuento dice cuántas hay.
  const [limit, setLimit] = useState(25);
  const [testing, setTesting] = useState('');
  const [result, setResult] = useState<Record<string, { ok: boolean; text: string }>>({});

  const load = useCallback(() => {
    setBusy(true); setError('');
    fetch('/api/admin/source-control', { cache: 'no-store' }).then(async response => {
      const body = await response.json().catch(() => ({}));
      if (response.status === 401 || response.status === 403) onSessionLost();
      if (!response.ok) throw new Error(typeof (body as { detail?: string }).detail === 'string' ? (body as { detail: string }).detail : 'No se pudo leer el estado de las fuentes.');
      setData(body as Payload);
    }).catch((e: Error) => { setData(null); setError(e.message); }).finally(() => setBusy(false));
  }, [onSessionLost]);
  useEffect(load, [load]);

  const rows = useMemo(() => {
    const all = data?.items ?? [];
    const needle = text.trim().toLowerCase();
    return all.filter(item => (filter === 'todas' || (filter === 'trabajo' ? !item.done : item.done))
      && (!needle || item.name.toLowerCase().includes(needle) || item.source.toLowerCase().includes(needle)));
  }, [data, filter, text]);
  const shown = rows.slice(0, limit);

  // Probar la vía: solo el propietario y solo desde la vía que el catálogo declara. La respuesta se enseña
  // tal cual (incluye el caso «lanzada, los resultados llegan después»), sin fingir que ya hay ofertas.
  async function test(item: Item) {
    if (!item.route) return;
    setTesting(item.source); setResult(previous => ({ ...previous, [item.source]: { ok: true, text: 'Probando…' } }));
    try {
      const response = await fetch('/api/admin/source-routes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test', source: item.source, route: item.route.id }),
      });
      const body = await response.json().catch(() => ({})) as { note?: string; detail?: string };
      if (response.status === 401 || response.status === 403) onSessionLost();
      const message = typeof body.detail === 'string' ? body.detail : typeof body.note === 'string' ? body.note : `La prueba respondió HTTP ${response.status}.`;
      setResult(previous => ({ ...previous, [item.source]: { ok: response.ok, text: message } }));
      if (response.ok) load();
    } catch (e) {
      setResult(previous => ({ ...previous, [item.source]: { ok: false, text: (e as Error).message } }));
    } finally { setTesting(''); }
  }

  const actionFor = (item: Item) => {
    if (item.route) return null;
    if (item.source.startsWith('apify-')) return { label: 'Búsqueda automática', tab: 'apify' as const };
    if (item.source.startsWith('ats-') || item.source === 'empleadores') return { label: 'Ver en Fuentes', tab: 'sources' as const };
    return { label: 'Ver en Fuentes', tab: 'sources' as const };
  };

  return <section aria-label="Tabla maestra de fuentes" data-testid="master-sources">
    <div className="card-head" style={{ alignItems: 'end', gap: 12 }}>
      <div>
        <span className="eyebrow">TABLA MAESTRA DE FUENTES</span>
        <h2 className="section-title" style={{ margin: '4px 0 0' }} data-testid="master-sources-headline">{data ? data.headline : busy ? 'Midiendo todas las fuentes…' : 'Sin datos'}</h2>
      </div>
      <div className="admin-toolbar" style={{ margin: 0, alignItems: 'end' }}>
        <label htmlFor="master-search">Filtrar por fuente<input id="master-search" type="search" placeholder="nombre o código" value={text} onChange={e => { setText(e.target.value); setLimit(25); }} /></label>
        <label htmlFor="master-filter">Ver<select id="master-filter" value={filter} onChange={e => { setFilter(e.target.value as Filter); setLimit(25); }}>{FILTERS.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}</select></label>
        <button type="button" disabled={busy} onClick={load}>{busy ? <LoaderCircle size={15} className="spin" /> : <RefreshCcw size={15} />} Actualizar</button>
      </div>
    </div>
    <p className="card-meta" style={{ marginTop: 8, maxWidth: 900 }}>
      Una fila por fuente: estado real (no «conectada» por tener clave), causa con su siguiente paso, de quién es el trabajo, coste registrado y coste por oferta cualificada. «Recogidas» y «cualificadas» son de la ventana de {data?.window_days ?? 7} días; el coste y su cociente, de la muestra acumulada, y se dice en cada celda.
    </p>
    {error && <div className="alert error" role="alert" data-testid="master-sources-error"><span>{error}</span> <button type="button" onClick={load} disabled={busy}>Reintentar</button></div>}
    {data?.recent_note && <p className="inline-hint" role="status">{data.recent_note}</p>}
    {busy && !data ? <p className="muted" role="status"><LoaderCircle size={14} className="spin" /> Leyendo las fuentes…</p>
      : data && <div className="table-wrap">
        <table className="data-table master-table" data-testid="master-sources-table" style={{ tableLayout: 'fixed' }}>
          <colgroup>
            <col style={{ width: '12%' }} /><col style={{ width: '7%' }} /><col style={{ width: '9%' }} /><col style={{ width: '21%' }} />
            <col style={{ width: '8.5%' }} /><col style={{ width: '9.5%' }} /><col style={{ width: '6%' }} /><col style={{ width: '9%' }} />
            <col style={{ width: '7%' }} /><col style={{ width: '11%' }} />
          </colgroup>
          <caption className="card-meta" style={{ textAlign: 'left' }}>{rows.length} de {data.total} fuentes. Dueño = quién tiene el siguiente paso; «—» = nadie, porque ya cualifica o no se pudo decidir. El botón prueba la vía del catálogo (solo el propietario) y enseña la respuesta real.</caption>
          <thead><tr>
            <th scope="col">Fuente</th><th scope="col">Tipo</th><th scope="col">Estado</th><th scope="col">Causa y siguiente paso</th>
            <th scope="col" className="num">Recogidas</th><th scope="col" className="num">Cualificadas</th>
            <th scope="col" className="num">Coste</th><th scope="col" className="num">Coste por cualificada</th>
            <th scope="col">Dueño</th><th scope="col">Acción</th>
          </tr></thead>
          <tbody>{shown.length ? shown.map(item => {
            const action = actionFor(item);
            const outcome = result[item.source];
            return <tr key={item.source} data-source={item.source}>
              <th scope="row" style={{ fontWeight: 400 }}><strong>{item.name}</strong><span className="card-meta" style={{ display: 'block' }}>{item.source}</span></th>
              <td>{KIND_LABEL[item.kind]}</td>
              <td><span className={STATE[item.state].cls} data-state={item.state}>{STATE[item.state].text}</span></td>
              <td><span>{item.cause}</span><span className="card-meta" style={{ display: 'block' }}>{item.done ? 'Nada que hacer: seguir midiendo.' : `Siguiente: ${item.next}`}</span></td>
              <td className="num">{int(item.collected)}</td>
              <td className="num">{int(item.qualified)}</td>
              <td className="num">{usd(item.cost_usd)}</td>
              <td className="num" title={costReason(item)}>{item.cost_per_qualified === null ? '—' : usd(item.cost_per_qualified, 4)}</td>
              <td>{item.owner ? OWNER[item.owner] : '—'}</td>
              <td>
                {item.route
                  ? <button type="button" disabled={!owner || testing === item.source} title={owner ? `Probar «${item.route.label}»` : 'Solo el propietario puede probar una vía.'} onClick={() => void test(item)}>
                    {testing === item.source ? <LoaderCircle size={14} className="spin" /> : <PlayCircle size={14} />} Probar ruta
                  </button>
                  : action ? <button type="button" onClick={() => go(action.tab)}>{action.label}</button> : null}
                {outcome && <span className={outcome.ok ? 'card-meta' : 'card-meta'} role="status" style={{ display: 'block', marginTop: 6, color: outcome.ok ? 'var(--secondary)' : 'var(--warning)' }} data-testid={`master-result-${item.source}`}>{outcome.text}</span>}
              </td>
            </tr>;
          }) : <tr><td colSpan={10} className="card-meta">{data.total === 0 ? 'No hay fuentes que medir todavía.' : 'Ninguna fuente cumple ese filtro.'}</td></tr>}</tbody>
        </table>
      </div>}
    {data && rows.length > limit && <div className="admin-toolbar" style={{ marginTop: 12, justifyContent: 'space-between' }}>
      <p className="card-meta" style={{ margin: 0 }}>{limit} de {rows.length} fuentes con este filtro.</p>
      <button type="button" onClick={() => setLimit(limit + 25)}>Mostrar 25 fuentes más</button>
    </div>}
  </section>;
}
