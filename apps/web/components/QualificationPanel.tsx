'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LoaderCircle, RefreshCcw } from 'lucide-react';
import type { Funnel, FunnelMarket } from '../lib/funnel';
import { WHY_LABEL } from '../lib/reviewReasons';
import { date, int, pct } from '../lib/fmt';

// Cualificación por fuente: cuántas ofertas entraron, cuántas se cualificaron y por qué no, en la ventana
// que se elija. Todo sale del mismo cálculo que el embudo (`/api/admin/funnel`), así que la cifra de una
// fuente aquí y la de «Recogida y reglas» no pueden discrepar: son la misma lectura con otra ventana.
// Lo que NO se puede ver se declara: lo descartado antes de guardar y los duplicados entre fuentes no
// dejan marca, y una oferta sin motivo guardado no recibe un motivo inventado.
const PERIODS = [{ days: 1, label: '24 h' }, { days: 7, label: '7 días' }, { days: 30, label: '30 días' }] as const;
const MARKET: Record<FunnelMarket, string> = { ES: 'España', LATAM: 'LATAM', LATAM_DEFECTO: 'LATAM por defecto', US_LATINO: 'EE. UU. / dólares', SIN_MERCADO: 'Sin mercado' };

type SourceTotals = {
  source: string; new: number; approved: number; human: number; withdrawn: number; visible: number;
  reasons: Map<string, number>; markets: Set<FunnelMarket>;
};
const share = (part: number, base: number): number | null => (base > 0 ? (part / base) * 100 : null);
// El motivo se pinta igual en la tabla, en la lista y en «no cualifican»: un solo sitio decide su nombre.
const whyName = (why: string) => WHY_LABEL[why] ?? why;
const dominant = (reasons: Map<string, number>): { why: string; n: number } | null => {
  let best: { why: string; n: number } | null = null;
  for (const [why, n] of reasons) if (!best || n > best.n || (n === best.n && why.localeCompare(best.why) < 0)) best = { why, n };
  return best;
};

