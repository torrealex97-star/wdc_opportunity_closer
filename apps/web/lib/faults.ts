import type { ControlItem, ControlState } from './sourceControl';
import type { Group } from './sourceBoard';

// Fuentes: qué está roto y qué hacer. Cálculos puros sobre el control de fuentes; un dato que no se pudo leer es `null`, nunca 0.
export const STOPPED_DAYS = 3;
export const STATE: Record<ControlState, { label: string; tone: string }> = {
  rota: { label: 'No funciona', tone: 'is-parar' }, necesita_dato: { label: 'Falta un dato tuyo', tone: 'is-mantener' },
  recoge_sin_cualificar: { label: 'Trae, pero no sirve', tone: 'is-arreglar' }, sin_recoger: { label: 'No trae nada', tone: 'is-arreglar' },
  sin_via: { label: 'Sin forma de conectar', tone: '' }, cualificadas: { label: 'Funciona', tone: 'is-mas' },
};
const URGENCY: ControlState[] = ['rota', 'necesita_dato', 'recoge_sin_cualificar', 'sin_recoger', 'sin_via', 'cualificadas'];
export type FaultTab = 'apify' | 'companies' | 'apis' | 'external';
export type Fault = ControlItem & {
  /** Días desde la última oferta nueva; `null` = ninguna en 30 días o no se pudo leer (`lastKnown`). Las del motor no traen fecha. */
  last: number | null; lastKnown: boolean; stopped: boolean;
};

export function faultsOf(items: ControlItem[], groups: Group[] | null): Fault[] {
  const last = new Map<string, number>();
  for (const g of groups ?? []) last.set(g.s, Math.min(last.get(g.s) ?? Infinity, g.a));
  return items.map(item => {
    const days = item.engine ? null : last.get(item.source) ?? null;
    // Parada = traía ofertas este mes y ha dejado de traerlas: el fallo que nadie avisa.
    return { ...item, last: days, lastKnown: !item.engine && groups !== null, stopped: days !== null && days > STOPPED_DAYS };
  }).sort((a, b) => URGENCY.indexOf(a.state) - URGENCY.indexOf(b.state) || Number(b.stopped) - Number(a.stopped) || (b.collected ?? -1) - (a.collected ?? -1) || a.name.localeCompare(b.name, 'es'));
}

export type FaultView = 'arreglar' | 'tuyas' | 'paradas' | 'bien' | '';
export const inFaultView = (row: Fault, view: FaultView) => view === '' || (view === 'arreglar' ? !row.done : view === 'tuyas' ? row.owner === 'propietario' : view === 'paradas' ? row.stopped : row.done);

/** Dónde se arregla: un botón que lleve al sitio, o ninguno. Nunca a la misma pantalla. */
export function placeOf(item: Pick<ControlItem, 'source' | 'kind' | 'state' | 'next'>): { label: string; tab: FaultTab } | null {
  if (item.state === 'necesita_dato' && /\bAPIs\b/.test(item.next)) return { label: 'Poner la clave en APIs', tab: 'apis' };
  if (item.source.startsWith('apify-')) return { label: item.state === 'necesita_dato' ? 'Añadir direcciones' : 'Abrir Búsqueda automática', tab: 'apify' };
  if (item.kind === 'empresas') return { label: 'Abrir Empresas', tab: 'companies' };
  if (item.state === 'recoge_sin_cualificar') return { label: 'Ver qué se descarta', tab: 'external' };
  return null;
}
