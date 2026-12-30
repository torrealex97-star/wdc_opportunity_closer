// Marcador por fuente: cruza los estados del tablero de candidaturas con la fuente de la oferta.
// Es lo que convierte el tablero de la alumna en una señal de calidad del motor — y solo eso: aquí
// no se retira nada. Piezas puras para poder medirlas sin base de datos; el lector vive en la ruta.

// Envíos mínimos por fuente para que comparar dos fuentes no sea comparar ruido. Es un umbral DECLARADO
// (heurístico, no una prueba de significación): con menos, la diferencia entre dos tasas no es concluyente.
export const MIN_SENDS_TO_COMPARE = 30;
export type AppStatusLite = { offer_ref: string; status: string; created_at?: string | null; applied_at?: string | null; offer_source?: string | null };
// Mismo formato que `external_offers.source`: lo que no encaja se ignora.
const SOURCE = /^[a-z0-9-]{2,40}$/;
// Coste YA registrado (USD) por fuente y tipo de cambio para pasarlo a euros. Ausente = no se pudo leer:
// todas las columnas de coste salen en `null` (—), nunca en 0.
export type CostInput = {
  usdBySource: Map<string, number>;
  // Fuentes con alguna ejecución sin importe informado: su coste es un mínimo.
  partial: Set<string>;
  // Euros por dólar. `null` = no se pudo leer el tipo: el coste en € queda en «—».
  eurPerUsd: number | null;
};
export type SourceRow = {
  source: string;
  // Anuncios ingeridos vivos de esa fuente (la base los cuenta, no una muestra).
  ingested: number | null;
  sent: number;
  responded: number;
  interviews: number;
  offers: number;
  rejected: number;
  // Por cada 1.000 anuncios ingeridos. `null` cuando no hay denominador: un hueco no es un cero.
  per_1000: { sent: number | null; responded: number | null; interviews: number | null; offers: number | null };
  // Coste registrado en USD (Apify + respaldo de SerpApi). `null` = no hay coste registrado (no es 0).
  cost_usd: number | null;
  // El mismo coste en euros. `null` si falta el tipo de cambio o el coste.
  cost_eur: number | null;
  // Coste registrado dividido por envíos y por entrevistas. `null` sin coste o sin denominador.
  per_send_eur: number | null;
  per_interview_eur: number | null;
  // El coste es un mínimo: alguna ejecución no informó importe.
  cost_partial: boolean;
  // Embudo: preparadas = candidaturas creadas (acumulado); vistas = abrió el anuncio y aún no lo ha
  // enviado (foto de ahora); enviadas_alguna_vez = tiene `applied_at` (acumulado).
  prepared: number;
  opened: number;
  sent_ever: number;
  // Cuántos envíos faltan para que esta fuente se pueda comparar con otra, y si ya se puede.
  sends_missing: number;
  conclusive: boolean;
  // Candidaturas cuya oferta ya no está en la tabla (borrada o caducada): se cuentan aparte en vez de
  // inventarles una fuente.
  unlinked?: boolean;
};

export const SENT_STATUSES = ['applied', 'responded', 'interview', 'offer', 'rejected'] as const;
const RESPONDED = ['responded', 'interview', 'offer', 'rejected'];
// `interview` incluye la oferta: una oferta es una entrevista que salió bien, y contarla en las dos
// columnas sería contar dos veces el mismo éxito.
const INTERVIEW = ['interview', 'offer'];

const rate = (count: number, base: number | null): number | null => {
  if (base === null || base <= 0) return null;
  return Math.round((count / base) * 1000 * 10) / 10;
};
const money = (value: number, digits = 4) => Math.round(value * 10 ** digits) / 10 ** digits;

