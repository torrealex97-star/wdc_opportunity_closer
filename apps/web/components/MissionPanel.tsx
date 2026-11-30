'use client';
import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, RefreshCcw } from 'lucide-react';
import type { Mission, Status, Tab } from '../lib/missionMetrics';
import { FAIL_LABEL } from '../lib/missionMetrics';
import { CAUSE_LABEL, STATE_LABEL } from '../lib/sourceIncidents';

// MISIÓN del panel de administración: «la academia que más y mejores ofertas de closer —remoto, en español, de cualquier país y de menos
// de 10 días— da a sus alumnas, al menor coste». Un solo sitio para MEDIR (KPIs y tendencia), REVISAR (por fuente y por término), ver
// ANOMALÍAS y decidir los PRÓXIMOS AJUSTES. Reglas de `dashboard-design`: sin dato = «—» con su causa, error ≠ vacío (con reintentar),
// color nunca como única señal (la severidad va escrita), barras con base en 0 y tabla alternativa. Las definiciones viven en
// `lib/missionMetrics.ts`; esta pieza solo las pinta.
const day = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const label = (iso: string) => day.format(new Date(`${iso}T00:00:00Z`));
const usd = new Intl.NumberFormat('es', { style: 'currency', currency: 'USD', maximumFractionDigits: 3 });
const num = new Intl.NumberFormat('es', { maximumFractionDigits: 1 });
const dash = (v: number | null, f: (n: number) => string = n => String(n)) => v === null ? '—' : f(v);
const delta = (cur: number | null, prev: number | null) => cur === null || prev === null ? '—' : cur === prev ? '=' : `${cur > prev ? '+' : '−'}${Math.abs(cur - prev)}`;

// Barras apiladas con base en 0: closer (burdeos) y comercial (tinta) — dos series de alto contraste mutuo, y la leyenda las escribe.
function Bars({ days, closer, comercial }: { days: string[]; closer: number[]; comercial: number[] }) {
  const W = 560, H = 120, PAD = 22, totals = closer.map((c, i) => c + comercial[i]), max = Math.max(1, ...totals), slot = W / days.length, bar = Math.max(4, slot - 6);
  const total = totals.reduce((a, b) => a + b, 0), peak = totals.indexOf(Math.max(...totals));
  return <svg viewBox={`0 0 ${W} ${H + PAD}`} role="img" width="100%" style={{ maxWidth: W, display: 'block' }}
    aria-label={`Ofertas válidas nuevas por día del ${label(days[0])} al ${label(days.at(-1) as string)}: ${total} en total${total ? `, máximo ${totals[peak]} el ${label(days[peak])}` : ''}.`}>
    <line x1="0" y1={H} x2={W} y2={H} stroke="var(--line)" strokeWidth="1" />
    <text x="0" y="10" fontSize="11" fill="var(--secondary)">{max}</text>
    {totals.map((t, i) => { const hc = (closer[i] / max) * (H - 18), hm = (comercial[i] / max) * (H - 18); return <g key={days[i]}>
      <rect x={i * slot + (slot - bar) / 2} y={H - hc} width={bar} height={hc} fill="var(--accent)"><title>{`${label(days[i])}: ${closer[i]} closer`}</title></rect>
      <rect x={i * slot + (slot - bar) / 2} y={H - hc - hm} width={bar} height={hm} fill="var(--ink)"><title>{`${label(days[i])}: ${comercial[i]} comercial`}</title></rect>
      {i === peak && t > 0 && <text x={i * slot + slot / 2} y={H - hc - hm - 4} fontSize="11" fontWeight="600" textAnchor="middle" fill="var(--ink)">{t}</text>}
    </g>; })}
    <text x="0" y={H + 16} fontSize="11" fill="var(--secondary)">{label(days[0])}</text>
    <text x={W} y={H + 16} fontSize="11" textAnchor="end" fill="var(--secondary)">{label(days.at(-1) as string)}</text>
  </svg>;
}

const STATUS_LABEL: Record<Status, string> = { sin_datos: 'Sin datos', atencion: 'Atención', vigilar: 'Vigilar', en_marcha: 'En marcha' };
const TAB_LABEL: Record<Tab, string> = { external: 'ofertas externas', apify: 'Apify', sources: 'fuentes', apis: 'APIs y topes', engine: 'motor' };

