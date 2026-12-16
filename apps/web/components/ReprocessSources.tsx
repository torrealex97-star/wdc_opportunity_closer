'use client';
import { useState } from 'react';
import { Check, LoaderCircle, RefreshCcw } from 'lucide-react';
import { REPROCESS_BATCH_LIMIT, runReprocessBatches, type ReprocessRequest, type ReprocessSummary, type ReprocessTotals } from '../lib/reprocessRun';

const count = new Intl.NumberFormat('es');

function ChangeDetail({ totals }: { totals: ReprocessTotals }) {
  const fields = Object.entries(totals.by_change).sort((a, b) => b[1] - a[1]);
  const sources = Object.entries(totals.by_source).sort((a, b) => b[1] - a[1]);
  return <>
    {fields.length > 0 && <p className="card-meta"><strong>Campos que cambian:</strong> {fields.map(([key, value]) => `${key} (${count.format(value)})`).join(' · ')}</p>}
    {sources.length > 0 && <p className="card-meta"><strong>Por fuente:</strong> {sources.map(([key, value]) => `${key} (${count.format(value)})`).join(' · ')}</p>}
    {totals.samples.length > 0 && <details style={{ marginTop: 8 }}>
      <summary>Ver {Math.min(5, totals.samples.length)} ejemplo(s) del cambio</summary>
      <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{totals.samples.slice(0, 5).map(sample => <li key={sample.id}>
        <strong>{sample.title}</strong>
        <span className="card-meta"> · {sample.source} · {Object.keys(sample.after).map(key => `${key}: ${JSON.stringify(sample.before[key] ?? null)} → ${JSON.stringify(sample.after[key] ?? null)}`).join(', ')}</span>
      </li>)}</ul>
    </details>}
  </>;
}

