'use client';
import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { cost, money, unit, usd } from '../lib/money';
import { dec, int } from '../lib/fmt';
import { providerBreakdown, providerTotals, type SourceRow } from '../lib/sourceScorecard';

// Qué rinde cada proveedor: gasto histórico ya registrado entre las candidaturas de sus ofertas (mismo dato que «Resultados por fuente»).
type PerfPayload = {
  rows: SourceRow[]; truncated: boolean;
  cost: { fx: { eur_per_usd: number; source: 'EUR_PER_USD' | 'BCE'; date: string | null } | null; error: string | null; unattributed_usd: number | null; note: string };
};
export default function ProviderReturns({ items, onSessionLost }: { items: Array<{ provider: string; name: string; configured: boolean }>; onSessionLost: () => void }) {
  const [perf, setPerf] = useState<PerfPayload | null>(null), [perfError, setPerfError] = useState('');
  // El gasto no se estima: se lee el importe ya registrado. Si falla, se dice y no se pinta 0.
  useEffect(() => {
    fetch('/api/admin/source-scorecard', { cache: 'no-store' }).then(async response => {
      const body = await response.json().catch(() => ({})) as PerfPayload & { detail?: string };
      if (response.status === 401 || response.status === 403) onSessionLost();
      if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'No se pudo leer el gasto por proveedor.');
      setPerf(body);
    }).catch((err: Error) => setPerfError(err.message));
  }, [onSessionLost]);
  const providers = perf ? providerBreakdown(perf.rows, items) : [], perfTotals = providerTotals(providers);
  return <>
    {perfError
      ? <div className="alert error" role="alert"><span>{perfError}</span></div>
      : !perf
        ? <p className="muted"><LoaderCircle size={14} className="spin" /> Leyendo gasto registrado y candidaturas…</p>
        : <>
          <div className="source-dashboard" data-testid="provider-dashboard">
            <article className="dash-kpi is-money"><span className="eyebrow">GASTO REGISTRADO</span><strong>{money(perfTotals.cost_eur)}{perfTotals.cost_partial ? '*' : ''}</strong><p>{usd(perfTotals.cost_usd)} registrados · {perfTotals.funded} de {perfTotals.providers} proveedores con importe</p></article>
            <article className="dash-kpi"><span className="eyebrow">€ POR ENVÍO</span><strong>{unit(perfTotals.per_send_eur)}</strong><p>Coste registrado entre {int(perfTotals.sent)} enviadas (incluye las de fuentes gratuitas)</p></article>
            <article className="dash-kpi"><span className="eyebrow">€ POR ENTREVISTA</span><strong>{unit(perfTotals.per_interview_eur)}</strong><p>{int(perfTotals.interviews)} entrevistas y ofertas de esas candidaturas</p></article>
          </div>
          <div className="scorecard-scroll" style={{ marginBottom: 22 }}>
            <table className="scorecard-table" data-testid="provider-table">
              <caption>Histórico por proveedor. Coste desde `apify_runs.cost_usd` y notas de SerpApi; las claves oficiales salen en «—».</caption>
              <thead>
                <tr>
                  <th scope="col">Proveedor</th>
                  <th scope="col">Clave</th>
                  <th scope="col" title="Importe ya registrado, convertido a euros con el tipo del BCE">Gasto (€)</th>
                  <th scope="col" title="Anuncios vivos que trajeron sus fuentes">Vivos</th>
                  <th scope="col">Enviadas</th>
                  <th scope="col">Entrevistas</th>
                  <th scope="col" title="Gasto registrado dividido por candidaturas enviadas a sus ofertas">€ / envío</th>
                  <th scope="col" title="Gasto registrado dividido por entrevistas (incluye ofertas)">€ / entrevista</th>
                </tr>
              </thead>
              <tbody>
                {providers.map(row => <tr key={`provider-${row.provider}`}>
                  <th scope="row">{row.name}{row.sources ? <span className="card-meta" style={{ display: 'block' }}>{row.sources} fuente{row.sources === 1 ? '' : 's'}</span> : null}</th>
                  <td>{row.configured ? <span className="status ok">Con clave</span> : <span className="status">Sin clave</span>}</td>
                  <td title={row.cost_reason === 'sin_coste' ? 'Sin importe registrado para este proveedor (no significa que sea gratis).' : row.cost_reason === 'sin_tipo_de_cambio' ? `Registrado ${usd(row.cost_usd)}, pero falta el tipo de cambio para pasarlo a euros.` : undefined}>{cost(row.cost_eur)}{row.cost_partial && row.cost_eur !== null ? '*' : ''}</td>
                  <td>{int(row.ingested)}</td>
                  <td>{row.sent}</td>
                  <td>{row.interviews}</td>
                  <td title={row.cost_eur === null ? 'Sin gasto registrado: no hay importe que repartir.' : row.sent === 0 ? 'Sin envíos: no hay denominador.' : undefined}>{unit(row.per_send_eur)}</td>
                  <td title={row.cost_eur === null ? 'Sin gasto registrado: no hay importe que repartir.' : row.interviews === 0 ? 'Sin entrevistas: no hay denominador.' : undefined}>{unit(row.per_interview_eur)}</td>
                </tr>)}
              </tbody>
            </table>
          </div>
          <p className="card-meta" data-testid="provider-source-note">Las candidaturas cuentan por la fuente guardada al marcarlas, también las del motor; si falta, se cruzan con la oferta externa.</p>
          {!providers.some(row => row.cost_usd !== null || row.sent > 0 || row.ingested !== null) && <p className="card-meta">Todavía no hay gasto ni candidaturas atribuibles a un proveedor: la tabla se llenará en cuanto el motor recoja con una API y una alumna envíe desde sus ofertas.</p>}
          {perf.truncated && <p className="inline-hint">Se leyó hasta el tope de candidaturas: el rendimiento es un mínimo, no el total.</p>}
          {perf.cost.error && <p className="inline-hint" role="alert">{perf.cost.error}</p>}
          {perf.cost.unattributed_usd !== null && perf.cost.unattributed_usd > 0 && <p className="card-meta">{usd(perf.cost.unattributed_usd)} de Apify no se pudieron atribuir a una fuente (su actor ya no está en la tabla) y no están en la columna de gasto.</p>}
          {perfTotals.cost_partial && <p className="card-meta">* Gasto mínimo: alguna ejecución no informó su importe, así que el total real puede ser mayor.</p>}
          {perf.cost.fx
            ? <p className="card-meta">Tipo de cambio: 1 USD = {dec(perf.cost.fx.eur_per_usd, 4)} € ({perf.cost.fx.source === 'BCE' ? `BCE${perf.cost.fx.date ? `, ${perf.cost.fx.date}` : ''}` : 'fijado en EUR_PER_USD'}).</p>
            : <p className="card-meta">Sin tipo de cambio EUR/USD: el gasto queda en dólares registrados y las columnas en € en «—».</p>}
        </>}
  </>;
}
