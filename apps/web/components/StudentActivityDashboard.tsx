'use client';
import { useMemo } from 'react';
import { MIN_GROUP, NUDGE_LIMIT, REFER, funnel, moduleCoverage, needsFollowUp, needsNudge, readyToRefer, retention, scoreBuckets } from '../lib/studentDashboard';
import type { DashStudent, DashSummary } from '../lib/studentDashboard';
import { TRAINING_COURSES } from '../lib/trainingCourses';

// Panel de coordinación (adaptado del «Panel del manager» de closer-ai-coach, sin sus datos de demostración): qué decisión
// toma la coordinadora: a quién escribir hoy y qué parte de la formación se está saltando. Cada gráfico lleva su tabla.
const MODULE_LABELS: Record<string, string> = Object.fromEntries(TRAINING_COURSES.map(course => [course.id, course.title]));

function Bars({ rows, label }: { rows: { id: string; label: string; count: number; pct: number | null }[]; label: string }) {
  return <>
    <div className="funnel" role="img" aria-label={label}>{rows.map(row => <div className="funnel-row" key={row.id}>
      <span>{row.label}</span>
      <div className="meter" aria-hidden="true"><span style={{ width: `${row.pct ?? 0}%` }} /></div>
      <b>{row.count}{row.pct !== null ? ` · ${row.pct} %` : ''}</b>
    </div>)}</div>
    <details data-testid="alt-table"><summary>Ver como tabla</summary><div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">Paso</th><th scope="col" className="num">Alumnas</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id}><th scope="row">{row.label}</th><td className="num">{row.count} ({row.pct === null ? '—' : `${row.pct} %`})</td></tr>)}</tbody></table></div></details>
  </>;
}

