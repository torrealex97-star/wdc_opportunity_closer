// Diccionario único de los estados de una oferta y dueño de cada cifra del panel.
//
// Revisión del panel del 2026-12-04 (16 pantallas): `draft` se llamaba «Borrador» en la Bandeja y «Por clasificar»
// en el Resumen, y «aprobada/publicada» se leía como «visibles», «listas para aprobar» y «servible». Aquí está el
// nombre único y la definición que se escribe UNA vez; las pantallas pintan `offerStateLabel()` y no redefinen nada.
// Un estado que no esté aquí no se inventa: se pinta «—».

export type OfferState = 'draft' | 'needs_review' | 'approved' | 'published' | 'withdrawn';

export const OFFER_STATES: Record<OfferState, { label: string; definition: string }> = {
  draft: { label: 'Sin clasificar', definition: 'Recogida; ni las reglas ni la IA la han cerrado todavía.' },
  needs_review: { label: 'Necesita criterio humano', definition: 'Una regla o la IA la han dejado para una persona.' },
  approved: { label: 'Aprobada', definition: 'Revisada; no se puede servir hasta que el motor la considere vigente.' },
  published: { label: 'Publicada', definition: 'Aprobada y con la vigencia confirmada.' },
  withdrawn: { label: 'Retirada', definition: 'Descartada por una regla o por el operador; se puede recuperar.' },
};

const isOfferState = (state: string): state is OfferState => Object.prototype.hasOwnProperty.call(OFFER_STATES, state);

/** Nombre único de un estado. Desconocido = «—» (no se pinta la clave cruda como si fuera un nombre). */
export const offerStateLabel = (state: string | null | undefined): string =>
  state && isOfferState(state) ? OFFER_STATES[state].label : '—';

/**
 * Lo que cuenta como «aprobada» en CUALQUIER cifra del producto: aprobada o publicada. Antes cada cálculo lo escribía
 * por su cuenta (`metrics`, `funnel`, `sourceControl`, el catálogo), así que un cambio en uno no rompía los demás.
 */
export const isApprovedStatus = (status: string | null | undefined): boolean => status === 'approved' || status === 'published';

/** Vigencia de la oferta (otro enum, no el editorial): «Activa / Verificando / Cerrada», definido una sola vez. */
export const LIFECYCLE = { active: 'Activa', verifying: 'Verificando', closed: 'Cerrada' } as const;

/** Nombre de la vigencia; desconocida = «—», como los estados. */
export const lifecycleLabel = (status: string | null | undefined): string =>
  status && status in LIFECYCLE ? LIFECYCLE[status as keyof typeof LIFECYCLE] : '—';

/**
 * Cifras derivadas: no se guardan, se calculan, y por eso llevan su definición aparte. «Servible» es la vista de
 * alumna con sus filtros por defecto y **nunca** incluye perfiles extra; cuando una pantalla quisiera contarlos, se
 * llama «con perfiles extra» y lo dice.
 */
export const DERIVED_MEASURES = {
  servible: {
    label: 'Servible',
    definition: 'Aprobada o publicada y además pasa rol, idioma, mercado y vigencia: la vista de alumna con sus filtros por defecto. Nunca incluye perfiles extra.',
  },
  visible: {
    label: 'Visible ahora',
    definition: 'Lo que devuelve la vista de alumna con los filtros que se indiquen; los filtros se escriben junto a la cifra.',
  },
} as const;

export type MetricOwner = { id: string; label: string; owner: string; definition: string };

/**
 * Dueño de cada cifra que la revisión encontró repetida entre pantallas con otro nombre o otro denominador
 * (punto 2.1). Es la lista de aceptación: una cifra, un dueño y una definición. La prueba comprueba que no haya dos
 * definiciones para el mismo nombre ni dos entradas con el mismo id.
 */
export const METRIC_OWNERS: MetricOwner[] = [
  { id: 'closers-es-visibles', label: 'Ofertas de closer en España visibles', owner: 'Resumen', definition: 'Búsqueda con perfil closer, mercado España y publicadas en los últimos 10 días, sobre la vista de alumna.' },
  { id: 'es-con-perfiles-extra', label: 'Visibles en España (con perfiles extra)', owner: 'Fuentes · Mercados', definition: 'La misma búsqueda incluyendo los perfiles extra (AE, SDR, mando). No es «servible» y el nombre lo dice.' },
  { id: 'servible', label: DERIVED_MEASURES.servible.label, owner: 'Fuentes · Control de fuentes', definition: DERIVED_MEASURES.servible.definition },
  { id: 'pendiente-revisar', label: 'Pendiente de revisar', owner: 'Bandeja', definition: 'Sin clasificar + necesita criterio humano, con el número de cada cola al lado (motor y externas).' },
  { id: 'ofertas-vivas', label: 'Ofertas vivas', owner: 'Resumen', definition: 'Ofertas de fuentes externas aprobadas o publicadas que no han caducado. No incluye el catálogo propio del motor.' },
  { id: 'anuncios-vivos', label: 'Anuncios vivos', owner: 'APIs · Rendimiento por portal', definition: 'Ofertas del catálogo por fuente que el motor sigue sirviendo o mantiene vigentes.' },
  { id: 'coste-por-aprobada', label: 'Coste por aprobada', owner: 'Fuentes · Control de fuentes', definition: 'Coste registrado de la fuente dividido por sus aprobadas, con las dos cifras de la misma ventana.' },
];
