// El motor recoge por CONECTOR («himalayas-closer», «freehire-latam-closer», «jobtoday-vendedor»…) y el
// catálogo nombra PORTALES («himalayas», «freehire», «jobtoday»). Cruzarlos por código exacto hacía que el
// panel enseñara «Himalayas · Fuera del cloud» mientras el motor la estaba recogiendo: una fuente conectada
// que se lee como apagada. Aquí se agrupan los conectores por su portal y se suman sus cifras.
// `idioma` es el contador del rescate de idioma (título ES + cuerpo EN) de la última pasada y
// `idioma_runs` su serie por run. Un build anterior no los publica: llegan ausentes o `null`, que no
// es lo mismo que 0 y se pinta «—» (ver `lib/idiomaCounter.ts`).
export type IdiomaRunRow = { id?: unknown; day?: unknown; status?: unknown; titulo_es_cuerpo_en?: unknown };
export type CloudRow = { code: string; name: string; run_status: string | null; fetched: number | null; catalog: number; eligible: number; selected: number; warning: string | null; idioma?: number | null; idioma_runs?: IdiomaRunRow[] | null };
export type FamilyRow = CloudRow & { connectors: number; connectors_detail: Array<{ code: string; run_status: string | null; fetched: number | null }> };

// Portales con varios conectores: el código del motor empieza por el del catálogo.
const BASES = ['jobtoday', 'freehire', 'himalayas', 'workable'];
// Conectores cuyo código NO es el del catálogo. Sin esto, un portal recogido se leía como apagado:
// `getonbrd` frente a `getonbrd-public`, `remotive-sales` frente a `remotive`, etc.
const ALIAS: Record<string, string> = {
  getonbrd: 'getonbrd-public',
  'remotive-sales': 'remotive',
  'jobicy-marketing': 'jobicy',
  'freelancer-closer': 'freelancer',
};

// Estos slugs de JobToday son entradas PROPIAS del catálogo (cada una es una página del portal), así
// que no se funden en el agregado `jobtoday`: si el motor los recoge, el panel debe enseñarlos como
// conectados uno a uno, no sumados al genérico.
const OWN_ENTRIES = new Set(['jobtoday-telemarketing', 'jobtoday-remoto', 'jobtoday-ventas', 'jobtoday-comercial']);

export const catalogCodeFor = (code: string): string => OWN_ENTRIES.has(code) ? code
  : ALIAS[code] ?? BASES.find(b => code === b || code.startsWith(`${b}-`)) ?? code;

// Un conector caído no se diluye en un «completada»: el estado del portal es el peor de sus conectores.
const SEVERITY: Record<string, number> = { failed: 5, deferred: 4, running: 3, queued: 2, completed: 1 };
const worst = (a: string | null, b: string | null) => ((SEVERITY[b ?? ''] ?? 0) > (SEVERITY[a ?? ''] ?? 0) ? b : a);

export function groupByFamily(rows: CloudRow[]): Map<string, FamilyRow> {
  const out = new Map<string, FamilyRow>();
  for (const row of rows) {
    const code = catalogCodeFor(row.code);
    const seen = out.get(code);
    if (!seen) {
      out.set(code, { ...row, code, connectors: 1, connectors_detail: [{ code: row.code, run_status: row.run_status, fetched: row.fetched }] });
      continue;
    }
    const fetched = seen.fetched === null || row.fetched === null ? (seen.fetched ?? row.fetched) : seen.fetched + row.fetched;
    out.set(code, {
      ...seen,
      // El nombre del portal es el del catálogo; el del conector se conserva en el detalle.
      name: seen.name,
      run_status: worst(seen.run_status, row.run_status),
      fetched,
      catalog: seen.catalog + row.catalog,
      eligible: seen.eligible + row.eligible,
      selected: seen.selected + row.selected,
      // Lo rescatado por idioma se suma; la serie por run solo se conserva con un conector, porque
      // pasadas de conectores distintos no se pueden alinear sin inventar el orden.
      idioma: seen.idioma == null || row.idioma == null ? (seen.idioma ?? row.idioma ?? null) : seen.idioma + row.idioma,
      idioma_runs: null,
      warning: [seen.warning, row.warning].filter(Boolean).join(' · ') || null,
      connectors: seen.connectors + 1,
      connectors_detail: [...seen.connectors_detail, { code: row.code, run_status: row.run_status, fetched: row.fetched }],
    });
  }
  return out;
}