export default function StudentActivityDashboard({ students, summaries, days, appsAvailable = true }: { students: DashStudent[]; summaries: Map<string, DashSummary>; days: number; appsAvailable?: boolean }) {
  const data = useMemo(() => ({
    steps: funnel(students, summaries),
    modules: moduleCoverage(students, summaries),
    buckets: scoreBuckets(students, summaries),
    nudges: needsNudge(students, summaries),
    follow: needsFollowUp(students, summaries),
    refer: readyToRefer(students, summaries),
    r30: retention(students, summaries, 30), r90: retention(students, summaries, 90),
    sent: students.filter(student => student.status !== 'paused').reduce((n, student) => n + (summaries.get(student.id)?.apps?.sent ?? 0), 0),
    responded: students.filter(student => student.status !== 'paused').reduce((n, student) => n + (summaries.get(student.id)?.apps?.responded ?? 0), 0),
  }), [students, summaries]);
  const base = data.steps[0]?.count ?? 0;
  if (!students.length) return null; // la tabla ya dice que aún no hay alumnas
  if (!base) return <div className="coordinator" data-testid="coordinator"><p className="card-meta">— Ninguna alumna tiene el acceso activo (todas están pausadas), así que no hay actividad que resumir.</p></div>;
  return <div className="coordinator" data-testid="coordinator">
    <details className="coordinator-fold" open><summary>Resumen de actividad · últimos {days} días</summary>
    <p className="card-meta">De las {base} alumnas con acceso (las pausadas no cuentan). Recuentos reales de su actividad en el portal, no una evaluación.</p>
    <div className="progress-grid">
      <article className="progress-card"><h2>{data.steps[2].count} de {base} han practicado</h2><p className="card-meta">Qué ha hecho cada alumna. Una misma alumna puede contar en varias barras: no es un embudo en orden.</p>
        <Bars rows={data.steps} label={`Actividad de las alumnas en ${days} días: ${data.steps.map(step => `${step.label} ${step.count}${step.pct === null ? '' : ` (${step.pct} %)`}`).join(', ')}.`} /></article>
      <article className="progress-card"><h2>Formación por módulo</h2><p className="card-meta">Alumnas que han repasado cada módulo en el periodo.</p>
        <Bars rows={data.modules.map(item => ({ id: item.ref, label: MODULE_LABELS[item.ref] ?? item.ref, count: item.count, pct: item.pct }))} label={`Alumnas por módulo repasado, sobre ${base} con acceso: ${data.modules.map(item => `${MODULE_LABELS[item.ref] ?? item.ref} ${item.count}${item.pct === null ? '' : ` (${item.pct} %)`}`).join(', ')}.`} /></article>
      <article className="progress-card"><h2>Nota media de práctica</h2>
        {data.buckets ? <><p className="card-meta">Alumnas según su nota media (estimación del modelo, no una evaluación). Porcentajes sobre las que han practicado, no sobre todas.</p>
          <Bars rows={data.buckets} label={`Alumnas por nota media de práctica, sobre las que han practicado: ${data.buckets.map(bucket => `${bucket.label} ${bucket.count} (${bucket.pct} %)`).join(', ')}.`} /></>
          : <p className="card-meta">— Hace falta que al menos {MIN_GROUP} alumnas hayan practicado en el periodo para mostrar la distribución sin señalar a nadie.</p>}</article>
      <article className="progress-card"><h2>{data.nudges.length ? `${data.nudges.length} ${data.nudges.length === 1 ? 'alumna necesita' : 'alumnas necesitan'} un empujón` : 'Quién necesita un empujón'}</h2>
        {data.nudges.length ? <><ul className="plain-list" data-testid="nudges">{data.nudges.slice(0, NUDGE_LIMIT).map(item => <li key={item.id}><strong>{item.email}</strong><br /><small>{item.reason}</small></li>)}</ul>
          {data.nudges.length > NUDGE_LIMIT && <p className="card-meta">Y {data.nudges.length - NUDGE_LIMIT} más: están en la tabla de abajo.</p>}</>
          : <p className="card-meta">Todas las alumnas con acceso han entrado y hecho algo en este periodo.</p>}</article>
      <article className="progress-card" data-testid="followup"><h2>{data.follow.length ? `${data.follow.length} ${data.follow.length === 1 ? 'alumna' : 'alumnas'} por acompañar` : 'Pendientes de acompañar'}</h2>
        {data.follow.length ? <><p className="card-meta">Sin practicar desde hace 2 días o más, o con tres prácticas seguidas por debajo de 60. Es una lista para decidir tú a quién escribir; no se envía nada solo. Solo cuenta la actividad del periodo cargado.</p>
          <ul className="plain-list">{data.follow.slice(0, NUDGE_LIMIT).map(item => <li key={item.id}><strong>{item.email}</strong><br /><small>{item.reasons.join(' · ')}</small></li>)}</ul>
          {data.follow.length > NUDGE_LIMIT && <p className="card-meta">Y {data.follow.length - NUDGE_LIMIT} más.</p>}</>
          : <p className="card-meta">Ninguna alumna con actividad en el periodo lleva 2 días o más sin practicar ni tiene tres prácticas seguidas por debajo de 60.</p>}</article>
      <article className="progress-card"><h2>Respuesta de las empresas</h2>
        {appsAvailable ? <><p className="card-meta">Candidaturas enviadas y respuestas que han anotado las propias alumnas (la app no recibe esos correos).</p>
          <dl className="kv"><div><dt>Enviadas</dt><dd>{data.sent}</dd></div><div><dt>Con respuesta</dt><dd>{data.responded}</dd></div><div><dt>Tasa de respuesta</dt><dd>{data.sent ? `${Math.round((data.responded / data.sent) * 100)} %` : '— (nada enviado)'}</dd></div></dl></>
          : <p className="card-meta">— No se pudieron leer las candidaturas ahora mismo.</p>}
        <p className="card-meta">Hueco: los tiempos por etapa no se miden; solo se guarda el estado actual y la fecha de envío.</p></article>
      <article className="progress-card" data-testid="retention"><h2>Retención</h2>
        {days >= 30 ? <><p className="card-meta">Alumnas con acceso y alta anterior al corte que han entrado o practicado en los últimos {days} días.</p>
          <dl className="kv">{[data.r30, data.r90].map(item => <div key={item.minAgeDays}><dt>Con alta de más de {item.minAgeDays} días</dt><dd>{item.pct === null ? '— (ninguna aún)' : `${item.retained} de ${item.eligible} · ${item.pct} %`}</dd></div>)}</dl></>
          : <p className="card-meta">— Elige 30 o 90 días para medir la retención: con 7 días no es comparable.</p>}</article>
      <article className="progress-card" data-testid="refer"><h2>{data.refer.length ? `${data.refer.length} ${data.refer.length === 1 ? 'candidata' : 'candidatas'} a derivar` : 'Candidatas a derivar'}</h2>
        <p className="card-meta">Sugerencia con reglas a la vista: examen superado, al menos {REFER.practices} prácticas con nota media de {REFER.avg} o más y {REFER.sent} candidaturas enviadas. La decisión es tuya; no es una evaluación de la alumna.</p>
        {data.refer.length ? <ul className="plain-list">{data.refer.slice(0, NUDGE_LIMIT).map(item => <li key={item.id}><strong>{item.email}</strong><br /><small>{item.reasons.join(' · ')}</small></li>)}</ul>
          : <p className="card-meta">{appsAvailable ? 'Ninguna cumple todavía todas las reglas.' : '— Sin poder leer las candidaturas no se puede proponer a nadie.'}</p>}</article>
      <article className="progress-card" data-testid="placement-gap"><h2>Salida a proyecto</h2>
        <p className="card-meta">— No se mide todavía: la app no registra si una alumna entra en un proyecto ni la fecha de inicio. «Candidatas a derivar» es una sugerencia con reglas, no un resultado. Falta registrar proyecto, fecha de inicio y origen para medir el recorrido completo y sus tiempos.</p></article>
    </div>
    </details>
  </div>;
}
