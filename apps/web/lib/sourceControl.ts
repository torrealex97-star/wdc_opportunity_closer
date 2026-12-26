import type { SourceHealth } from './sourceHealth';
import { int } from './fmt';
import type { EngineView } from './engineSources';
import type { SourceKind } from './sourceKinds';

// Control total de fuentes (criterio del propietario, 2026-11-24): una fuente solo está «hecha» si en los últimos 7 días dio al menos una oferta
// CUALIFICADA, o si está bloqueada con una causa escrita y un dueño. Todo lo demás se marca «a trabajar» con su causa y su siguiente paso.
// Módulo puro: clasifica con los datos que le dan; un dato que falta no se convierte en 0.
export type ControlState = 'cualificadas' | 'recoge_sin_cualificar' | 'sin_recoger' | 'rota' | 'necesita_dato' | 'sin_via';
export type Owner = 'claude' | 'propietario';
export type ControlInput = {
  source: string; name: string; kind: SourceKind;
  health: SourceHealth | null;
  /** Ofertas vistas por primera vez en la ventana y aprobadas/publicadas entre ellas (`null` = no se pudo leer). */
  seen7: number | null; approved7: number | null;
  /** Fuentes del motor: lo que informa el motor (catálogo y elegibles). */
  engine: EngineView | null;
  /** Motivos de descarte de lo revisado en la ventana (`auto_review.why`) y borradores que siguen sin juzgar (`null` = no se pudo leer). */
  reasons?: Array<{ why: string; n: number }> | null; drafts7?: number | null;
  /** Direcciones a vigilar activas de la fuente (Búsqueda automática → «Direcciones a vigilar»); `null` = no se pudieron leer, `undefined` = la fuente no las usa. */
  targets?: number | null;
  /** Coste YA registrado de la fuente (USD, acumulado). `null` = no hay importe registrado, no es gratis. */
  cost_usd?: number | null;
  /** Cualificadas ACUMULADAS de la muestra: la misma base que el coste, para que el cociente no mezcle ventanas. */
  sample_approved?: number | null;
  /** Primera vía del catálogo, la que se puede probar desde el panel. `null` = esta fuente no se prueba desde aquí. */
  route?: { id: string; label: string; provider: string } | null;
};
export type ControlItem = {
  source: string; name: string; kind: SourceKind; state: ControlState; owner: Owner | null;
  collected: number | null; qualified: number | null; cause: string; next: string; done: boolean;
  reasons: Array<{ why: string; label: string; n: number }>; drafts: number | null;
  /** Coste registrado (USD) y cuánto cuesta cada oferta cualificada, con la base que se usó. */
  cost_usd: number | null; cost_per_qualified: number | null;
  /** Solo se calcula si coste y cualificadas salen de la misma muestra acumulada; si no, `null` con su causa en el panel. */
  cost_basis: 'muestra_acumulada' | null;
  route: { id: string; label: string; provider: string } | null;
  /** Fuente del motor: `collected` y `qualified` son su catálogo de hoy, no lo recogido en la ventana. */
  engine: boolean;
};
export type ControlSummary = {
  total: number; qualified: number; counts: Record<ControlState, number>; todo: ControlItem[]; items: ControlItem[];
  headline: string;
};

/** Fuentes que NO pueden dar ofertas por causas conocidas, con su motivo y de quién es el siguiente paso (así dejan de parecer fallos sin dueño). */
export const BLOCKED: Record<string, { state: 'necesita_dato' | 'sin_via'; owner: Owner; why: string; next: string; /** Se desbloquea al añadir direcciones a vigilar. */ needsTargets?: boolean }> = {
  'apify-facebook': { state: 'necesita_dato', owner: 'propietario', needsTargets: true, why: 'No sabe qué grupos de Facebook mirar.', next: 'Añade los grupos en Búsqueda automática → «Direcciones a vigilar» (puedes quitarlos o cambiarlos cuando quieras).' },
  'apify-skool': { state: 'necesita_dato', owner: 'propietario', needsTargets: true, why: 'No sabe qué comunidades de Skool mirar.', next: 'Añade las comunidades en Búsqueda automática → «Direcciones a vigilar». Si pide acceso de miembro, se guarda como clave.' },
  'apify-telegram': { state: 'necesita_dato', owner: 'propietario', needsTargets: true, why: 'No sabe qué canales de Telegram leer.', next: 'Añade los canales (nombre o enlace) en Búsqueda automática → «Direcciones a vigilar».' },
  'apify-reddit': { state: 'sin_via', owner: 'claude', why: 'Devuelve publicaciones, no ofertas de empleo.', next: 'Decidir si se retira del catálogo con su motivo o se filtra por subreddit de empleo.' },
};

