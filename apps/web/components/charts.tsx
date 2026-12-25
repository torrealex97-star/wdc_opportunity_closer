'use client';
import { useState } from 'react';
import { int, usd } from '../lib/fmt';
import { DIMS, hasFilters, type DimKey, type Filters } from '../lib/insights';

// Piezas compartidas del panel: indicadores, filtros y gráficos con la marca. Sin librerías: HTML y SVG con los
// tokens de `globals.css` (bloque `pn-`). Todo gráfico empieza en 0 y dice sus valores también por escrito.
type Node = React.ReactNode;

export function Kpi({ label, value, of, sub, series, testId }: { label: string; value: Node; of?: string; sub: Node; series?: number[] | null; testId?: string }) {
  return <div className="pn-kpi" data-testid={testId}><span className="pn-kpi-label">{label}</span>
    <span className="pn-kpi-value"><b>{value}{of && <small> {of}</small>}</b>{series && series.some(Boolean) && <Spark values={series} />}</span>
    <span className="pn-sub">{sub}</span></div>;
}

/** Cambio frente al periodo anterior, con palabras: nunca solo una flecha o un color. */
export function Change({ now, before, today }: { now: number; before: number | null; today?: boolean }) {
  if (before === null) return <>Aún no se puede comparar</>;
  if (today) return <>Ayer: {int(before)}</>;
  if (now === before) return <>Igual que antes</>;
  return <><strong>{now > before ? '▲' : '▼'} {int(Math.abs(now - before))} {now > before ? 'más' : 'menos'}</strong> que antes</>;
}

export function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values), x = (i: number) => 2 + i * 72 / Math.max(1, values.length - 1), y = (v: number) => 21 - v / max * 17;
  return <svg className="pn-spark" width="78" height="24" viewBox="0 0 78 24" aria-hidden="true">
    <polyline points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} /><circle cx={x(values.length - 1)} cy={y(values[values.length - 1] ?? 0)} r="3" /></svg>;
}

export function Panel({ title, legend, wide, testId, children }: { title: string; legend?: Node; wide?: boolean; testId?: string; children: Node }) {
  return <section className={wide ? 'pn-panel is-wide' : 'pn-panel'} data-testid={testId}><header><h2>{title}</h2>{legend}</header>{children}</section>;
}
export const Legend = ({ items }: { items: string[] }) => <span className="pn-legend">{items.map((item, i) => <span key={item}><i className={`pn-c${i}`} />{item}</span>)}</span>;
/** Bloque secundario plegado: su contenido no se monta (ni pide datos) hasta abrirlo. */
export function Fold({ title, sub, open = false, onOpen, children }: { title: string; sub: string; open?: boolean; onOpen?: () => void; children: Node }) {
  const [seen, setSeen] = useState(open);
  return <details open={open} onToggle={e => { if (e.currentTarget.open && !seen) { setSeen(true); onOpen?.(); } }}><summary>{title}<small>{sub}</small></summary>{seen && <div>{children}</div>}</details>;
}
export const Note = ({ children }: { children: Node }) => <p className="pn-note">{children}</p>;

/** Barras verticales, una o dos series apiladas. `rows[].tip` es lo que se lee al pasar, tocar o con el teclado. */
export function Bars({ rows, label, height = 132, ticks = 6, empty }: { rows: Array<{ short: string; tip: string; values: number[] }>; label: string; height?: number; ticks?: number; empty: string }) {
  const max = Math.max(0, ...rows.map(row => row.values.reduce((a, b) => a + b, 0)));
  if (!max) return <Note>{empty}</Note>;
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000].find(n => max / n <= 3) ?? 5000, top = Math.ceil(max / step) * step;
  const every = Math.ceil(rows.length / ticks), last = rows.length - 1;
  return <div className={rows.length > 8 ? 'pn-bars' : 'pn-bars is-few'} style={{ height }} role="group" aria-label={label}>
    <div aria-hidden="true">{Array.from({ length: top / step + 1 }, (_, i) => <span className="pn-axis" key={i} style={{ bottom: `${i * step / top * 100}%` }}>{int(i * step)}</span>)}</div>
    {rows.map((row, i) => <div className={i > last / 2 ? 'pn-col is-end' : 'pn-col'} key={i} tabIndex={0} role="img" aria-label={row.tip} data-tip={row.tip}>
      {row.values.map((value, j) => <i key={j} className={`pn-c${j}`} style={{ height: `${value / top * 100}%` }} />).reverse()}
      {(last - i) % every === 0 && <em aria-hidden="true">{row.short}</em>}</div>)}
  </div>;
}

