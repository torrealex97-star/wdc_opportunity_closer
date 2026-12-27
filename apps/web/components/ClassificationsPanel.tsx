'use client';
import { useEffect, useState } from 'react';
import { BrainCircuit, LoaderCircle, RefreshCcw } from 'lucide-react';
import { request } from './client';
import { dateTime, dec, int } from '../lib/fmt';
import { ROLE_LABELS } from '../lib/vocabulary';
import type { components } from '../../../packages/contracts/api';

type Item = components['schemas']['ClassificationItem'];
type List = components['schemas']['ClassificationList'];
type Status = components['schemas']['ClassificationStatus'];
const PAGE_SIZE = 25;
const FAMILIES: Record<string, string> = { ...ROLE_LABELS, not_sales: 'No comercial', uncertain: 'Sin base para decidir' };
const STATES: Record<string, string> = { queued: 'En cola', running: 'Clasificando', completed: 'Completada', failed: 'Fallida', uncertain: 'Interrumpida' };
const date = dateTime;

// Admin overview of every AI classification: state, family, evidence, cost signals.
// Nothing here silently treats the model as truth; failures stay visible.
export default function ClassificationsPanel() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  function refresh(nextOffset = offset) {
    setBusy(true); setError(''); setItems(null); setTotal(null); setStatus(null);
    Promise.all([request<List>(`ai/classifications?limit=${PAGE_SIZE}&offset=${nextOffset}`), request<Status>('ai/classification')])
      .then(([list, s]) => { setItems(list.items); setTotal(list.total); setOffset(nextOffset); setStatus(s); setError(''); })
      .catch(e => { setItems(null); setTotal(null); setStatus(null); setError((e as Error).message); })
      .finally(() => setBusy(false));
  }
  useEffect(() => { refresh(0); /* eslint-disable-line react-hooks/exhaustive-deps */ }, []);
  const list = items ?? [];
  const completed = list.filter(i => i.status === 'completed');
  const failed = list.filter(i => ['failed', 'uncertain'].includes(i.status));
  const tokens = list.reduce((sum, i) => sum + (i.usage?.input_tokens || 0) + (i.usage?.output_tokens || 0), 0);
  return <section aria-label="Clasificaciones IA">
    {error && <div className="alert error" role="alert"><span>{error}</span> <button onClick={() => refresh(offset)} disabled={busy}><RefreshCcw size={14} /> Reintentar</button></div>}
    <div className="run-progress classification-summary">
      <strong>Motor: {status ? <>{status.enabled ? 'activado' : 'desactivado'} <span className="muted">· {status.has_token ? 'clave guardada' : 'sin clave'}</span> · {status.model} · {status.used_today}/{status.daily_limit} hoy</> : '— sin lectura'}</strong>
      <span className="muted" role="status" data-testid="classification-summary">{items ? `${completed.length} completadas · ${failed.length} con aviso · ${int(tokens)} tokens en esta página` : '— completadas · — con aviso · — tokens (cargando o sin lectura)'}</span>
      <div className="source-actions"><button disabled={busy} onClick={() => refresh(offset)}><RefreshCcw size={15} /> Actualizar</button></div>
    </div>
    {total !== null && <div className="source-actions" style={{ justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
      <span className="card-meta" role="status" data-testid="classification-range">Mostrando {list.length ? offset + 1 : 0}–{offset + list.length} de {total}{offset + list.length < total ? ' · hay más: usa Anterior/Siguiente' : ''}.</span>
      <span style={{ display: 'flex', gap: 8 }}>
        <button disabled={busy || offset === 0} onClick={() => refresh(Math.max(0, offset - PAGE_SIZE))}>Anterior</button>
        <button disabled={busy || offset + list.length >= total} onClick={() => refresh(offset + PAGE_SIZE)}>Siguiente</button>
      </span>
    </div>}
    {busy && !items && !error && <p className="muted" role="status"><LoaderCircle size={14} className="spin" /> Cargando clasificaciones…</p>}
    {!busy && !error && items && !items.length ? <div className="empty"><BrainCircuit size={32} strokeWidth={1.3} /><h3>Todavía no hay clasificaciones.</h3><p>Usa «Clasificar con IA» en el detalle de una oferta cuyo título no encaje en el vocabulario.</p></div> :
      items && <div className="job-list">{items.map(item => <article className="job-row" key={item.id}>
        <div className="company-monogram" aria-hidden="true">{item.company.slice(0, 2).toUpperCase()}</div>
        <div className="job-info">
          <div className="job-company">{item.company} <span>· {date(item.created_at)} · {item.provider}/{item.model}</span></div>
          <span className="job-title" style={{ cursor: 'default' }}>{item.title}</span>
          <div className="job-signals">
            <span className={`source-tag ${item.status === 'completed' ? 'ok' : ''}`}>{STATES[item.status] || item.status}</span>
            {item.result && <span className="source-tag family">{FAMILIES[item.result.role_family] || item.result.role_family}</span>}
            {item.result && <span className="source-tag">confianza {item.result.confidence}</span>}
            {item.latency_ms != null && <span className="source-tag">{dec(item.latency_ms / 1000, 1)} s</span>}
            {item.usage && <span className="source-tag">{(item.usage.input_tokens || 0) + (item.usage.output_tokens || 0)} tokens</span>}
          </div>
          {item.result?.reason && <p className="muted" style={{ marginTop: 8, fontSize: 12 }}>{item.result.reason}</p>}
          {item.result?.evidence && <blockquote className="classification-evidence">“{item.result.evidence}”</blockquote>}
          {item.status !== 'completed' && item.proposed && <p className="muted" style={{ marginTop: 8, fontSize: 12 }}><strong>Familia propuesta (no validada, para revisión humana):</strong> {FAMILIES[item.proposed.role_family || ''] || item.proposed.role_family} · confianza {item.proposed.confidence} · cita propuesta: “{item.proposed.evidence}”</p>}
          {item.error && <p className="review-tag" style={{ marginTop: 6 }}>{item.error}</p>}
        </div>
      </article>)}</div>}
  </section>;
}
