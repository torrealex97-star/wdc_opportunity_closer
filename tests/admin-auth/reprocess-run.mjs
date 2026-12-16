// Orquestación del botón de Fuentes: en seco y aplicado por lotes con el cursor de la API, sin tocar el estado editorial.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/reprocess-run.mjs
import assert from 'node:assert/strict';
import { runReprocessBatches } from '../../apps/web/lib/reprocessRun.ts';

let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };
const summary = over => ({
  dry_run: true, scanned: 2, truncated: false, next_after: null, changed: 1, updated: 0, failed_writes: 0,
  by_change: { market: 1 }, by_source: { 'apify-upwork': 1 }, samples: [], ...over,
});

await step('en seco: recorre el cursor y nunca pide aplicar', async () => {
  const calls = [];
  const post = async body => {
    calls.push(body);
    return calls.length === 1
      ? summary({ dry_run: true, truncated: true, next_after: 'id-2' })
      : summary({ dry_run: true, scanned: 1, changed: 0, by_change: {}, by_source: { 'apify-upwork': 1 }, truncated: false, next_after: null });
  };
  const totals = await runReprocessBatches(post, { dryRun: true, limit: 2 });
  assert.deepEqual(calls, [
    { action: 'reprocess', dry_run: true, limit: 2 },
    { action: 'reprocess', dry_run: true, limit: 2, after: 'id-2' },
  ]);
  assert.equal(totals.batches, 2); assert.equal(totals.scanned, 3); assert.equal(totals.changed, 1); assert.equal(totals.updated, 0);
  assert.equal(totals.truncated, false); assert.equal(totals.next_after, null);
  assert.ok(calls.every(call => call.dry_run === true && !('editorial_status' in call)), 'solo en seco y sin estado editorial');
});

await step('aplicado: sigue el cursor por lotes y suma las actualizadas', async () => {
  const calls = [];
  const post = async body => {
    calls.push(body);
    return calls.length === 1
      ? summary({ dry_run: false, updated: 1, truncated: true, next_after: 'id-2' })
      : summary({ dry_run: false, scanned: 1, changed: 1, updated: 1, by_source: { 'apify-upwork': 1 }, truncated: false, next_after: null });
  };
  const totals = await runReprocessBatches(post, { dryRun: false, limit: 2 });
  assert.deepEqual(calls, [
    { action: 'reprocess', dry_run: false, limit: 2 },
    { action: 'reprocess', dry_run: false, limit: 2, after: 'id-2' },
  ]);
  assert.equal(totals.batches, 2); assert.equal(totals.scanned, 3); assert.equal(totals.updated, 2); assert.equal(totals.by_source['apify-upwork'], 2);
  assert.ok(calls.every(call => !('editorial_status' in call)), 'la petición no lleva estado editorial');
});

await step('cursor repetido, ausente o corte: no entra en bucle infinito', async () => {
  const repeated = [];
  const totals = await runReprocessBatches(async body => { repeated.push(body); return summary({ dry_run: false, updated: 1, truncated: true, next_after: 'id-2' }); }, { dryRun: false, limit: 2 });
  assert.equal(repeated.length, 2, 'el cursor repetido se detecta y no se llama una tercera vez');
  assert.equal(totals.truncated, true); assert.equal(totals.next_after, 'id-2');
  const missing = [];
  const cut = await runReprocessBatches(async body => { missing.push(body); return summary({ dry_run: false, truncated: true, next_after: null }); }, { dryRun: false, limit: 2 });
  assert.equal(missing.length, 1); assert.equal(cut.truncated, true); assert.equal(cut.next_after, null);
});

await step('maxBatches corta y conserva el cursor; onBatch informa de cada lote', async () => {
  const calls = [], batches = [];
  const post = async body => {
    calls.push(body);
    return summary({ dry_run: false, updated: 1, truncated: true, next_after: calls.length === 1 ? 'id-2' : 'id-3' });
  };
  const totals = await runReprocessBatches(post, { dryRun: false, limit: 2, maxBatches: 2, onBatch: ({ batch }) => batches.push(batch) });
  assert.equal(calls.length, 2); assert.deepEqual(batches, [1, 2]);
  assert.equal(totals.truncated, true); assert.equal(totals.next_after, 'id-3');
});

await step('error de la API: se propaga con su mensaje', async () => {
  await assert.rejects(() => runReprocessBatches(async () => { throw new Error('No se pudo leer las ofertas para reprocesar.'); }, { dryRun: true }), /No se pudo leer las ofertas/);
});

console.log(`\n${passed}/${passed + failed} pasos OK`);
if (failed) process.exit(1);
