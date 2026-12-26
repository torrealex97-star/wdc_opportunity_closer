// Ruta de la automejora de principio a fin con Supabase y Apify simulados: quién puede llamarla, qué lanza, con qué tope y qué guarda.
import assert from 'node:assert/strict';
Object.assign(process.env, { SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', SUPABASE_PUBLISHABLE_KEY: 'k', CRON_SECRET: 'secreto-de-prueba-123', APIFY_API_BASE: 'http://apify.test', RAPIDAPI_MAX_REQUESTS: '0' });
const { PORTALS } = await import('../../apps/web/lib/apifyCatalog.ts');
const { encryptSecret } = await import('../../apps/web/lib/secrets.ts');
const { ORG } = await import('../../apps/web/lib/external.ts');
const { GET } = await import('../../apps/web/app/api/cron/tune/route.ts');

const QUOTA = 'HTTP 403: platform-feature-disabled · monthly usage'; let db, launched;
const reset = () => {
  launched = [];
  db = { apify_runs: [], external_offers: [], external_ingest_runs: [], source_settings: [], integration_connections: [{ secret_ciphertext: encryptSecret('tok') }], apify_accounts: [], apify_actors: ['indeed', 'linkedin', 'trabajos'].flatMap(id => { const p = PORTALS.find(x => x.id === id); return p.recipes.map((r, i) => ({ id: `${id}${i}`, org_id: ORG, source: p.source, actor: r.actor, label: r.name, status: 'active', input_template: r.inputTemplate ?? p.inputTemplate ?? null, max_items: 50, memory_mb: 1024, timeout_s: 900, schedule_daily: true })); }) };
};
let offersTotal = null, brokenRuns = false, monthSpent = 0;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(String(input)), body = init.body ? JSON.parse(init.body) : null, json = (x, status = 200) => new Response(JSON.stringify(x), { status });
  if (url.host === 'apify.test') { launched.push({ actor: url.pathname, cap: Number(url.searchParams.get('maxTotalChargeUsd')), input: body }); return json({ data: { id: `run${launched.length}`, defaultDatasetId: 'd' } }, 201); }
  const table = url.pathname.split('/').at(-1), q = url.searchParams, eq = k => q.get(k)?.startsWith('eq.') ? q.get(k).slice(3) : null;
  if (!(table in db)) return json([]);
  if (init.method === 'POST') { db[table].push({ created_at: new Date().toISOString(), started_at: new Date().toISOString(), ...body }); return new Response(null, { status: 201 }); }
  if (init.method === 'PATCH') { for (const row of db[table].filter(r => r.id === eq('id'))) Object.assign(row, body); return new Response(null, { status: 204 }); }
  if (table === 'external_offers' && String(new Headers(init.headers).get('prefer')).includes('count')) return offersTotal === null ? json([], 500) : new Response('[]', { status: 200, headers: { 'content-range': `0-0/${offersTotal}` } });
  if (table === 'apify_runs' && brokenRuns) return json({}, 500);
  let rows = db[table].filter(r => (!eq('source') || r.source === eq('source')));
  if (table === 'apify_runs' && q.get('select') === 'cost_usd,status' && monthSpent) rows = [{ cost_usd: monthSpent, status: 'SUCCEEDED' }];
  if (q.get('order')?.startsWith('created_at.desc')) rows = [...rows].reverse();
  const from = Number(q.get('offset') ?? 0); return json(rows.slice(from, from + Number(q.get('limit') ?? 1000)));
};
const call = async (secret = process.env.CRON_SECRET) => { const { NextRequest } = await import('../../apps/web/node_modules/next/server.js').catch(() => ({})); const R = NextRequest ?? Request; const r = await GET(new R('http://app.test/api/cron/tune', { headers: { authorization: `Bearer ${secret}` } })); return { status: r.status, body: await r.json() }; };

reset(); assert.equal((await call('otro')).status, 401); assert.equal(launched.length, 0); console.log('PASS  sin la clave no hace nada');

reset(); const retired = db.apify_actors.find(a => a.source === 'apify-trabajos'); retired.status = 'inactive';
for (const d of [1, 2, 3]) db.apify_runs.push({ actor_id: retired.id, status: 'FAILED', error: QUOTA, cost_usd: null, query: 'x', started_at: new Date(Date.now() - d * 86_400_000).toISOString(), started_by: 'cron' });
let r = await call();
assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(retired.status, 'pending_validation', 'vuelve lo retirado por falta de saldo');
assert.ok(r.body.barrido.lanzadas >= 15, JSON.stringify(r.body.barrido)); assert.equal(launched.length, r.body.barrido.lanzadas);
assert.ok(launched.reduce((t, x) => t + x.cap, 0) <= 0.15 + 1e-9 && launched.every(x => x.cap > 0 && x.cap <= 0.008), 'tope duro en cada búsqueda y en el día');
assert.ok(launched.some(x => x.input.datePosted === '7' && x.input.country === 'es') && launched.some(x => x.input.datePosted === 'r604800' && x.input.titleInclude?.includes('closer')), 'fecha, país y título se filtran en origen');
const plans = () => db.external_ingest_runs.filter(x => x.source === 'autotune');
assert.equal(plans().length, 1); assert.equal(JSON.parse(plans()[0].note).v, 1);
assert.ok(db.apify_runs.filter(x => x.started_by === 'barrido').every(x => x.cost_usd > 0 && / · [a-z]{2}$/.test(x.query)));
console.log('PASS  reactiva lo retirado por error, decide, guarda el plan y lanza el barrido con tope');

const before = launched.map(x => JSON.stringify(x.input)); launched = []; r = await call();
assert.equal(plans().length, 1, 'decide una vez al día'); assert.ok(launched.every(x => !before.includes(JSON.stringify(x.input))), 'no repite búsquedas');
assert.ok(db.apify_runs.filter(x => x.started_by === 'barrido').reduce((t, x) => t + x.cost_usd, 0) <= 0.15 + 1e-9, 'el tope del día vale para las dos pasadas');
console.log('PASS  repetirla el mismo día no vuelve a decidir, ni a buscar lo mismo, ni a pasar el tope');

reset(); monthSpent = 14.999; process.env.APIFY_MONTHLY_BUDGET_USD = '15'; r = await call();
assert.equal(launched.length, 0, 'mes agotado: ni un céntimo'); assert.equal(r.status, 200); monthSpent = 0; console.log('PASS  con el mes agotado no lanza nada y la decisión sí se guarda');

reset(); brokenRuns = true; r = await call();
assert.equal(r.status, 500); assert.equal(launched.length, 0); assert.equal(plans().length, 0); console.log('PASS  sin historial legible no cambia nada ni gasta');

// ---- Los portales con reloj propio ----
const apifyRoute = (await import('../../apps/web/app/api/cron/apify/route.ts')).GET;
const portals = async (secret = process.env.CRON_SECRET) => { const r = await apifyRoute(new Request('http://app.test/api/cron/apify', { headers: { authorization: `Bearer ${secret}` } })); return { status: r.status, body: await r.json() }; };
brokenRuns = false; reset(); assert.equal((await portals('otro')).status, 401); assert.equal(launched.length, 0);
r = await portals(); assert.equal(r.status, 200); assert.equal(r.body.lanza, false, 'sin saber cuánto falta para el objetivo no gasta'); assert.equal(launched.length, 0);
console.log('PASS  portales con reloj propio: sin clave o sin objetivo legible no lanza nada');
const searches = () => launched.filter(x => x.actor.endsWith('/runs')).length; // sin las consultas de estado ni de versión
offersTotal = 3; reset(); r = await portals();
assert.equal(r.body.lanza, true, JSON.stringify(r.body)); assert.equal(searches(), 3, 'una búsqueda por portal encendido');
assert.ok(launched.some(x => x.actor.includes('valig~indeed-jobs-scraper')));
for (const x of db.apify_runs) Object.assign(x, { status: 'SUCCEEDED', finished_at: x.started_at, harvested: 5, cost_usd: 0.01 });
r = await portals(); assert.equal(searches(), 3, 'el mismo portal no se repite antes de su plazo'); console.log('PASS  con objetivo pendiente lanza cada portal una vez y respeta su ritmo');
