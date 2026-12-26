// Datos de la alumna que se guardan en este navegador (las ofertas guardadas, además, en su cuenta). Claves fijas y sin espacio por
// cuenta, así que en un ordenador compartido las vería la siguiente persona: se borran al cerrar sesión y al
// «Borrar mi perfil» (el borrado del servidor no puede alcanzarlas).
export const SAVED_OFFERS_KEY = 'wdc_saved_offers';
export const SAVED_SYNCED_KEY = 'wdc_saved_offers_synced';
export const STUDENT_LOCAL_KEYS = [
  'wdc_practice_history', 'wdc_training_precall', 'wdc_training_exam', SAVED_OFFERS_KEY, SAVED_SYNCED_KEY,
  // Ruta importada, tests por lección y frase diaria: también son datos de esta alumna en este navegador.
  'wdc_training_lessons', 'wdc_training_quizzes', 'wdc_training_quiz_best', 'wdc_quote_seed', 'wdc_quote_saved', 'wdc_quote_read',
] as const;

/** Quita del navegador todo lo que la alumna dejó en él. Sin almacenamiento disponible no hace nada. */
export function clearStudentLocalData(storage: Pick<Storage, 'removeItem'> | null = typeof window === 'undefined' ? null : safeStorage()): number {
  let removed = 0;
  for (const key of STUDENT_LOCAL_KEYS) { try { storage?.removeItem(key); removed++; } catch { /* sin almacenamiento */ } }
  return removed;
}
function safeStorage(): Storage | null { try { return window.localStorage; } catch { return null; } }