/** Agrupa candidaturas por fuente y calcula el marcador. `sourcesOf` mapea `offer_ref` → fuente. */
export function scorecard(
  applications: AppStatusLite[],
  sourcesOf: Map<string, string>,
  ingested: Map<string, number | null>,
  costs?: CostInput,
): SourceRow[] {
  const rows = new Map<string, SourceRow>();
  const row = (source: string): SourceRow => {
    const found = rows.get(source);
    if (found) return found;
    const created: SourceRow = {
      source, ingested: ingested.get(source) ?? null, sent: 0, responded: 0, interviews: 0, offers: 0, rejected: 0,
      per_1000: { sent: null, responded: null, interviews: null, offers: null },
      cost_usd: null, cost_eur: null, per_send_eur: null, per_interview_eur: null, cost_partial: false,
      prepared: 0, opened: 0, sent_ever: 0, sends_missing: MIN_SENDS_TO_COMPARE, conclusive: false,
    };
    rows.set(source, created);
    return created;
  };

  let unlinked = 0;
  let unlinkedPrepared = 0, unlinkedSentEver = 0;
  for (const application of applications) {
    // La fuente guardada al marcar vale también para ofertas del motor, que no están en external_offers.
    const stored = application.offer_source && SOURCE.test(application.offer_source) ? application.offer_source : null;
    const source = stored ?? sourcesOf.get(application.offer_ref);
    if (!source) { unlinked += 1; unlinkedPrepared += 1; if (application.applied_at) unlinkedSentEver += 1; continue; }
    const target = row(source);
    // Toda candidatura existe porque ella la preparó; el embudo empieza aquí.
    target.prepared += 1;
    if (application.status === 'opened') target.opened += 1;
    if (application.applied_at) target.sent_ever += 1;
    if ((SENT_STATUSES as readonly string[]).includes(application.status)) target.sent += 1;
    if (RESPONDED.includes(application.status)) target.responded += 1;
    if (INTERVIEW.includes(application.status)) target.interviews += 1;
    if (application.status === 'offer') target.offers += 1;
    if (application.status === 'rejected') target.rejected += 1;
  }

  // Las fuentes ingeridas sin ninguna candidatura también salen: son justo las que hay que mirar.
  for (const [source, count] of ingested) if (!rows.has(source)) row(source).ingested = count;
  // Y una fuente que gastó dinero sin dejar anuncios vivos también: el coste sin catálogo es una señal.
  // Su denominador queda en «—» porque no hay anuncios vivos que contar.
  for (const source of costs?.usdBySource.keys() ?? []) if (!rows.has(source)) row(source);

  const out = [...rows.values()].map(item => {
    const usd = costs?.usdBySource.get(item.source);
    const cost_usd = usd === undefined ? null : money(usd, 6);
    const cost_eur = cost_usd === null || costs?.eurPerUsd == null ? null : money(cost_usd * costs.eurPerUsd);
    return {
      ...item,
      cost_usd, cost_eur,
      per_send_eur: cost_eur === null || item.sent === 0 ? null : money(cost_eur / item.sent),
      per_interview_eur: cost_eur === null || item.interviews === 0 ? null : money(cost_eur / item.interviews),
      cost_partial: costs?.partial.has(item.source) ?? false,
      sends_missing: Math.max(0, MIN_SENDS_TO_COMPARE - item.sent_ever),
      conclusive: item.sent_ever >= MIN_SENDS_TO_COMPARE,
      per_1000: {
        sent: rate(item.sent, item.ingested),
        responded: rate(item.responded, item.ingested),
        interviews: rate(item.interviews, item.ingested),
        offers: rate(item.offers, item.ingested),
      },
    };
  });
  // Orden por lo que sirve para decidir: rendimiento (entrevistas por 1.000), después volumen y nombre.
  out.sort((a, b) => (b.per_1000.interviews ?? -1) - (a.per_1000.interviews ?? -1)
    || (b.per_1000.sent ?? -1) - (a.per_1000.sent ?? -1)
    || b.sent - a.sent
    || (b.ingested ?? 0) - (a.ingested ?? 0)
    || a.source.localeCompare(b.source));
  if (unlinked) out.push({ source: 'sin fuente localizable', ingested: null, sent: unlinked, responded: 0, interviews: 0, offers: 0, rejected: 0, per_1000: { sent: null, responded: null, interviews: null, offers: null }, cost_usd: null, cost_eur: null, per_send_eur: null, per_interview_eur: null, cost_partial: false, prepared: unlinkedPrepared, opened: 0, sent_ever: unlinkedSentEver, sends_missing: 0, conclusive: false, unlinked: true });
  return out;
}

// ── Por proveedor ─────────────────────────────────────────────────────────────────────────────
// El marcador agrupa por FUENTE (de dónde salió el anuncio); el panel de APIs necesita la otra
// lectura: quién cobra por traerlas. `apify-*` y `serpapi-*` son los códigos que ya escriben importe
// (ejecuciones de Apify y nota del respaldo); las claves oficiales (InfoJobs, Adzuna, Jooble) usan su
// propio código como fuente y no registran gasto, así que su coste es «—», no 0.
const KEY_PROVIDERS = ['infojobs', 'adzuna', 'jooble', 'groq', 'openai', 'resend'];
/** Proveedor que paga una fuente, o `null` para las fuentes gratuitas del motor (RSS, APIs públicas). */
export function providerOfSource(source: string): string | null {
  const head = source.split('-')[0];
  if (head === 'apify' || head === 'serpapi') return head;
  return KEY_PROVIDERS.includes(source) ? source : null;
}

export type ProviderInput = { provider: string; name: string; configured: boolean };
export type ProviderRow = {
  provider: string;
  name: string;
  configured: boolean;
  // Coste registrado de sus fuentes. `null` = no hay importe registrado (no significa gratis).
  cost_usd: number | null;
  cost_eur: number | null;
  cost_partial: boolean;
  // Por qué el coste está en «—»: sin importe anotado o sin tipo de cambio.
  cost_reason: 'sin_coste' | 'sin_tipo_de_cambio' | null;
  // Fuentes de ese proveedor con actividad medida, y sus cifras sumadas.
  sources: number;
  ingested: number | null;
  sent: number;
  responded: number;
  interviews: number;
  offers: number;
  per_send_eur: number | null;
  per_interview_eur: number | null;
};

/**
 * Agrupa las filas del marcador por proveedor y suma su gasto y su rendimiento. Un proveedor sin
 * filas (Groq, OpenAI…) sale con «—» y con su estado de clave, para que la lista sea la de APIs y no
 * solo la de quien ya gastó. Las fuentes gratuitas del motor no aparecen aquí: no hay proveedor.
 */
