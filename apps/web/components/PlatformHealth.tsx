'use client';
import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, RefreshCcw } from 'lucide-react';
import { dateTime as fmt, int, pct } from '../lib/fmt';
import { latestRunHealth, summarizeFreeSources, summarizeSubrequests, summarizeWriteAllowance } from '../lib/platformHealth';

// Salud técnica del motor y de las APIs, con lo que sí está medido y los huecos declarados. No calcula
// latencias ni tasas de error que el backend no guarda: un hueco se escribe, no se rellena con 0.
type Check = { id: string; name: string; status: 'ok' | 'error' | 'not_configured'; detail: string; ms?: number };
type Overview = {
  engine_reason?: 'allowance' | 'timeout' | 'down' | null;
  engine: { last_run?: { day?: string; status?: string; completed_at?: string | null } | null; write_allowance?: unknown; subrequests?: unknown } | null;
  free_sources?: unknown;
  connections?: Check[]; paid?: Check[];
};
const CAUSE: Record<string, string> = {
  allowance: 'motor en pausa por cuota de hosting (429)',
  timeout: 'el motor no responde a tiempo',
  down: 'el motor no responde',
};
const CONN: Record<string, string> = { ok: 'Conectado', error: 'Con fallo', not_configured: 'Sin configurar' };
const RUN: Record<string, string> = { completed: 'Completada', failed: 'Fallida', running: 'En curso', queued: 'En cola', skipped: 'Omitida', deferred: 'Aplazada', truncated: 'Cortada' };
const REASON: Record<string, string> = { month: 'tope del mes', day: 'tope del día', day_unseeded: 'día sin contador completo' };

