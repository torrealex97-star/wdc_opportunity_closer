// Memoria de búsqueda de Apify (migración 20261129): comportamiento con Apify y PostgREST simulados, sin red.
//  · startRun guarda `query` y `window_hours` SOLO si la plantilla del actor admite la ventana.
//  · Si las columnas de memoria no existen aún (migración sin aplicar), una ejecución ya pagada se registra igual.
//  · harvestRun cierra la ejecución y guarda su coste AUNQUE `items_new` no exista; solo anota `items_new` si ninguna otra ejecución
//    de la misma fuente se solapó (si no, null = desconocido, nunca 0).
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apify-memory.mjs
import assert from 'node:assert/strict';
import http from 'node:http';

const state = { columns: true, actors: [], runs: [], offersNew: 3, posts: [], patches: [], dataset: [], rows: [] };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'); let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const send = (s, d, h = {}) => { res.writeHead(s, { 'content-type': 'application/json', ...h }); res.end(JSON.stringify(d)); };
    const path = url.pathname;
    if (path.endsWith('/integration_connections')) return send(200, [{ secret_ciphertext: globalThis.CIPHER }]);
    if (path.includes('/apify_account')) return send(404, { code: 'PGRST205' }); // sin cuentas adicionales
    if (path.endsWith('/apify_actors')) return send(200, state.actors);
    if (path.endsWith('/budget_settings') || path.endsWith('/paid_budget')) return send(200, []);
    if (path.endsWith('/apify_runs')) {
      if (req.method === 'POST') {
        const row = JSON.parse(body); state.posts.push(row);
        if (!state.columns && ('query' in row || 'window_hours' in row)) return send(400, { message: 'column "query" of relation "apify_runs" does not exist' });
        state.runs.push({ ...row, started_at: new Date().toISOString(), harvested: 0 }); return send(201, []);
      }
      if (req.method === 'PATCH') {
        const patch = JSON.parse(body); state.patches.push(patch);
        if (!state.columns && 'items_new' in patch) return send(400, { message: 'column "items_new" of relation "apify_runs" does not exist' });
        return send(200, [{}]);
      }
      return send(200, state.runs);
    }
    if (path.endsWith('/source_settings')) return send(200, []);
    if (path.includes('/rpc/external_upsert')) { const p = JSON.parse(body || '{}'); state.rows.push(...(p.p_rows ?? [])); return send(200, (p.p_rows ?? []).length); }
    if (path.endsWith('/external_offers')) return send(200, [], { 'content-range': `0-0/${state.offersNew}` });
    if (path.startsWith('/v2/acts/') && req.method === 'POST') return send(201, { data: { id: `run${state.posts.length + 1}`, defaultDatasetId: 'ds1' } });
    if (path.startsWith('/v2/actor-runs/')) return send(200, { data: { status: 'SUCCEEDED', usageTotalUsd: 0.2, defaultDatasetId: 'ds1' } });
    if (path.startsWith('/v2/datasets/')) return send(200, state.dataset);
    send(200, {});
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
process.env.SUPABASE_URL = base; process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'; process.env.SUPABASE_PUBLISHABLE_KEY = 'anon';
process.env.ADMIN_SECRETS_KEY = 'admin-secrets-test'; process.env.APIFY_API_BASE = base;
const { encryptSecret } = await import('../../apps/web/lib/secrets.ts');
globalThis.CIPHER = encryptSecret('apify-token');
const { startRun, harvestRun, windowsFor } = await import('../../apps/web/lib/apify.ts');

const results = [];
const step = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };
const LINKEDIN_B = { id: 'a-li', actor: 'cheap_scraper/linkedin-job-scraper', source: 'apify-linkedin', max_items: 50, memory_mb: 512, timeout_s: 300,
  input_template: { keyword: ['{{query}}'], publishedAt: '{{linkedin_window}}', maxItems: '{{max_items}}' } };
const PLAIN = { id: 'a-pl', actor: 'x/plain', source: 'apify-indeed', max_items: 50, memory_mb: 512, timeout_s: 300, input_template: { position: '{{query}}', maxRows: '{{max_items}}' } };
const reset = (columns = true) => { Object.assign(state, { columns, runs: [], posts: [], patches: [], offersNew: 3, actors: [LINKEDIN_B, PLAIN], dataset: [], rows: [] }); };

