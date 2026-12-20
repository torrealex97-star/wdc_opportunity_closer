// Code review fase 3: paginación/truncado de gasto y métricas, fuentes sin dato que no son inactivas,
// cuerpos JSON que no son objeto y recuentos sin Content-Range que no son cero.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/reviewfase3.mjs
import http from 'node:http';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const now = new Date();
const iso = now.toISOString();
let mode = 'paged';
// 1.205 ejecuciones y 1.005 ofertas: obligan a más de una página de 1.000.
const runs = Array.from({ length: 1205 }, (_, i) => ({ id: `run-${String(i).padStart(5, '0')}`, cost_usd: 1, started_at: iso, status: 'SUCCEEDED' }));
const offers = Array.from({ length: 1005 }, () => ({ source: 'apify-jobspy', score: 70, spain: true, editorial_status: 'approved', first_seen_at: iso, reviewed_by: null, reviewed_at: null }));
const decisions = Array.from({ length: 1005 }, () => ({ reviewed_by: 'auto-reglas', reviewed_at: iso }));

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const q = Object.fromEntries(url.searchParams);
  const send = (code, body, headers = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
  if (url.pathname === '/rest/v1/apify_runs') {
    if (mode === 'ignoreOffsetRuns') return send(200, runs.slice(0, 1000));
    const offset = Number(q.offset) || 0, limit = Number(q.limit) || 1000;
    return send(200, runs.slice(offset, offset + limit));
  }
  if (url.pathname === '/rest/v1/external_offers') {
    if (q.select === 'id') {
      if (mode === 'missingContentRange') return send(200, []);
      if (mode === 'invalidContentRange') return send(200, [], { 'content-range': '0-0/abc' });
      return send(200, [], { 'content-range': '*/0' });
    }
    const table = (q.select ?? '').startsWith('source') ? offers : decisions;
    const offset = Number(q.offset) || 0, limit = Number(q.limit) || 1000;
    return send(200, table.slice(offset, offset + limit));
  }
  return send(200, []);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
process.env.SUPABASE_URL = `http://127.0.0.1:${server.address().port}`;
process.env.SUPABASE_PUBLISHABLE_KEY = 'anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.ADMIN_PUBLIC_URL = 'https://app.test.dev';

const { monthSpent } = await import('../../apps/web/lib/apify.ts');
const { loadMetrics } = await import('../../apps/web/lib/metrics.ts');
const { countsByStatus } = await import('../../apps/web/lib/external.ts');
const { partitionEngineRows } = await import('../../apps/web/lib/sourceEngineView.ts');
const { jsonObject } = await import('../../apps/web/lib/jsonBody.ts');
const { POST: adminRecover } = await import('../../apps/web/app/api/admin/auth/recover/route.ts');

const results = [];
const step = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

await step('monthSpent: pagina todas las ejecuciones del mes y suma el gasto completo', async () => {
  mode = 'paged';
  assert.equal(await monthSpent(), 1205);
});

await step('monthSpent: si la lectura queda truncada devuelve «no se sabe» (null), no un gasto corto', async () => {
  mode = 'ignoreOffsetRuns';
  try { assert.equal(await monthSpent(), null); } finally { mode = 'paged'; }
});

await step('loadMetrics: pagina ofertas, ejecuciones y decisiones y marca truncated=false con lectura completa', async () => {
  mode = 'paged';
  const m = await loadMetrics(now);
  assert.ok(m);
  assert.equal(m.truncated, false);
  assert.equal(m.apify.runs, 1205);
  assert.equal(m.apify.cost_usd, 1205);
  assert.equal(m.perSource[0].total, 1005);
  assert.equal(m.review.human_decisions, 0);
  assert.equal(m.review.ai_decisions, 0);
});

await step('loadMetrics: una lectura truncada se declara y no presenta el gasto parcial como total', async () => {
  mode = 'ignoreOffsetRuns';
  try {
    const m = await loadMetrics(now);
    assert.ok(m);
    assert.equal(m.truncated, true);
    assert.equal(m.apify.runs, null);
    assert.equal(m.apify.cost_usd, null);
  } finally { mode = 'paged'; }
});

await step('countsByStatus: sin Content-Range o con total inválido devuelve null, no cero', async () => {
  mode = 'missingContentRange';
  assert.equal(await countsByStatus(), null);
  mode = 'invalidContentRange';
  assert.equal(await countsByStatus(), null);
  mode = 'paged';
  assert.deepEqual(await countsByStatus(), {});
});

await step('SourcesEngine: una fuente sin dato no es una fuente inactiva', async () => {
  const rows = [
    { source: 'sin-dato', seen: null, cost_usd: null },
    { source: 'cero', seen: 0, cost_usd: 0 },
    { source: 'activa', seen: 8, cost_usd: 0 },
    { source: 'gasto-sin-recogida', seen: null, cost_usd: 2 },
  ];
  const grouped = partitionEngineRows(rows);
  assert.deepEqual(grouped.active.map(r => r.source).sort(), ['activa', 'gasto-sin-recogida']);
  assert.deepEqual(grouped.unknown.map(r => r.source), ['sin-dato']);
  assert.deepEqual(grouped.idle.map(r => r.source), ['cero']);
});

await step('jsonObject: un cuerpo null/lista/primitivo o JSON roto se trata como objeto vacío, sin lanzar', async () => {
  const req = body => ({ json: async () => body });
  assert.deepEqual(await jsonObject(req({ email: 'a@b.c' })), { email: 'a@b.c' });
  for (const body of [null, [1, 2], 'texto', 42, true]) assert.deepEqual(await jsonObject(req(body)), {}, String(body));
  assert.deepEqual(await jsonObject({ json: async () => { throw new Error('JSON roto'); } }), {});
});

await step('rutas Next: ninguna lee request.json() como objeto sin normalizar; un null no produce 500', async () => {
  const root = path.resolve('apps/web/app/api');
  const found = [];
  const walk = dir => { for (const entry of readdirSync(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) walk(full); else if (entry.name === 'route.ts' && readFileSync(full, 'utf8').includes('request.json().catch(() => ({}))')) found.push(full); } };
  walk(root);
  assert.deepEqual(found, [], `rutas sin normalizar: ${found.join(', ')}`);
  const response = await adminRecover(new Request('http://app.test/api/admin/auth/recover', {
    method: 'POST', headers: { host: 'app.test', origin: 'http://app.test', 'content-type': 'application/json' }, body: 'null',
  }));
  assert.equal(response.status, 200, 'cuerpo null: respuesta genérica, no 500');
});

server.close();
for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? '\n      ' + message : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
process.exit(failed || !results.length ? 1 : 0);