/** Cómo se llama cada motivo de descarte y qué hacer con él: es lo que convierte «no cualifica» en un arreglo concreto. */
export const REASONS: Record<string, { label: string; next: string }> = {
  sin_perfil: { label: 'no es de closer, setter ni cold calling', next: 'Afinar su búsqueda: sus términos traen puestos de otro perfil (banco de términos y negativos).' },
  sin_mercado: { label: 'fuera de España, LatAm y EE. UU. en español', next: 'Fijar el país en su búsqueda (o el filtro de idioma del actor): trae ofertas de otros mercados.' },
  mercado_dudoso: { label: 'mercado dudoso', next: 'Pedirle la ubicación completa o leer la ficha de detalle: sin ubicación clara no se puede aprobar.' },
  idioma_dudoso: { label: 'idioma dudoso', next: 'Filtrar por idioma en origen (español) o leer la descripción completa.' },
  score_bajo: { label: 'puntuación baja', next: 'Enriquecer la oferta (descripción, sueldo, comisión): puntúa bajo por falta de datos.' },
  comercial_sin_claridad: { label: 'comercial genérico sin sueldo o ubicación', next: 'Leer la ficha de detalle (sueldo y ubicación) o afinar la búsqueda hacia closer/setter: el comercial genérico solo entra con ambos datos.' },
  sin_descripcion: { label: 'sin descripción', next: 'Leer la ficha de detalle de las candidatas: llegan sin cuerpo.' },
  enlace_cerrado: { label: 'enlace caído o cerrada', next: 'Acortar la ventana de fechas: está trayendo anuncios ya cerrados.' },
  caducada: { label: 'publicada hace 10 días o más', next: 'Pedir solo lo reciente en origen (filtro de fecha o orden por fecha): está trayendo anuncios viejos que ya no se aprueban.' },
  ingles_sin_espanol: { label: 'solo en inglés, sin pedir español ni ser de un país hispanohablante', next: 'Buscar con términos bilingües («spanish closer», «bilingual closer») o fijar país de habla hispana en origen.' },
  vende_formacion: { label: 'vende un curso, no es un empleo', next: 'Nada que hacer: esos anuncios no se aceptan nunca.' },
  no_es_oferta: { label: 'no es una oferta', next: 'Afinar el extractor: está guardando páginas que no son anuncios.' },
  banderas_rojas: { label: 'banderas rojas', next: 'Revisar a mano las marcadas: pueden ser reales.' },
  oferta_peligrosa: { label: 'oferta sospechosa', next: 'Revisar a mano las marcadas antes de decidir.' },
  tope_diario: { label: 'tope diario de aprobación', next: 'Subir el cupo diario si la calidad lo permite.' },
};
const reasonLabel = (why: string) => REASONS[why]?.label ?? why;
const n = (v: number | null) => int(v);

export function classify(input: ControlInput): ControlItem {
  const { source, name, kind, health, engine } = input;
  const reasons = (input.reasons ?? []).slice().sort((a, b) => b.n - a.n).slice(0, 3).map(r => ({ why: r.why, label: reasonLabel(r.why), n: r.n }));
  const drafts = input.drafts7 ?? null;
  // Coste por oferta cualificada: numerador y denominador de la MISMA base (muestra acumulada). Si falta uno,
  // el cociente es «—» con su causa; nunca un 0 ni un coste dividido entre una ventana distinta.
  const costUsd = input.cost_usd ?? null;
  const sampleApproved = input.sample_approved ?? null;
  const costBasis = costUsd !== null && sampleApproved !== null;
  const costPerQualified = costBasis && sampleApproved > 0 ? Math.round((costUsd / sampleApproved) * 1e4) / 1e4 : null;
  const base = { source, name, kind, reasons, drafts, cost_usd: costUsd, cost_per_qualified: costPerQualified,
    cost_basis: costPerQualified === null ? null : 'muestra_acumulada' as const, route: input.route ?? null, engine: Boolean(engine) };
  const collected = engine ? engine.catalog : input.seen7;
  const qualified = engine ? engine.eligible : input.approved7;
  const blocked = BLOCKED[source];
  // Con ≥1 dirección a vigilar activa la fuente deja de estar bloqueada por falta de dato y se mide como cualquier otra.
  const unblocked = Boolean(blocked?.needsTargets) && (input.targets ?? 0) > 0;
  if (blocked && !unblocked && (qualified ?? 0) === 0) {
    const unread = Boolean(blocked.needsTargets) && input.targets === null;
    return { ...base, state: blocked.state, owner: blocked.owner, collected, qualified,
      cause: unread ? 'No se pudieron leer las direcciones a vigilar: no se sabe si la fuente tiene dónde mirar.' : blocked.why,
      next: unread ? 'Mirar si la base responde (¿falta aplicar la migración de direcciones?) y reintentar.' : blocked.next, done: false };
  }
  if (health?.state === 'sin_via') return { ...base, state: 'sin_via', owner: 'claude', collected, qualified, cause: health.cause, next: health.next, done: false };
  if (health?.state === 'sin_clave') return { ...base, state: 'necesita_dato', owner: 'propietario', collected, qualified, cause: health.cause, next: health.next, done: false };
  if (health?.state === 'mal_conectada') return { ...base, state: 'rota', owner: 'claude', collected, qualified, cause: health.cause, next: health.next, done: false };
  if (qualified === null || collected === null) {
    return { ...base, state: 'sin_recoger', owner: 'claude', collected, qualified, cause: 'No se pudo leer lo que recoge: no se sabe si funciona.', next: 'Mirar si el motor o la base responden y reintentar.', done: false };
  }
  if (qualified > 0) return { ...base, state: 'cualificadas', owner: null, collected, qualified, cause: `${n(qualified)} cualificadas de ${n(collected)} recogidas.`, next: 'Nada que hacer: seguir midiendo.', done: true };
  if (collected > 0) {
    const parts = [`Recoge ${n(collected)} y ninguna es cualificada`];
    if (drafts) parts.push(`${n(drafts)} siguen en borrador sin juzgar`);
    if (reasons.length) parts.push(`lo juzgado se descarta sobre todo por: ${reasons.map(r => `${r.label} (${n(r.n)})`).join(', ')}`);
    else if (engine?.reviewed !== null && engine?.reviewed !== undefined) parts.push(`el motor revisó ${n(engine.reviewed)} y ninguna cumple las reglas de closer, setter o cold calling`);
    const next = reasons[0] ? (REASONS[reasons[0].why]?.next ?? 'Ver por qué la descarta esa regla y corregir su búsqueda, su filtro o su extracción.')
      : drafts ? 'Juzgarlas: pasar la IA a «live» en la bandeja o revisarlas a mano; mientras sigan en borrador no cuentan.'
      : 'Ver qué regla la descarta (rol, mercado, idioma, enlace o puntuación) y corregir su búsqueda, su filtro o su extracción.';
    return { ...base, state: 'recoge_sin_cualificar', owner: 'claude', collected, qualified, cause: `${parts.join('; ')}.`, next, done: false };
  }
  return { ...base, state: 'sin_recoger', owner: 'claude', collected, qualified, cause: health?.state === 'sin_programar' ? health.cause : `Está conectada pero no ha recogido nada en la ventana${input.targets ? ` (tiene ${n(input.targets)} direcciones a vigilar)` : ''}.`, next: health?.state === 'sin_programar' ? health.next : 'Programarla o probarla y revisar su entrada: una fuente conectada que no recoge está mal ajustada.', done: false };
}

