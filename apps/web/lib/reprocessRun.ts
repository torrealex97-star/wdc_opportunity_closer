// Orquestación en cliente del reproceso de ofertas guardadas: en seco o aplicado, siempre por lotes
// con el cursor `next_after` que devuelve la API (`after` en la siguiente llamada). No envía ni toca
// `editorial_status`: eso vive solo en la ruta del servidor y en `reprocessOffers.ts`.
export type ReprocessSample = {
  id: string; source: string; title: string;
  before: Record<string, unknown>; after: Record<string, unknown>;
};

export type ReprocessSummary = {
  dry_run: boolean; scanned: number; truncated: boolean; next_after: string | null;
  changed: number; updated: number; failed_writes: number;
  by_change: Record<string, number>; by_source: Record<string, number>;
  samples: ReprocessSample[];
};

export type ReprocessRequest = {
  action: 'reprocess'; dry_run: boolean; limit?: number; after?: string;
};

export type ReprocessPost = (body: ReprocessRequest) => Promise<ReprocessSummary>;

export type ReprocessTotals = {
  dry_run: boolean; batches: number; scanned: number; changed: number; updated: number; failed_writes: number;
  by_change: Record<string, number>; by_source: Record<string, number>;
  samples: ReprocessSample[]; truncated: boolean; next_after: string | null;
};

export const REPROCESS_BATCH_LIMIT = 200;
export const REPROCESS_MAX_BATCHES = 200;

const addCounts = (into: Record<string, number>, from: Record<string, number> | undefined) => {
  for (const [key, value] of Object.entries(from ?? {})) into[key] = (into[key] ?? 0) + value;
};

export async function runReprocessBatches(
  post: ReprocessPost,
  opts: { dryRun: boolean; limit?: number; after?: string; maxBatches?: number; onBatch?: (progress: { batch: number; summary: ReprocessSummary; totals: ReprocessTotals }) => void },
): Promise<ReprocessTotals> {
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? REPROCESS_BATCH_LIMIT), 1), 500);
  const maxBatches = Math.max(Math.floor(opts.maxBatches ?? REPROCESS_MAX_BATCHES), 1);
  const totals: ReprocessTotals = {
    dry_run: opts.dryRun, batches: 0, scanned: 0, changed: 0, updated: 0, failed_writes: 0,
    by_change: {}, by_source: {}, samples: [], truncated: false, next_after: null,
  };
  let cursor = opts.after;
  for (let batch = 1; batch <= maxBatches; batch++) {
    const summary = await post({ action: 'reprocess', dry_run: opts.dryRun, limit, ...(cursor ? { after: cursor } : {}) });
    totals.batches = batch;
    totals.scanned += summary.scanned;
    totals.changed += summary.changed;
    totals.updated += summary.updated;
    totals.failed_writes += summary.failed_writes;
    addCounts(totals.by_change, summary.by_change);
    addCounts(totals.by_source, summary.by_source);
    for (const sample of summary.samples ?? []) if (totals.samples.length < 20) totals.samples.push(sample);
    totals.truncated = Boolean(summary.truncated);
    totals.next_after = summary.next_after ?? null;
    opts.onBatch?.({ batch, summary, totals });
    if (!summary.truncated) {
      totals.truncated = false;
      totals.next_after = null;
      return totals;
    }
    // Un cursor repetido o ausente no puede hacer un bucle infinito: se devuelve el corte tal cual.
    if (!summary.next_after || summary.next_after === cursor) return totals;
    cursor = summary.next_after;
  }
  return totals;
}