export function providerBreakdown(rows: SourceRow[], providers: ProviderInput[]): ProviderRow[] {
  const out = new Map<string, ProviderRow>();
  const base = (provider: string): ProviderRow => {
    const found = out.get(provider);
    if (found) return found;
    const meta = providers.find(p => p.provider === provider);
    const created: ProviderRow = {
      provider, name: meta?.name ?? provider, configured: meta?.configured ?? false,
      cost_usd: null, cost_eur: null, cost_partial: false, cost_reason: null,
      sources: 0, ingested: null, sent: 0, responded: 0, interviews: 0, offers: 0,
      per_send_eur: null, per_interview_eur: null,
    };
    out.set(provider, created);
    return created;
  };
  for (const provider of providers) base(provider.provider);

  for (const row of rows) {
    if (row.unlinked) continue;
    const provider = providerOfSource(row.source);
    if (!provider) continue;
    const target = base(provider);
    target.sources += 1;
    target.sent += row.sent;
    target.responded += row.responded;
    target.interviews += row.interviews;
    target.offers += row.offers;
    if (row.ingested !== null) target.ingested = (target.ingested ?? 0) + row.ingested;
    if (row.cost_usd !== null) target.cost_usd = money((target.cost_usd ?? 0) + row.cost_usd, 6);
    if (row.cost_eur !== null) target.cost_eur = money((target.cost_eur ?? 0) + row.cost_eur);
    if (row.cost_partial) target.cost_partial = true;
  }

  const list = [...out.values()].map(item => ({
    ...item,
    cost_reason: item.cost_usd === null ? 'sin_coste' as const : item.cost_eur === null ? 'sin_tipo_de_cambio' as const : null,
    per_send_eur: item.cost_eur === null || item.sent === 0 ? null : money(item.cost_eur / item.sent),
    per_interview_eur: item.cost_eur === null || item.interviews === 0 ? null : money(item.cost_eur / item.interviews),
  }));
  // Primero quien tiene gasto medido (más gasto arriba), luego quien tiene actividad, y al final los
  // proveedores sin dato: la tabla se lee de lo que se puede decidir a lo que solo informa.
  list.sort((a, b) => (b.cost_eur ?? -1) - (a.cost_eur ?? -1)
    || (b.sent + b.interviews) - (a.sent + a.interviews)
    || a.name.localeCompare(b.name));
  return list;
}

/** Totales por proveedor para el rótulo: solo suma importes existentes; si no hay ninguno, «—». */
export function providerTotals(rows: ProviderRow[]) {
  const withCost = rows.filter(row => row.cost_eur !== null);
  const usd = rows.filter(row => row.cost_usd !== null);
  const cost_eur = withCost.length ? money(withCost.reduce((total, row) => total + (row.cost_eur ?? 0), 0)) : null;
  const cost_usd = usd.length ? money(usd.reduce((total, row) => total + (row.cost_usd ?? 0), 0), 6) : null;
  const sent = rows.reduce((total, row) => total + row.sent, 0);
  const interviews = rows.reduce((total, row) => total + row.interviews, 0);
  return {
    providers: rows.length,
    funded: usd.length,
    cost_usd, cost_eur,
    sent, interviews,
    per_send_eur: cost_eur === null || sent === 0 ? null : money(cost_eur / sent),
    per_interview_eur: cost_eur === null || interviews === 0 ? null : money(cost_eur / interviews),
    cost_partial: rows.some(row => row.cost_partial),
  };
}

/** Totales de la tabla, para el rótulo de arriba. */
export function scorecardTotals(rows: SourceRow[]) {
  const sum = (pick: (row: SourceRow) => number) => rows.reduce((total, row) => total + pick(row), 0);
  const linked = rows.filter(row => !row.unlinked);
  // El coste total solo suma lo que tiene importe; si nada lo tiene, es un hueco (—), no 0.
  const usd = rows.filter(row => row.cost_usd !== null);
  const eur = rows.filter(row => row.cost_eur !== null);
  const cost_usd = usd.length ? money(usd.reduce((total, row) => total + (row.cost_usd ?? 0), 0), 6) : null;
  const cost_eur = eur.length ? money(eur.reduce((total, row) => total + (row.cost_eur ?? 0), 0)) : null;
  const sent = sum(row => row.sent), interviews = sum(row => row.interviews);
  return {
    sources: linked.length,
    ingested: sum(row => row.ingested ?? 0),
    sent, responded: sum(row => row.responded),
    interviews, offers: sum(row => row.offers),
    cost_sources: eur.length,
    cost_usd, cost_eur,
    per_send_eur: cost_eur === null || sent === 0 ? null : money(cost_eur / sent),
    per_interview_eur: cost_eur === null || interviews === 0 ? null : money(cost_eur / interviews),
    cost_partial: rows.some(row => row.cost_partial),
    prepared: sum(row => row.prepared), opened: sum(row => row.opened), sent_ever: sum(row => row.sent_ever),
    conclusive_sources: linked.filter(row => row.conclusive).length,
  };
}