/**
 * Salud de un portal de Apify a partir de su estado real (`portalViews`). Estos portales no están en el catálogo de fuentes, así que sin esto
 * el Control de fuentes los omitía (27 portales, justo los de pago). Lo que no se pudo leer es `null` («—»): nunca se dice «conectada» por defecto.
 */
export function apifyPortalHealth(input: { source: string; hasKey: boolean; known: boolean; view: { state: 'off' | 'new' | 'running' | 'ok' | 'trying' | 'down'; detail: string; daily: boolean } | null }): SourceHealth | null {
  const { source, hasKey, known, view } = input;
  if (!hasKey) return { source, state: 'sin_clave', cause: 'Falta la clave de Apify: ninguna búsqueda de pago puede arrancar.', next: 'Guardarla en APIs → Apify.' };
  if (!known || !view) return null;
  if (view.state === 'down') return { source, state: 'mal_conectada', cause: `Ningún buscador de este portal funciona: ${view.detail}`, next: 'Revisar sus buscadores en Búsqueda automática o añadir uno nuevo.' };
  if ((view.state === 'new' || view.state === 'off') && !view.daily) return { source, state: 'sin_programar', cause: 'Tiene la vía lista pero ningún buscador programado a diario y nunca ha recogido.', next: 'Activar su búsqueda diaria en Búsqueda automática.' };
  return { source, state: 'conectada', cause: 'Tiene buscador y no se ve ningún fallo.', next: 'Nada que hacer: seguir midiendo.' };
}

const ORDER: ControlState[] = ['rota', 'recoge_sin_cualificar', 'sin_recoger', 'necesita_dato', 'sin_via', 'cualificadas'];
const empty = (): Record<ControlState, number> => ({ cualificadas: 0, recoge_sin_cualificar: 0, sin_recoger: 0, rota: 0, necesita_dato: 0, sin_via: 0 });

export function summarize(inputs: ControlInput[]): ControlSummary {
  const items = inputs.map(classify);
  const counts = empty(); for (const item of items) counts[item.state] += 1;
  const rank = (item: ControlItem) => ORDER.indexOf(item.state);
  items.sort((a, b) => rank(a) - rank(b) || (b.collected ?? -1) - (a.collected ?? -1) || a.name.localeCompare(b.name));
  const todo = items.filter(item => !item.done);
  const total = items.length;
  return { total, qualified: counts.cualificadas, counts, todo, items, headline: total === 0 ? 'No hay fuentes que medir.' : `${counts.cualificadas} de ${total} fuentes dan ofertas cualificadas.` };
}

/** Lo que el Panel de fuentes usa de `/api/admin/source-control`. */
export type SourceControlPayloadLite = Pick<ControlSummary, 'items'>;
