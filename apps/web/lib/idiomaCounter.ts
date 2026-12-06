// Celda «Rescate idioma» del panel de fuentes. La regla de idioma acepta un anuncio con **título en
// español y descripción en inglés** y lo etiqueta («Anuncio en español · descripción en inglés»); el
// motor cuenta esos rescates por fuente en `idioma.titulo_es_cuerpo_en` y publica la serie de las
// últimas cinco pasadas (`idioma_runs`, de la más reciente a la más vieja).
// Un hueco NO es un cero: un build anterior no publica la serie y una pasada que no midió llega como
// `null`. Ambos se pintan «—» con su causa dicha, nunca como 0.
export type IdiomaCell = { latest: number | null; series: string | null; cause: string | null; label: string };

const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

export function idiomaCell(latest: unknown, runs: unknown): IdiomaCell {
  const value = count(latest);
  const list = Array.isArray(runs) ? runs.map(count) : [];
  if (!list.length) {
    return { latest: value, series: null, cause: 'Sin serie de pasadas: el motor no publica el contador por run (build anterior) o la fuente no ha corrido en las últimas cinco.', label: 'sin serie' };
  }
  const measured = list.filter(n => n !== null).length;
  return {
    latest: value ?? list[0],
    series: list.map(n => (n === null ? '—' : String(n))).join(' · '),
    cause: measured ? null : 'Las últimas pasadas no midieron el idioma: «—», no cero.',
    label: measured ? `últimas ${list.length} pasadas` : 'sin medir',
  };
}