export default function QualificationPanel({ onSessionLost }: { onSessionLost: () => void }) {
  const [days, setDays] = useState<number>(7);
  const [data, setData] = useState<Funnel | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);

  const load = useCallback(() => {
    setBusy(true); setError('');
    fetch(`/api/admin/funnel?days=${days}`, { cache: 'no-store' })
      .then(async response => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (response.status === 401 || response.status === 403) onSessionLost();
          throw new Error(typeof (body as { detail?: string }).detail === 'string' ? (body as { detail: string }).detail : 'No se pudo leer la cualificación.');
        }
        setData(body as Funnel);
      })
      .catch((err: Error) => { setData(null); setError(err.message); })
      .finally(() => setBusy(false));
  }, [days, onSessionLost]);
  useEffect(load, [load]);

  const sources = useMemo<SourceTotals[]>(() => {
    const by = new Map<string, SourceTotals>();
    for (const row of data?.rows ?? []) {
      let target = by.get(row.source);
      if (!target) {
        target = { source: row.source, new: 0, approved: 0, human: 0, withdrawn: 0, visible: 0, reasons: new Map(), markets: new Set() };
        by.set(row.source, target);
      }
      target.new += row.win.new; target.approved += row.win.approved; target.human += row.win.human; target.withdrawn += row.win.withdrawn;
      target.visible += row.visible; target.markets.add(row.market);
      for (const [why, n] of Object.entries(row.win.reasons)) target.reasons.set(why, (target.reasons.get(why) ?? 0) + n);
    }
    return [...by.values()].sort((a, b) => b.approved - a.approved || b.new - a.new || a.source.localeCompare(b.source));
  }, [data]);

  const win = data?.totals.win;
  const reasons = useMemo(() => Object.entries(win?.reasons ?? {}).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), [win]);
  // Una sola etiqueta de ventana para el párrafo, el pie de motivos y el estado del botón.
  const windowLabel = days === 1 ? '24 h' : `${days} días`;
  const series = data?.range.series ?? [];
  const peak = Math.max(1, ...series.map(point => Math.max(point.new, point.approved)));
  // Las barras por fuente se miden contra la fuente más grande que se pinta, NO contra la serie diaria:
  // son dos gráficos distintos y mezclar sus máximos desbordaba la pista.
  const shown = sources.slice(0, 8);
  const peakSource = Math.max(1, ...shown.map(source => Math.max(source.new, source.approved)));
  const width = (value: number) => `${Math.min(100, Math.max(value > 0 ? 2 : 0, (value / peakSource) * 100))}%`;
  const stuck = sources.filter(source => source.new > 0 && source.approved === 0);
  // Una lista de ingesta VACÍA no es «no se recibió nada»: es que no hay ejecuciones registradas que comparar.
  // Por eso el hueco sale «—» con su causa y solo se suma cuando hay filas que sumar.
  const ingRows = data?.ingest ?? null;
  const ingReceived = ingRows && ingRows.length ? ingRows.reduce((total, row) => total + row.received7, 0) : null;

  return <section aria-label="Cualificación por fuente" data-testid="qualification" style={{ marginTop: 28 }}>
    <div className="card-head" style={{ alignItems: 'end', gap: 12 }}>
      <div>
        <span className="eyebrow">CUALIFICACIÓN POR FUENTE</span>
        <h2 className="section-title" style={{ margin: '4px 0 0' }}>¿Qué entra, qué se cualifica y por qué no?</h2>
      </div>
      <div className="admin-toolbar" style={{ margin: 0, alignItems: 'end' }}>
        <div role="group" aria-label="Periodo de la cualificación" style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {PERIODS.map(period => <button key={period.days} type="button" aria-pressed={days === period.days} className={days === period.days ? 'primary' : undefined} onClick={() => setDays(period.days)}>{period.label}</button>)}
        </div>
        <button type="button" disabled={busy} onClick={load}>{busy ? <LoaderCircle size={15} className="spin" /> : <RefreshCcw size={15} />} Actualizar</button>
      </div>
    </div>
    <p className="card-meta" style={{ marginTop: 8, maxWidth: 820 }}>
      Ventana: <strong>{days === 1 ? 'últimas 24 horas' : `últimos ${days} días`}</strong>. <strong>Nueva</strong> es la primera vez que se vio la oferta; <strong>cualificada</strong>, la fecha de la decisión. Son dos columnas distintas: no se restan como si fueran del mismo día.
    </p>

    {error && <div className="alert error" role="alert" data-testid="qualification-error"><span>{error}</span> <button type="button" onClick={load} disabled={busy}>Reintentar</button></div>}
    {busy && !data ? <p className="muted" role="status"><LoaderCircle size={14} className="spin" /> Leyendo la cualificación…</p>
      : data && win && <>
        {data.truncated && <div className="alert error" role="alert">Se leyó hasta el tope de filas: las cifras son un mínimo, no el total.</div>}

        <div className="dash-kpis" style={{ marginBottom: 20 }}>
          <article className="dash-kpi"><span className="eyebrow">NUEVAS</span><b>{int(win.new)}</b><span className="card-meta">primera vez vistas en la ventana</span></article>
          <article className="dash-kpi"><span className="eyebrow">CUALIFICADAS</span><b>{int(win.approved)}</b><span className="card-meta">{pct(share(win.approved, win.new))} sobre las nuevas de la ventana (puede pasar del 100 %)</span></article>
          <article className="dash-kpi"><span className="eyebrow">A CRITERIO HUMANO</span><b>{int(win.human)}</b><span className="card-meta">esperan una persona, con su motivo</span></article>
          <article className="dash-kpi"><span className="eyebrow">RETIRADAS POR REGLAS</span><b>{int(win.withdrawn)}</b><span className="card-meta">descartadas automáticamente</span></article>
          <article className="dash-kpi"><span className="eyebrow">VIGENTES AHORA</span><b>{int(data.totals.visible)}</b><span className="card-meta">aprobadas y sin caducar (foto de ahora)</span></article>
          <article className="dash-kpi" data-testid="qualification-ingest"><span className="eyebrow">RECIBIDAS EN INGESTA</span><b>{int(ingReceived)}</b><span className="card-meta">{ingReceived === null ? 'sin ejecuciones de ingesta en 7 días: no hay nada con lo que comparar' : 'últimos 7 días, antes de deduplicar: no es «guardadas»'}</span></article>
        </div>

        <div className="dash-bars" data-testid="qualification-bars">
          <div className="dash-bars-head"><span className="eyebrow">NUEVAS FRENTE A CUALIFICADAS, POR FUENTE</span><span className="card-meta">{shown.length < sources.length ? `Las ${shown.length} fuentes con más cualificadas de ${sources.length}. ` : ''}Todas las barras comparten la misma escala: el 100 % es la fuente mayor de esta lista, así que se comparan entre sí. La tabla de abajo lleva las cifras de todas.</span></div>
          {!sources.length
            ? <p className="card-meta">Ninguna fuente tiene ofertas en esta ventana. No es un cero de rendimiento: es que no hay movimiento que medir.</p>
            : shown.map(source => <div className="dash-bar" key={`qual-${source.source}`}>
              <div className="dash-bar-name"><strong>{source.source}</strong><span>{int(source.approved)} de {int(source.new)}</span></div>
              <div className="dash-bar-track" role="img" aria-label={`${source.source}: ${source.new} nuevas y ${source.approved} cualificadas en la ventana`}>
                <span style={{ width: width(source.new) }} />
                <span className="is-qualified" style={{ width: width(source.approved) }} />
              </div>
              <div className="dash-bar-values"><span>{int(source.new)} nuevas</span><span>{int(source.approved)} cualificadas</span><span>{pct(share(source.approved, source.new))} cualificadas</span></div>
            </div>)}
          <p className="qual-legend"><span className="qual-key" aria-hidden="true" />Nuevas en la ventana<span className="qual-key is-qualified" aria-hidden="true" />Cualificadas (fecha de la decisión)</p>
        </div>

        <div className="table-wrap" style={{ marginBottom: 20 }}>
          <table className="data-table" data-testid="qualification-table">
            <caption className="card-meta" style={{ textAlign: 'left' }}>Por fuente, en la ventana elegida. «Cualificadas» cuenta decisiones dentro de la ventana, así que puede ser mayor que las nuevas de su misma fila cuando una oferta vieja se decide ahora. Motivo = el descarte más frecuente de esa fuente en la ventana.</caption>
            <thead><tr><th scope="col">Fuente</th><th scope="col">Mercados</th><th scope="col" className="num">Nuevas</th><th scope="col" className="num">Cualificadas</th><th scope="col" className="num">% cualificadas</th><th scope="col" className="num">A humano</th><th scope="col" className="num">Retiradas</th><th scope="col" className="num">Vigentes</th><th scope="col">Motivo dominante</th></tr></thead>
            <tbody>{sources.length ? sources.map(source => {
              const why = dominant(source.reasons);
              return <tr key={`row-${source.source}`}>
                <th scope="row" style={{ fontWeight: 400 }}>{source.source}</th>
                <td className="card-meta">{[...source.markets].map(market => MARKET[market]).join(' · ')}</td>
                <td className="num">{int(source.new)}</td>
                <td className="num">{int(source.approved)}</td>
                <td className="num">{pct(share(source.approved, source.new))}</td>
                <td className="num">{int(source.human)}</td>
                <td className="num">{int(source.withdrawn)}</td>
                <td className="num">{int(source.visible)}</td>
                <td>{why ? `${whyName(why.why)} (${int(why.n)})` : <span className="card-meta">—: sin descartes con motivo guardado</span>}</td>
              </tr>;
            }) : <tr><td colSpan={9} className="card-meta">Sin ofertas de fuentes externas en esta ventana.</td></tr>}</tbody>
          </table>
        </div>

        <div className="dash-two">
          <div className="dash-col">
            <div className="dash-bars" data-testid="qualification-trend" style={{ margin: 0 }}>
              <div className="dash-bars-head"><span className="eyebrow">TENDENCIA, {data.range.bucket === 'dia' ? 'POR DÍA' : 'POR SEMANA'}</span><span className="card-meta">Nuevas y cualificadas en el mismo tramo. La tabla de debajo es la misma serie, en cifras.</span></div>
              <svg viewBox="0 0 320 90" width="100%" role="img" aria-label={`Nuevas y cualificadas por ${data.range.bucket}: ${win.new} nuevas y ${win.approved} cualificadas en la ventana`} style={{ maxWidth: 520, display: 'block' }}>
                {series.map((point, index) => {
                  const slot = 320 / Math.max(1, series.length), bar = Math.max(1, slot * 0.33);
                  const hn = (point.new / peak) * 78, ha = (point.approved / peak) * 78;
                  return <g key={`t-${point.start}`}>
                    <rect x={index * slot + slot * 0.15} y={80 - hn} width={bar} height={hn} fill="var(--sage)" />
                    <rect x={index * slot + slot * 0.15 + bar + 1} y={80 - ha} width={bar} height={ha} fill="var(--accent)" />
                  </g>;
                })}
                <line x1="0" x2="320" y1="80" y2="80" stroke="var(--line)" />
              </svg>
              <p className="qual-legend"><span className="qual-key" aria-hidden="true" />Nuevas<span className="qual-key is-qualified" aria-hidden="true" />Cualificadas</p>
              <details><summary className="card-meta">Ver la serie en tabla</summary>
                <div className="table-wrap"><table className="data-table" data-testid="qualification-series"><caption className="card-meta" style={{ textAlign: 'left' }}>Nuevas y cualificadas por {data.range.bucket}</caption>
                  <thead><tr><th scope="col">{data.range.bucket === 'dia' ? 'Día' : 'Semana desde'}</th><th scope="col" className="num">Nuevas</th><th scope="col" className="num">Cualificadas</th></tr></thead>
                  <tbody>{series.map(point => <tr key={`s-${point.start}`}><th scope="row" style={{ fontWeight: 400 }}>{date(`${point.start}T00:00:00Z`, 'UTC')}</th><td className="num">{int(point.new)}</td><td className="num">{int(point.approved)}</td></tr>)}</tbody></table></div>
              </details>
            </div>
          </div>
          <aside className="dash-col">
            <div className="table-wrap" data-testid="qualification-reasons">
              <table className="data-table"><caption className="card-meta" style={{ textAlign: 'left' }}>Por qué no se cualificaron ({windowLabel}): solo decisiones de reglas que guardaron motivo</caption>
                <thead><tr><th scope="col">Motivo</th><th scope="col" className="num">Ofertas</th></tr></thead>
                <tbody>{reasons.length ? reasons.map(([why, n]) => <tr key={`why-${why}`}><th scope="row" style={{ fontWeight: 400 }}>{whyName(why)}</th><td className="num">{int(n)}</td></tr>) : <tr><td colSpan={2} className="card-meta">Sin descartes con motivo en la ventana: no es lo mismo que «no se descartó nada sin motivo».</td></tr>}</tbody>
              </table>
            </div>
          </aside>
        </div>

        <div style={{ marginTop: 20 }}>
          <span className="eyebrow">FUENTES QUE NO CUALIFICAN</span>
          {stuck.length
            ? <ul style={{ margin: '8px 0 0', paddingLeft: 18, display: 'grid', gap: 6 }} data-testid="qualification-stuck">
              {stuck.map(source => {
                const why = dominant(source.reasons);
                return <li key={`stuck-${source.source}`} className="card-meta" style={{ listStyle: 'disc' }}><strong>{source.source}</strong> — {int(source.new)} nuevas, {int(source.approved)} cualificadas{why ? ` · ${whyName(why.why)} (${int(why.n)})` : ' · sin motivo guardado'}.</li>;
              })}
            </ul>
            : <p className="card-meta">Ninguna fuente con ofertas nuevas se quedó sin cualificar en esta ventana.</p>}
        </div>

        <p className="card-meta" style={{ marginTop: 16, maxWidth: 860 }}>
          Límites declarados, no rellenados: «recibidas en ingesta» incluye duplicados y lo descartado antes de guardar —y solo se lee a 24 h / 7 d—, así que no es «guardadas»; lo descartado antes de guardar no deja fila con fuente; una oferta sin motivo guardado cuenta como «sin motivo».
        </p>
      </>}
  </section>;
}