await step('startRun guarda término y ventana cuando la plantilla admite ventana', async () => {
  reset(); const r = await startRun(LINKEDIN_B, 'cron', 'https://app.test', { vars: { query: 'closer online' }, window: 24 });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(state.posts[0].query, 'closer online'); assert.equal(state.posts[0].window_hours, 24);
});
await step('sin hueco de fecha en la plantilla NO se registra ventana (no se promete lo que el actor no recibe)', async () => {
  reset(); const r = await startRun(PLAIN, 'cron', 'https://app.test', { vars: { query: 'closer' }, window: 24 });
  assert.equal(r.ok, true); assert.equal(state.posts[0].query, 'closer'); assert.ok(!('window_hours' in state.posts[0]), 'window_hours debe faltar');
  assert.deepEqual(windowsFor(PLAIN.input_template), []);
});
await step('sin migración: la ejecución pagada se registra igual (segundo intento sin columnas de memoria)', async () => {
  reset(false); const r = await startRun(LINKEDIN_B, 'cron', 'https://app.test', { vars: { query: 'closer online' }, window: 168 });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(state.posts.length, 2); assert.ok(!('query' in state.posts[1]));
});
const RUN = { id: 'r1', actor_id: 'a-li', run_id: 'run1', dataset_id: 'ds1', status: 'RUNNING', started_at: new Date(Date.now() - 600_000).toISOString(), finished_at: null, items_total: null, harvested: 0, cost_usd: null, error: null };
await step('harvestRun cierra la ejecución y guarda el coste con la migración aplicada, y anota items_new', async () => {
  reset(); const out = await harvestRun(RUN, LINKEDIN_B);
  assert.equal(out.done, true, JSON.stringify(out));
  const closing = state.patches.find(p => 'cost_usd' in p); assert.ok(closing && closing.cost_usd === 0.2 && !('items_new' in closing), 'el cierre lleva coste y NO items_new');
  assert.ok(state.patches.some(p => p.items_new === 3), 'items_new va en un PATCH aparte');
});
await step('harvestRun SIN la migración: cierra igual (done) y no se queda reintentando para siempre', async () => {
  reset(false); const out = await harvestRun(RUN, LINKEDIN_B);
  assert.equal(out.done, true, JSON.stringify(out)); assert.ok(state.patches.some(p => 'cost_usd' in p), 'el coste se guardó');
});
await step('si otra ejecución de la misma fuente se solapó, items_new queda sin anotar (desconocido, no 0)', async () => {
  reset(); state.actors = [LINKEDIN_B, { ...LINKEDIN_B, id: 'a-li2' }];
  state.runs = [{ actor_id: 'a-li2', run_id: 'otra', status: 'SUCCEEDED', started_at: new Date(Date.now() - 300_000).toISOString(), harvested: 5 }];
  const out = await harvestRun(RUN, LINKEDIN_B); assert.equal(out.done, true);
  assert.ok(!state.patches.some(p => 'items_new' in p), 'no debe anotar items_new con solape');
});

await step('cada oferta guarda el término de su ejecución (raw.query): base para retirar términos con datos, no a ciegas', async () => {
  reset(); state.dataset = [{ title: 'Closer de ventas', url: 'https://x.test/1', company: 'ACME', description: 'Cierre de ventas high ticket, remoto y en español.' }];
  const out = await harvestRun({ ...RUN, run_id: 'runq', query: 'closer digital' }, LINKEDIN_B);
  assert.equal(out.done, true, JSON.stringify(out));
  assert.equal(state.rows.length, 1, 'una oferta guardada');
  assert.equal(state.rows[0].raw.query, 'closer digital');
});
await step('sin término en la ejecución no se inventa uno', async () => {
  reset(); state.dataset = [{ title: 'Closer de ventas', url: 'https://x.test/2', company: 'ACME', description: 'Cierre de ventas high ticket, remoto y en español.' }];
  await harvestRun({ ...RUN, run_id: 'runnq', query: null }, LINKEDIN_B);
  assert.equal(state.rows.length, 1); assert.ok(!('query' in state.rows[0].raw));
});

for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? '\n      ' + message : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
server.close(); process.exit(failed ? 1 : 0);
