import type { components } from '../../../packages/contracts/api';
import { ROLE_EVAL_ORDER } from './vocabulary';

// La definición de «lo que ve una alumna», en un solo sitio: los filtros por defecto de su vista.
// Cualquier pantalla que cuente «ofertas visibles» pide ESTA consulta (con sus overrides) y no escribe un
// cuerpo propio: cuando el titular del Resumen y la vista de la alumna se escribieron por separado,
// divergieron en silencio —el Resumen pedía perfiles extra (AE, SDR, mando) y excluía las bilingües—.
export type StudentQuery = components['schemas']['OpportunityQuery'];

const DEFAULTS: StudentQuery = {
  role: null,
  market: 'any',
  days: 10,
  include_bilingual: true,
  starred_only: false,
  include_extra_roles: false,
  modality: 'any',
  sales_motion: 'any',
};

export function studentQuery(overrides: Partial<StudentQuery> = {}): StudentQuery {
  return { ...DEFAULTS, ...overrides };
}

const MARKETS = ['any', 'ES', 'EU', 'LATAM', 'US'] as const;
const MODALITIES = ['any', 'remote', 'hybrid', 'onsite'] as const;
const MOTIONS = ['any', 'outbound', 'inbound'] as const;
const DAYS = [1, 3, 7, 10];

// Los filtros de la URL de la alumna: se validan contra las opciones reales y se aplican sobre la definición
// única, así que un enlace compartido enseña exactamente lo mismo que su vista por defecto. Antes este
// cuerpo se escribía en el componente con `include_extra_roles: true`: un enlace filtrado mostraba AE, SDR
// y mando que su vista oculta. Sin parámetros no hay filtro que aplicar y devuelve `null`.
export function studentQueryFromParams(search: string): StudentQuery | null {
  const params = new URLSearchParams(search);
  if (![...params.keys()].length) return null;
  const use = <T extends string>(value: string, options: readonly T[]): T | null =>
    (options as readonly string[]).includes(value) ? value as T : null;
  const days = Number(params.get('days'));
  return studentQuery({
    role: use(params.get('role') ?? '', ROLE_EVAL_ORDER),
    market: use(params.get('market') ?? 'any', MARKETS) ?? 'any',
    days: DAYS.includes(days) ? days : 10,
    include_bilingual: params.get('bilingual') !== '0',
    modality: use(params.get('modality') ?? 'any', MODALITIES) ?? 'any',
    sales_motion: use(params.get('motion') ?? 'any', MOTIONS) ?? 'any',
  });
}

// Guardadas: la única variante deliberada. Pide la consulta por defecto con los perfiles extra para no perder
// una oferta guardada por haberse publicado en una familia fuera del perfil por defecto.
export function savedStudentQuery(hosted: boolean): StudentQuery {
  return studentQuery({ starred_only: !hosted, include_extra_roles: true });
}
