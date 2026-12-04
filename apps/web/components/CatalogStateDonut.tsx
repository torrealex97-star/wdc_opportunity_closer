import { int } from '../lib/fmt';

export type DonutPart = { key: string; label: string; value: number | null; color: string };

/**
 * Anillo del estado del catálogo. Un hueco (`null`) no se pinta como 0: si falta una cola, el anillo se declara
 * incompleto en vez de repartir un total parcial. Cada porción lleva su nombre y su cifra en la leyenda, así que el
 * color nunca es la única señal, y el `aria-label` resume el reparto entero.
 */
export default function CatalogStateDonut({ parts, note }: { parts: DonutPart[]; note?: string }) {
  const known = parts.every(p => p.value !== null);
  const total = known ? parts.reduce((sum, p) => sum + (p.value ?? 0), 0) : null;
  const R = 54, C = 2 * Math.PI * R;
  let cursor = 0;
  const segments = parts.map(p => {
    const length = total ? ((p.value ?? 0) / total) * C : 0;
    const dash = { length, offset: cursor };
    cursor += length;
    return dash;
  });

  return <article className="dash-card" data-testid="dash-states">
    <div className="card-head"><div><span className="eyebrow">ESTADO DEL CATÁLOGO</span><h3 style={{ fontSize: 18, marginTop: 4 }}>Qué hay dentro ahora</h3></div></div>
    {total === null
      ? <p className="card-meta" style={{ marginTop: 12 }}>—: falta una de las dos colas (motor o fuentes externas), así que no se reparte un total parcial.</p>
      : total === 0
        ? <p className="card-meta" style={{ marginTop: 12 }}>Sin ofertas guardadas todavía: no hay nada que repartir.</p>
        : <div className="dash-donut">
          <svg viewBox="0 0 140 140" role="img" aria-label={`${int(total)} ofertas guardadas: ${parts.map(p => `${p.label} ${int(p.value)}`).join(', ')}`}>
            <circle cx="70" cy="70" r={R} fill="none" stroke="var(--inset)" strokeWidth="14" />
            {parts.map((p, i) => <circle key={p.key} cx="70" cy="70" r={R} fill="none" stroke={p.color} strokeWidth="14"
              strokeDasharray={`${segments[i].length} ${C - segments[i].length}`} strokeDashoffset={-segments[i].offset} transform="rotate(-90 70 70)" />)}
            <text x="70" y="68" textAnchor="middle" className="dash-donut-total">{int(total)}</text>
            <text x="70" y="86" textAnchor="middle" className="dash-donut-label">ofertas</text>
          </svg>
          <ul className="dash-legend">{parts.map(p => <li key={p.key}><span className="swatch" style={{ background: p.color }} aria-hidden="true" />{p.label}<strong>{int(p.value)}</strong></li>)}</ul>
        </div>}
    <p className="card-meta" style={{ marginTop: 12 }}>{note ?? 'Motor y fuentes externas sumados; las dos colas se declaran aparte cuando una no se puede leer.'}</p>
  </article>;
}