export default function MissionPanel({ onSessionLost, go }: { onSessionLost: () => void; go?: (tab: Tab) => void }) {
  const [m, setM] = useState<Mission | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const load = useCallback(() => {
    setBusy(true); setError('');
    fetch('/api/admin/mission', { cache: 'no-store' }).then(async r => { const d = await r.json().catch(() => ({})); if (r.status === 401) onSessionLost(); if (!r.ok) throw new Error(d.detail ?? 'No se pudieron leer las métricas de la misión.'); setM(d as Mission); })
      .catch((e: Error) => { setM(null); setError(e.message); }).finally(() => setBusy(false));
  }, [onSessionLost]);
  useEffect(load, [load]);

  if (busy && !m) return <p className="muted" role="status"><LoaderCircle size={14} className="spin" /> Leyendo las métricas de la misión…</p>;
  if (error || !m) return <div className="alert error" role="alert" data-testid="mission-error"><span>{error || 'No se pudieron leer las métricas de la misión.'}</span> <button onClick={load} disabled={busy}><RefreshCcw size={14} /> Reintentar</button></div>;

  const t = m.today, y = m.yesterday, w = m.last7, p = m.prev7;
  const f = m.funnel7;
  const g = m.grades7 ?? null, inc = m.incidents ?? null;
  const failText = f ? Object.entries(f.fails).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${FAIL_LABEL[k] ?? k}: ${n}`).join(' · ') : '';
  return <article className="source-card" style={{ marginBottom: 20 }} data-testid="mission" aria-label="Misión: ofertas de closer">
    <div className="card-head"><div><span className="eyebrow">MISIÓN</span><h3 style={{ fontSize: 18, marginTop: 4 }}>Más y mejores ofertas de closer: remoto, en español, de menos de 10 días, al menor coste</h3></div>
      <button type="button" onClick={load} disabled={busy} aria-label="Recalcular las métricas de la misión">{busy ? <LoaderCircle size={14} className="spin" /> : <RefreshCcw size={14} />} Recalcular</button></div>
    <p className="mission-verdict" data-testid="mission-status" data-status={m.status} role="status" style={{ display: 'flex', gap: 8, alignItems: 'center', margin: '8px 0' }}><span className={m.status === 'atencion' ? 'status bad' : m.status === 'en_marcha' ? 'status ok' : 'status'}>{STATUS_LABEL[m.status]}</span> <strong>{m.headline}</strong></p>
    <p className="card-meta">Válida = closer o comercial, aprobada, con señal de remoto/online, en español y publicada hace menos de 10 días (una oferta sin fecha no cuenta). Día = UTC, por fecha en que se vio por primera vez.</p>

    <div className="stat-strip" data-testid="mission-kpis" style={{ margin: '8px 0 0' }}>
      <span><strong>{dash(t.valid)}</strong>válidas nuevas hoy ({dash(y.valid)} ayer)</span>
      <span><strong>{dash(w.valid)}</strong>válidas en 7 días ({dash(p.valid)} los 7 anteriores: {delta(w.valid, p.valid)})</span>
      <span><strong>{dash(t.cost, usd.format)}</strong>coste de hoy{t.cost === null ? ': hay ejecuciones sin importe o no se pudo leer' : ''}</span>
      <span><strong>{dash(t.cpov, usd.format)}</strong>coste por oferta válida hoy{t.cpov === null ? (t.valid === 0 ? ': sin válidas' : ': sin coste conocido') : ''}</span>
      <span><strong>{dash(w.cpov, usd.format)}</strong>coste por válida en 7 días ({dash(p.cpov, usd.format)} antes)</span>
      <span><strong>{dash(t.dupPct, n => `${n} %`)}</strong>duplicados evitados hoy (estimado){t.dupPct === null ? ': sin ingestas hoy' : ''}</span>
      <span data-testid="mission-grades"><strong>{g ? `${g.A} · ${g.B} · ${g.C}` : '—'}</strong>A · B · C en 7 días{g ? '' : ': no se pudieron leer las ofertas'}</span>
    </div>
    <p className="card-meta" style={{ margin: '4px 0 0' }}>A = válida con remuneración publicada · B = válida sin remuneración publicada · C = solo le falta la fecha de publicación (pendiente, no entra en el listado verificado).</p>

    {m.gaps.length > 0 && <div className="alert" role="status" data-testid="mission-gaps"><span>Datos incompletos: {m.gaps.join(' ')}</span></div>}

    <h4 style={{ marginTop: 16 }}>Qué atender ahora</h4>
    {m.anomalies.length === 0 ? <p className="card-meta" data-testid="mission-no-anomalies">Nada urgente: ninguna regla se dispara (caída del día, fuente que gasta sin dar válidas, coste por válida duplicado, duplicados ≥ 80 %, término agotado, frescura no verificable).</p>
      : <ul className="plain-list" data-testid="mission-anomalies">{m.anomalies.map(a => <li key={a.id} data-severity={a.severity} style={{ display: 'grid', gap: 4 }}>
          <span><span className={a.severity === 'alta' ? 'status bad' : 'status'}>{a.severity === 'alta' ? 'Alta' : a.severity === 'media' ? 'Media' : 'Info'}</span> <strong>{a.title}.</strong></span>
          <span className="card-meta" style={{ margin: 0 }}>{a.evidence}</span>
          <span><strong>Qué hacer:</strong> {a.fix}{go && <> <button type="button" onClick={() => go(a.tab)} aria-label={`Abrir ${TAB_LABEL[a.tab]}: ${a.title}`}>Abrir {TAB_LABEL[a.tab]}</button></>}</span></li>)}</ul>}

    <h4 style={{ marginTop: 16 }}>Tendencia: válidas por día (14 días)</h4>
    <p className="card-meta" style={{ margin: '0 0 4px' }}><span style={{ color: 'var(--accent)' }}>■</span> closer · <span style={{ color: 'var(--ink)' }}>■</span> comercial</p>
    <Bars days={m.series.days} closer={m.series.closer} comercial={m.series.comercial} />
    <details style={{ marginTop: 8 }}><summary className="card-meta">Ver tabla por día</summary>
      <div className="table-wrap"><table className="data-table" data-testid="mission-days"><caption className="card-meta" style={{ textAlign: 'left' }}>Válidas, coste y duplicados por día</caption>
        <thead><tr><th scope="col">Día</th><th scope="col" className="num">Closer</th><th scope="col" className="num">Comercial</th><th scope="col" className="num">Coste</th><th scope="col" className="num">Duplicados (est.)</th></tr></thead>
        <tbody>{m.series.days.map((d, i) => <tr key={d}><th scope="row" style={{ fontWeight: 400 }}>{label(d)}</th><td className="num">{m.series.closer[i]}</td><td className="num">{m.series.comercial[i]}</td><td className="num">{dash(m.series.cost[i], usd.format)}</td><td className="num">{dash(m.series.dupPct[i], n => `${n} %`)}</td></tr>)}</tbody></table></div></details>

    {f && <p className="card-meta" data-testid="mission-funnel">Últimos 7 días: {f.approved} aprobadas de closer/comercial, {f.valid} cumplen los 5 criterios ({f.closer} closer · {f.comercial} comercial). {failText ? `Por qué las demás no cuentan (una oferta puede fallar en varios): ${failText}.` : ''}</p>}

    <h4 style={{ marginTop: 16 }}>Próximos ajustes</h4>
    {m.adjustments.length === 0 ? <p className="card-meta" data-testid="mission-no-adjustments">Sin ajustes propuestos: ninguna regla se dispara con los datos de hoy.</p>
      : <ol data-testid="mission-adjustments">{m.adjustments.map(a => <li key={a.id}><strong>{a.action}.</strong> <span className="card-meta">{a.why}</span></li>)}</ol>}

    <h4 style={{ marginTop: 16 }}>Por fuente (7 días)</h4>
    {m.sources.length === 0 ? <p className="card-meta">Sin actividad por fuente en los últimos 7 días.</p> :
      <div className="table-wrap"><table className="data-table" data-testid="mission-sources"><caption className="card-meta" style={{ textAlign: 'left' }}>Válidas, coste y coste por oferta válida por fuente; ± frente a los 7 días anteriores</caption>
        <thead><tr><th scope="col">Fuente</th><th scope="col" className="num">Válidas</th><th scope="col" className="num">Cambio</th><th scope="col" className="num">Nuevas</th><th scope="col" className="num">Ejec.</th><th scope="col" className="num">Coste</th><th scope="col" className="num">Coste/válida</th></tr></thead>
        <tbody>{m.sources.map(s => <tr key={s.source}><th scope="row" style={{ fontWeight: 400 }}>{s.source}</th><td className="num">{dash(s.valid7)}</td><td className="num">{delta(s.valid7, s.valid7prev)}</td><td className="num">{dash(s.new7)}</td><td className="num">{s.runs7}</td>
          <td className="num">{dash(s.cost7, usd.format)}{s.costPartial ? ' *' : ''}</td><td className="num">{dash(s.cpov7, usd.format)}</td></tr>)}</tbody></table>
        <p className="card-meta">— = no medido. * = hay ejecuciones sin importe: el coste real es mayor o desconocido. «Coste/válida» solo con alguna válida y coste conocido.</p></div>}

    <h4 style={{ marginTop: 16 }}>Incidencias de fuentes</h4>
    {inc === null ? <p className="card-meta" data-testid="mission-incidents-missing">— No se pudo leer el registro de incidencias (o aún no existe): ver «Datos incompletos».</p>
      : inc.open.length === 0 ? <p className="card-meta" data-testid="mission-incidents-empty">Sin incidencias abiertas.{inc.closed.length ? ` ${inc.closed.length} resuelta${inc.closed.length === 1 ? '' : 's'} en los últimos 30 días.` : ''}</p>
      : <div className="table-wrap"><table className="data-table" data-testid="mission-incidents"><caption className="card-meta" style={{ textAlign: 'left' }}>{inc.open.length} abierta{inc.open.length === 1 ? '' : 's'}{inc.overdue.length ? `, ${inc.overdue.length} con la revisión vencida` : ''}; las vencidas primero</caption>
        <thead><tr><th scope="col">Fuente</th><th scope="col">Estado</th><th scope="col">Causa</th><th scope="col">Evidencia</th><th scope="col">Siguiente paso</th><th scope="col">Revisión</th></tr></thead>
        <tbody>{inc.open.map(i => { const late = inc.overdue.some(o => o.id === i.id); return <tr key={i.id}><th scope="row" style={{ fontWeight: 400 }}>{i.source}</th><td>{STATE_LABEL[i.state] ?? i.state}</td><td>{CAUSE_LABEL[i.cause] ?? i.cause}</td><td>{i.evidence}</td><td>{i.next_step ?? '—'}</td>
          <td>{i.review_on ? label(i.review_on) : '—'}{late ? <> <span className="status bad">Vencida</span></> : ''}</td></tr>; })}</tbody></table></div>}

    <details style={{ marginTop: 16 }} data-testid="mission-terms-details"><summary><strong>Por término de búsqueda (7 días)</strong> <span className="card-meta" style={{ margin: 0 }}>({m.terms.length} término{m.terms.length === 1 ? '' : 's'})</span></summary>
    {m.terms.length === 0 ? <p className="card-meta" data-testid="mission-terms-empty">Aún sin datos: el término y las ofertas nuevas por ejecución se empezaron a guardar el 29 nov 2026; se llenará con los próximos crones.</p> :
      <div className="table-wrap"><table className="data-table" data-testid="mission-terms"><caption className="card-meta" style={{ textAlign: 'left' }}>Ejecuciones de Apify por término</caption>
        <thead><tr><th scope="col">Término</th><th scope="col" className="num">Ejec.</th><th scope="col" className="num">Ofertas nuevas</th><th scope="col" className="num">Coste</th><th scope="col" className="num">Coste/nueva</th><th scope="col">Ventanas (h)</th><th scope="col">Estado</th></tr></thead>
        <tbody>{m.terms.map(r => <tr key={r.query}><th scope="row" style={{ fontWeight: 400 }}>{r.query}</th><td className="num">{r.runs}</td><td className="num">{dash(r.items_new)}</td><td className="num">{dash(r.cost, usd.format)}</td><td className="num">{dash(r.costPerNew, usd.format)}</td><td>{r.windows.length ? r.windows.join(', ') : '—'}</td><td>{r.stale ? 'Agotado: se prueba en otra fecha' : 'Activo'}</td></tr>)}</tbody></table></div>}
    </details>
    <p className="card-meta">Generado {new Date(m.generated_at).toLocaleString('es', { timeZone: 'UTC' })} UTC. Estimado = calculado a partir de lo recibido y lo nuevo; no es un contador exacto de la ingesta.</p>
  </article>;
}