export default function PlatformHealth({ onSessionLost }: { onSessionLost: () => void }) {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const load = useCallback(() => {
    setBusy(true); setError('');
    fetch('/api/admin/overview', { cache: 'no-store' }).then(async response => {
      const body = await response.json().catch(() => ({}));
      if (response.status === 401 || response.status === 403) onSessionLost();
      if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'No se pudo leer la salud de la plataforma.');
      setData(body as Overview);
    }).catch((e: Error) => { setData(null); setError(e.message); }).finally(() => setBusy(false));
  }, [onSessionLost]);
  useEffect(load, [load]);

  if (busy && !data) return <article className="source-card" data-testid="platform-health" aria-label="Salud de la plataforma"><p className="muted" role="status"><LoaderCircle size={14} className="spin" /> Leyendo presupuesto, cuota y conexiones…</p></article>;
  if (error || !data) return <article className="source-card" data-testid="platform-health" aria-label="Salud de la plataforma"><div className="alert error" role="alert"><span>{error || 'No se pudo leer la salud de la plataforma.'}</span> <button type="button" onClick={load} disabled={busy}><RefreshCcw size={14} /> Reintentar</button></div></article>;

  const run = latestRunHealth(data.engine?.last_run);
  const free = summarizeFreeSources(data.free_sources);
  const quota = summarizeWriteAllowance(data.engine?.write_allowance);
  const sub = summarizeSubrequests(data.engine?.subrequests);
  const engineDown = data.engine === null;
  const runStatus = run.status ? RUN[run.status] ?? run.status : null;
  const freeText = !free ? '— El motor no publica el dato de fuentes gratuitas en esta lectura.'
    : free.pct !== null && free.dando !== null && free.total !== null
      ? `${pct(free.pct, 1)} · ${free.dando}/${free.total} gratuitas dando ofertas (${free.medidas ?? '—'}/${free.total} medidas). Objetivo: superar el 80 %.${free.windowPct !== null ? ` En 7 días: ${pct(free.windowPct, 1)}.` : ''}`
      : `— Sin tasa: ${free.dando ?? '—'}/${free.medidas ?? '—'} medidas${free.sinMedir !== null ? `; ${free.sinMedir} sin medir` : ''}. No se publica porcentaje con cobertura incompleta.`;
  const freeBadge = free?.cumple === true ? ['Cumple', 'status ok'] : free?.cumple === false ? ['No cumple', 'status bad'] : ['Sin veredicto', 'status'];
  const quotaText = !quota || quota.available === false || quota.monthUsed === null
    ? '— No se pudo leer la cuota de escritura del motor.'
    : `${int(quota.monthUsed)} / ${quota.monthMax === null ? '—' : int(quota.monthMax)} escrituras del mes · hoy ${int(quota.dayUsed)} / ${quota.dayMax === null ? 'sin freno diario' : int(quota.dayMax)}${quota.ok === false ? ` · en pausa (${REASON[quota.reason ?? ''] ?? quota.reason ?? 'motivo no declarado'})` : ''}${quota.note ? ` · ${quota.note}` : ''}`;
  const subText = !sub || sub.fetchCost === null || sub.budget === null
    ? '— El motor no publica presupuesto de peticiones en esta lectura.'
    : `${int(sub.fetchCost)} / ${int(sub.budget)} peticiones previstas por pasada · margen D1 ${sub.reserve === null ? '—' : int(sub.reserve)}${sub.deferred ? ` · ${sub.deferred.length} fuente(s) aplazada(s)` : ' · aplazadas sin dato'}`;
  const checks = [...(data.connections ?? []), ...(data.paid ?? [])];
  const quotaKpi = !quota || quota.monthUsed === null || quota.monthMax === null ? '—' : `${int(quota.monthUsed)} / ${int(quota.monthMax)}`;
  const quotaState = quota?.ok === false ? ` · en pausa (${REASON[quota.reason ?? ''] ?? quota.reason ?? 'motivo no declarado'})` : '';

  return <article className="source-card" data-testid="platform-health" aria-label="Salud de la plataforma" style={{ marginBottom: 20 }}>
    <div className="card-head">
      <div><span className="eyebrow">SALUD TÉCNICA Y LÍMITES</span><h3 style={{ fontSize: 18, marginTop: 4 }}>Motor, cuota y conexiones</h3></div>
      <button type="button" onClick={load} disabled={busy} aria-label="Volver a leer la salud de la plataforma">{busy ? <LoaderCircle size={14} className="spin" /> : <RefreshCcw size={14} />} Actualizar</button>
    </div>
    <p className="card-meta" style={{ margin: '4px 0 10px' }}>Solo lo que el motor y las sondas publican ahora. La antigüedad se mide contra 26 h; un dato ausente es «—» con su causa.</p>
    <div className="stat-strip" data-testid="platform-kpis">
      <span><strong>{engineDown ? '—' : run.day ?? '—'}</strong>última pasada{engineDown ? ` (${CAUSE[data.engine_reason ?? 'down'] ?? 'motor sin datos'})` : run.status ? ` · ${runStatus}` : ''}{run.stale === true ? ' · desactualizada (>26 h)' : run.stale === false ? ' · fresca' : ''}{run.completedAt ? ` · ${fmt(run.completedAt)}` : ''}</span>
      <span>Fuentes gratuitas: <span className={freeBadge[1]}>{freeBadge[0]}</span> <strong>{free?.pct != null ? pct(free.pct, 1) : '—'}</strong>{free?.pct != null && free.windowPct !== null ? ` · 7 días ${pct(free.windowPct, 1)}` : ''}</span>
      <span><strong>{quotaKpi}</strong> escrituras del mes{quotaState}</span>
      <span><strong>{sub?.deferred ? sub.deferred.length : '—'}</strong>aplazadas en la última pasada</span>
    </div>
    <ul className="plain-list" style={{ marginTop: 0 }}>
      <li><strong>Fuentes gratuitas:</strong> <span data-testid="platform-free">{freeText}</span>{free?.completa === false ? <> <span className="status">Cobertura incompleta</span></> : null}{free?.alerta ? <span className="card-meta" style={{ display: 'block' }}>{free.alerta}</span> : null}</li>
      <li><strong>Cuota de escritura:</strong> {quotaText}</li>
      <li><strong>Presupuesto de peticiones:</strong> {subText}{sub?.deferred && sub.deferred.length > 0 ? <span className="card-meta" style={{ display: 'block' }}>Aplazadas: {sub.deferred.join(', ')}</span> : null}</li>
    </ul>
    <details style={{ marginTop: 10 }}>
      <summary className="card-meta">Conexiones y última sonda ({checks.length})</summary>
      {checks.length === 0
        ? <p className="card-meta" role="status">No se recibió ninguna conexión en esta lectura.</p>
        : <div className="table-wrap"><table className="data-table" data-testid="platform-checks" style={{ minWidth: 680 }}>
          <caption className="card-meta" style={{ textAlign: 'left' }}>Estado guardado de cada conexión. La latencia solo existe cuando la sonda la mide; «—» no es 0 ms.</caption>
          <thead><tr><th scope="col">Conexión</th><th scope="col">Estado</th><th scope="col" className="num">Latencia</th><th scope="col">Detalle</th></tr></thead>
          <tbody>{checks.map(c => <tr key={`${c.id}-${c.name}`}>
            <th scope="row" style={{ fontWeight: 400 }}><strong>{c.name}</strong></th>
            <td><span className={c.status === 'ok' ? 'status ok' : c.status === 'error' ? 'status bad' : 'status'}>{CONN[c.status] ?? c.status}</span></td>
            <td className="num">{typeof c.ms === 'number' && Number.isFinite(c.ms) ? `${int(Math.round(c.ms))} ms` : '—'}</td>
            <td>{c.detail}</td>
          </tr>)}</tbody>
        </table></div>}
    </details>
    <div style={{ marginTop: 12 }}>
      <div className="inline-hint" data-testid="platform-gaps">
        <strong>Huecos de medición (no se inventan):</strong> latencia p50/p95/p99 y tasa de error por API; cuotas o límites 429 por proveedor más allá del gasto y del tope del motor; historial de fallos de ingesta, jobs caídos y degradación temporal. Hoy solo hay una sonda puntual (latencia de Supabase Auth), el último run y el registro de incidencias de fuentes. Para cubrirlos hace falta guardar telemetría por llamada (fecha, proveedor, ruta, estado, ms, código) y ejecutar una sonda periódica.
      </div>
    </div>
  </article>;
}