/** Barras horizontales con su cifra. Con `onPick`, tocar una fila filtra la pantalla (y volver a tocarla quita el filtro). */
export function Rows({ rows, picked, onPick, empty = 'Nada con estos filtros' }: { rows: Array<{ key: string; label: string; value: number }>; picked?: string; onPick?: (key: string) => void; empty?: string }) {
  const max = Math.max(0, ...rows.map(row => row.value));
  if (!max) return <Note>{empty}</Note>;
  return <div className="pn-rows">{rows.map(row => {
    const inner = <><span>{row.label}</span><b>{int(row.value)}</b><span className="pn-track" aria-hidden="true"><i style={{ width: `${row.value / max * 100}%` }} /></span></>;
    return onPick
      ? <button type="button" key={row.key} className={picked === row.key ? 'pn-row is-on' : 'pn-row'} aria-pressed={picked === row.key} onClick={() => onPick(row.key)}>{inner}</button>
      : <div className="pn-row" key={row.key}>{inner}</div>;
  })}</div>;
}

export function Meter({ label, value, max, text }: { label: string; value: number | null; max: number | null; text: Node }) {
  return <div className="pn-row"><span>{label}</span><b>{text}</b>{value !== null && max ? <span className="pn-track" aria-hidden="true"><i style={{ width: `${Math.min(100, value / max * 100)}%` }} /></span> : null}</div>;
}

/** Gasto acumulado del mes frente a su tope. La línea de puntos es a dónde llega si se sigue gastando igual. */
export function SpendLine({ points, days, total, forecast, cap }: { points: number[]; days: number; total: number; forecast: number; cap: number }) {
  const top = Math.max(cap, forecast, 0.01) * 1.12, x = (day: number) => 300 * (day - 1) / Math.max(1, days - 1), y = (value: number) => 120 - value / top * 116, now = points.length;
  const line = points.map((value, i) => `${x(i + 1)},${y(value)}`).join(' '), over = forecast > cap;
  return <div className="pn-spend"><svg viewBox="0 0 300 122" preserveAspectRatio="none" role="img" aria-label={`Gastado ${usd(total)} de un tope de ${usd(cap)}. Al ritmo actual, el mes acaba en ${usd(forecast)}.`}>
    <polygon points={`0,120 ${line} ${x(now)},120`} /><line className="is-cap" x1="0" x2="300" y1={y(cap)} y2={y(cap)} /><polyline points={line} />
    {now < days && <line className="is-next" x1={x(now)} y1={y(total)} x2="300" y2={y(forecast)} />}</svg>
    <dl><div><dt>Hoy</dt><dd>{usd(total)}</dd></div><div><dt>Previsto</dt><dd>{usd(forecast)}</dd></div><div><dt>Tope</dt><dd>{usd(cap)}</dd></div></dl>
    <p className="pn-sub">{over ? 'Al ritmo actual se pasa del tope.' : 'Al ritmo actual no llega al tope.'}</p></div>;
}

const round = (n: number) => Math.round(n * 10) / 10;
/** Media rueda hacia un objetivo. Sin dato no se dibuja avance: un 0 % sería un cero falso. */
export function Gauge({ value, target, label }: { value: number | null; target: number; label: string }) {
  const share = value === null ? 0 : Math.min(1, value / target), angle = Math.PI * (1 - share);
  const known = value === null ? {} : { role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': target, 'aria-valuenow': Math.min(value, target), 'aria-valuetext': `${value} de ${target}` };
  return <div className="pn-gauge" {...known}><svg viewBox="0 0 200 104" aria-hidden="true"><path className="is-track" d="M20 94A80 80 0 0 1 180 94" />
    {share > 0 && <path d={`M20 94A80 80 0 0 1 ${round(100 + 80 * Math.cos(angle))} ${round(94 - 80 * Math.sin(angle))}`} />}</svg>
    <p><b>{value ?? '—'}</b> <span>de {target}</span></p></div>;
}

export function Segment<T extends string | number>({ label, options, value, onChange }: { label: string; options: Array<[T, string]>; value: T; onChange: (value: T) => void }) {
  return <div className="pn-seg" role="group" aria-label={label}>{options.map(([id, text]) => <button type="button" key={id} aria-pressed={id === value} onClick={() => onChange(id)}>{text}</button>)}</div>;
}

export function DimFilters({ filters, onChange }: { filters: Filters; onChange: (filters: Filters) => void }) {
  return <div className="pn-filters">{(Object.keys(DIMS) as DimKey[]).map(key => <select key={key} aria-label={DIMS[key].name} className={filters[key] ? 'is-on' : undefined} value={filters[key] ?? ''} onChange={e => onChange({ ...filters, [key]: e.target.value })}>
    <option value="">{DIMS[key].name}</option>{DIMS[key].options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>)}
    {hasFilters(filters) && <button type="button" className="pn-clear" onClick={() => onChange({})}>Quitar filtros</button>}</div>;
}
export const toggle = (filters: Filters, key: DimKey, value: string): Filters => ({ ...filters, [key]: filters[key] === value ? '' : value });
