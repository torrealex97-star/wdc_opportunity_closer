// Reglas de búsqueda con memoria (2026-11-29, orden del propietario): no repetir lo ya recogido, y si un término no trae
// ofertas nuevas en una fecha, PROBARLO EN OTRA fecha en vez de abandonarlo (y volver a él pasado un tiempo). Módulo puro:
// sin red ni base. Recibe el historial de ejecuciones (con `query` y `window_hours`, migración 20261129) y devuelve qué
// buscar ahora y por qué. Una combinación = término × ventana de fechas.
//
//  R1 No repetir: una combinación ejecutada en las últimas `sameComboHours` no se repite (misma página, mismas fechas).
//  R2 Sin novedad: una combinación que terminó bien con 0 ofertas NUEVAS (`items_new` = ofertas de la fuente vistas por primera vez
//     desde que arrancó la ejecución; `harvested` NO sirve: es lo que devolvió el actor, repetidas incluidas; nulo = desconocido, no es 0) espera `emptyRetryDays` antes de repetirse; mientras
//     tanto el MISMO término se prueba con la siguiente ventana de la lista que recibe (`windowsFor`, p. ej. 168 h → 72 h → 24 h; la primera es la de hoy; todas < 10 días) y, si todas
//     están agotadas, se pasa al siguiente término. Nunca se retira un término: pasado el plazo vuelve a probarse.
//  R3 Fallo ≠ vacío: una ejecución fallida no cuenta como «sin novedad» (eso lo gestiona la salud del buscador).
//  R4 Sin historial (ejecuciones anteriores a la migración, sin `query`): no cuenta; se empieza por la rotación del día.
// Si TODAS las combinaciones están en espera devuelve `null`: no se gasta para repetir lo mismo.

export const SAME_COMBO_HOURS = 20;
export const EMPTY_RETRY_DAYS = 3;

export type RunLite = { query?: string | null; window_hours?: number | null; started_at: string; status: string; items_new?: number | null };
export type Pick = { query: string; window_hours: number | null; rule: 'rotacion' | 'otra_fecha' | 'otro_termino'; reason: string };

const key = (query: string, window: number | null) => `${query.trim().toLowerCase()}|${window ?? ''}`;
const OK = (s: string) => /^SUCCEEDED$/i.test(s);

export function pickSearch(
  terms: string[], history: RunLite[],
  opts: { now?: number; windows?: readonly number[]; sameComboHours?: number; emptyRetryDays?: number; startIndex?: number } = {},
): Pick | null {
  const { now = Date.now(), sameComboHours = SAME_COMBO_HOURS, emptyRetryDays = EMPTY_RETRY_DAYS, startIndex = 0 } = opts;
  const windows: Array<number | null> = opts.windows && opts.windows.length ? [...opts.windows] : [null];
  const list = terms.filter(t => t && t.trim());
  if (!list.length) return null;
  // Último resultado de cada combinación (la ejecución más reciente que tenga término).
  const last = new Map<string, RunLite>();
  for (const run of [...history].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))) {
    if (!run.query) continue; // R4
    const k = key(run.query, run.window_hours ?? null);
    if (!last.has(k)) last.set(k, run);
  }
  const ageH = (run: RunLite) => (now - Date.parse(run.started_at)) / 3_600_000;
  for (let i = 0; i < list.length; i++) {
    const term = list[(((startIndex % list.length) + list.length) % list.length + i) % list.length];
    for (let w = 0; w < windows.length; w++) {
      const prev = last.get(key(term, windows[w]));
      if (prev && ageH(prev) < sameComboHours) continue; // R1
      if (prev && OK(prev.status) && prev.items_new === 0 && ageH(prev) < emptyRetryDays * 24) continue; // R2 (R3: solo SUCCEEDED)
      const first = i === 0 && w === 0;
      return {
        query: term, window_hours: windows[w],
        rule: first ? 'rotacion' : i === 0 ? 'otra_fecha' : 'otro_termino',
        reason: first ? 'Término del día.' : i === 0 ? `«${term}» no trajo ofertas nuevas en una fecha: se prueba con otra ventana (${windows[w]} h).` : `«${list[((startIndex % list.length) + list.length) % list.length]}» sin novedad en todas sus fechas: se prueba «${term}».`,
      };
    }
  }
  return null;
}
