'use client';
import ExternalTab from './ExternalTab';
import CloudAdminPanel from './CloudAdminPanel';
import QuickReview from './QuickReview';

// Una sola Bandeja (incremento 3): la pantalla es una, con tres vistas según lo que la persona viene a hacer.
//   · Externas  → la cola de fuentes externas (`external_offers`): lo que las reglas no publicaron solas.
//   · Motor     → el catálogo del motor, oferta a oferta (`opportunities`), para publicar o retirar con criterio.
//   · En bloque → las mismas ofertas del motor, muchas por delante, con acciones sobre las seleccionadas.
// Cada fila dice su **origen** (columna «Origen»: Externa / Motor) junto a la fuente, porque las dos colas
// traen el mismo tipo de anuncio desde sitios distintos y sin eso no se sabe qué se está aprobando.
export type InboxView = 'externas' | 'motor' | 'bloque';

const VIEWS: Array<{ id: InboxView; label: string; hint: string }> = [
  { id: 'externas', label: 'Externas', hint: 'Lo que las reglas no publicaron solas, con el motivo de cada duda.' },
  { id: 'motor', label: 'Motor', hint: 'El catálogo del motor, oferta a oferta; cada guardado crea una versión nueva.' },
  { id: 'bloque', label: 'En bloque', hint: 'Muchas ofertas del motor a la vez, con acciones sobre las seleccionadas.' },
];

export default function InboxTab({ view, go, owner, onSessionLost }: { view: InboxView; go: (view: InboxView) => void; owner: boolean; onSessionLost: () => void }) {
  const current = VIEWS.find(v => v.id === view) ?? VIEWS[0];
  return <section aria-label="Bandeja">
    <div className="practice-rooms" role="tablist" aria-label="Vistas de la Bandeja" data-testid="inbox-views" style={{ marginBottom: 16 }}>
      {VIEWS.map(v => <button key={v.id} type="button" role="tab" aria-selected={v.id === view} title={v.hint} className={`practice-room-tab ${v.id === view ? 'is-active' : ''}`} onClick={() => go(v.id)}>{v.label}</button>)}
    </div>
    <p className="card-meta" style={{ marginTop: 0, marginBottom: 16 }} data-testid="inbox-hint">{current.hint}</p>
    {view === 'externas' && <ExternalTab embedded owner={owner} onSessionLost={onSessionLost} />}
    {view === 'motor' && <CloudAdminPanel onSessionLost={onSessionLost} />}
    {view === 'bloque' && <QuickReview onSessionLost={onSessionLost} />}
  </section>;
}
