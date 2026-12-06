import type { components } from '../../../packages/contracts/api';

// La definición de «lo que ve una alumna», en un solo sitio: los filtros por defecto de su vista.
// Cualquier pantalla que cuente «ofertas visibles» tiene que pedir ESTA consulta (con sus overrides) y no
// escribir un cuerpo propio: si el titular del Resumen y la vista de la alumna se escriben por separado,
// divergen en silencio —pasó: el Resumen pedía perfiles extra (AE, SDR, mando) y excluía las bilingües—.
export type StudentQuery = components['schemas']['OpportunityQuery'];

export const STUDENT_DEFAULTS: StudentQuery = {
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
  return { ...STUDENT_DEFAULTS, ...overrides };
}
