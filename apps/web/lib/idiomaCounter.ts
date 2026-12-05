// Celda «Rescate idioma» del panel de fuentes. La regla de idioma acepta un anuncio con **título en
// español y descripción en inglés** y lo etiqueta («Anuncio en español · descripción en inglés»); el
// motor cuenta esos rescates por fuente en `idioma.titulo_es_cuerpo_en`. Aquí solo se presenta: la
// última pasada y la serie de las últimas cinco, de la más reciente a la más vieja.
// Un hueco NO es un cero: un build anterior a la medida no publica el contador y una pasada que no lo
// midió llega como `null`. Ambos se pintan «—» con su causa dicha, nunca como 0.
export type IdiomaRunRow = { id?: unknown; day?: unknown; status?: unknown; titulo_es_cuerpo_en?: unknown };
export type IdiomaCell = { latest: number | null; series: string | null; cause: string | null; label: string };

const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

export function idiomaCell(latest: unknown, runs: unknown): IdiomaCell {
  const value = count(latest);
  const list = Array.isArray(runs) ? runs.filter(row => row && typeof row === 'object') as IdiomaRunRow[] : [];
  if (!list.length) {
    return { latest: value, series: null, cause: 'El motor no publica el contador por pasada (build anterior a la medida).', label: 'sin contador' };
  }
  const values = list.map(row => count(row.titulo_es_cuerpo_en));
  const measured = values.filter(n => n !== null).length;
  return {
    latest: value ?? values[0],
    series: values.map(n => (n === null ? '—' : String(n))).join(' · '),
    cause: measured ? null : 'Las últimas pasadas no midieron el idioma: «—», no cero.',
    label: measured ? `últimas ${list.length} pasadas` : 'sin medir',
  };
}