// Botón de Fuentes (solo propietario): primero enseña el resultado en seco y no escribe nada; cuando
// el propietario confirma, aplica por lotes siguiendo el cursor de la API. El estado editorial no
// se envía ni se modifica.
export default function ReprocessSources({ owner, onSessionLost }: { owner: boolean; onSessionLost: () => void }) {
  const [phase, setPhase] = useState<'idle' | 'dry' | 'preview' | 'apply' | 'done'>('idle');
  const [preview, setPreview] = useState<ReprocessTotals | null>(null);
  const [result, setResult] = useState<ReprocessTotals | null>(null);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [cancelled, setCancelled] = useState(false);

  async function post(body: ReprocessRequest): Promise<ReprocessSummary> {
    const response = await fetch('/api/admin/external', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({})) as Partial<ReprocessSummary> & { detail?: string };
    if (response.status === 401 || response.status === 403) onSessionLost();
    if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'No se pudo reprocesar las ofertas guardadas.');
    if (typeof data.scanned !== 'number' || typeof data.changed !== 'number' || !data.by_change) {
      throw new Error('La respuesta del reproceso no trae el resumen esperado.');
    }
    return data as ReprocessSummary;
  }

  async function dryRun() {
    setPhase('dry'); setError(''); setCancelled(false); setPreview(null); setResult(null); setProgress('Revisando en seco…');
    try {
      const totals = await runReprocessBatches(post, {
        dryRun: true, limit: REPROCESS_BATCH_LIMIT,
        onBatch: ({ batch, totals: seen }) => setProgress(`En seco: lote ${count.format(batch)} · ${count.format(seen.scanned)} revisadas, ${count.format(seen.changed)} cambiarían.`),
      });
      setPreview(totals); setPhase('preview');
      setProgress(`Vista en seco lista: ${count.format(totals.scanned)} revisadas en ${count.format(totals.batches)} lote(s), ${count.format(totals.changed)} cambiarían.`);
    } catch (err) {
      setPhase('idle'); setProgress(''); setError((err as Error).message);
    }
  }

  async function apply() {
    if (!preview) return;
    setPhase('apply'); setError(''); setCancelled(false); setResult(null); setProgress('Aplicando por lotes…');
    try {
      const totals = await runReprocessBatches(post, {
        dryRun: false, limit: REPROCESS_BATCH_LIMIT,
        onBatch: ({ batch, totals: seen }) => setProgress(`Aplicando: lote ${count.format(batch)} · ${count.format(seen.updated)} actualizadas de ${count.format(seen.scanned)} revisadas.`),
      });
      setResult(totals); setPhase('done');
      setProgress(`Aplicado: ${count.format(totals.updated)} ofertas actualizadas en ${count.format(totals.batches)} lote(s); ${count.format(totals.scanned)} revisadas.`);
    } catch (err) {
      setPhase('preview'); setProgress(''); setError((err as Error).message);
    }
  }

  function cancel() {
    setPhase('idle'); setPreview(null); setProgress(''); setError(''); setCancelled(true);
  }

  if (!owner) return null;

  return <section className="source-card" data-testid="reprocess-sources" aria-label="Reprocesar ofertas guardadas" style={{ margin: '12px 0 20px' }}>
    <div className="card-head"><div><span className="eyebrow">SOLO PROPIETARIO</span><h3>Reprocesar ofertas guardadas</h3></div></div>
    <p className="card-meta">Recalcula rol, mercado, España, puntuación y moneda de las ofertas vivas con las reglas actuales. Primero se revisa en seco y no se aplica nada hasta que confirmes. No cambia el estado editorial.</p>
    <div className="card-actions" style={{ marginTop: 10 }}>
      <button type="button" className="primary" data-testid="reprocess-dry-run" disabled={phase === 'dry' || phase === 'apply'} onClick={() => void dryRun()}>
        {phase === 'dry' ? <LoaderCircle size={14} className="spin" /> : <RefreshCcw size={14} />} Reprocesar en seco
      </button>
    </div>
    {error && <div className="alert error" role="alert" data-testid="reprocess-error" style={{ marginTop: 10 }}><span>{error}</span></div>}
    {cancelled && phase === 'idle' && <p className="inline-hint" role="status" data-testid="reprocess-cancelled">Aplicación cancelada: no se ha cambiado nada.</p>}
    {progress && <p className="inline-hint" role="status" data-testid="reprocess-status" style={{ marginTop: 8 }}>
      {phase === 'dry' || phase === 'apply' ? <LoaderCircle size={12} className="spin" /> : <Check size={12} />} {progress}
    </p>}
    {preview && phase === 'preview' && <div data-testid="reprocess-preview" style={{ marginTop: 12 }}>
      <div className="stat-strip" data-testid="reprocess-preview-summary" style={{ margin: 0 }}>
        <span><strong>{count.format(preview.scanned)}</strong>revisadas</span>
        <span><strong>{count.format(preview.changed)}</strong>cambiarían</span>
        <span><strong>{count.format(preview.batches)}</strong>lote(s)</span>
        {preview.truncated && <span><strong>{preview.next_after ?? '—'}</strong>cursor pendiente</span>}
      </div>
      <ChangeDetail totals={preview} />
      {preview.truncated && <p className="inline-hint">La vista en seco se cortó antes de recorrer todas las ofertas; al confirmar se aplicará por lotes con el cursor.</p>}
      <div className="card-actions" style={{ marginTop: 10 }}>
        <button type="button" className="primary" data-testid="reprocess-apply" onClick={() => void apply()}>Confirmar y aplicar por lotes</button>
        <button type="button" data-testid="reprocess-cancel" onClick={cancel}>Cancelar</button>
      </div>
      <p className="card-meta">Se aplicará en lotes de hasta {count.format(REPROCESS_BATCH_LIMIT)} ofertas, siguiendo el cursor hasta el final. No modifica el estado editorial.</p>
    </div>}
    {result && <div data-testid="reprocess-result" style={{ marginTop: 12 }}>
      <div className="stat-strip" data-testid="reprocess-result-summary" style={{ margin: 0 }}>
        <span><strong>{count.format(result.updated)}</strong>actualizadas</span>
        <span><strong>{count.format(result.scanned)}</strong>revisadas</span>
        <span><strong>{count.format(result.batches)}</strong>lote(s)</span>
        <span><strong>{count.format(result.failed_writes)}</strong>fallos de escritura</span>
      </div>
      <ChangeDetail totals={result} />
      {result.failed_writes > 0 && <p className="inline-hint" role="status">Algunas escrituras fallaron; puedes repetir el reproceso más tarde (es idempotente).</p>}
      {result.truncated && <p className="inline-hint" role="status">Se detuvo antes del final{result.next_after ? `; cursor pendiente: ${result.next_after}` : ''}. Vuelve a lanzar el reproceso para continuar.</p>}
      <p className="card-meta">El estado editorial no se ha tocado.</p>
    </div>}
  </section>;
}
