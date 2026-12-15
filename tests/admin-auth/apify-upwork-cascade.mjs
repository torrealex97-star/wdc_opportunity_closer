// Cascada de Upwork: la receta que arranca de verdad y su repuesto deben llevar el filtro de España + LatAm.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apify-upwork-cascade.mjs
// Sin red: la cascada se prueba con filas y ejecuciones sintéticas y la entrada con `fillTemplate`.
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.SUPABASE_PUBLISHABLE_KEY = 'anon';
process.env.ADMIN_SECRETS_KEY = 'test-root';
process.env.APIFY_API_BASE = 'https://apify.test';

const { portalById } = await import('../../apps/web/lib/apifyCatalog.ts');
const { fillTemplate, varsFor } = await import('../../apps/web/lib/apify.ts');
const { orderRecipes } = await import('../../apps/web/lib/apifyAuto.ts');

const results = [];
const step = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

const up = portalById('upwork');
const now = Date.parse('2026-12-15T12:00:00Z');
const inputFor = recipe => fillTemplate(recipe.inputTemplate, varsFor({ max_items: 10 }, { query: 'closer de ventas' }));
const target = ['Spain', 'Mexico', 'Colombia', 'Argentina', 'Chile', 'Peru', 'Ecuador', 'Venezuela', 'Uruguay', 'Paraguay',
  'Bolivia', 'Guatemala', 'Costa Rica', 'Panama', 'Dominican Republic', 'Puerto Rico', 'Honduras', 'El Salvador', 'Nicaragua', 'Cuba'];
const assertLocations = input => {
  assert.ok(Array.isArray(input.location), 'la entrada lleva location como lista');
  for (const country of target) assert.ok(input.location.includes(country), country);
  for (const fuera of ['United States', 'Canada', 'India', 'United Kingdom']) assert.ok(!input.location.includes(fuera), fuera);
};
const rows = up.recipes.map((recipe, i) => ({ id: `upwork-actor-${i + 1}`, actor: recipe.actor, source: up.source, status: 'active', input_template: recipe.inputTemplate ?? null }));

step('la cascada arranca por la receta que se lanza y su entrada incluye España + LatAm', () => {
  const cascade = orderRecipes(up, rows, [], now);
  assert.equal(cascade[0].actor, 'neatrat/upwork-job-scraper', 'la primera receta de Upwork es la que arranca');
  const input = inputFor(cascade[0]);
  assertLocations(input);
  assert.equal(input.query, 'closer de ventas');
  assert.equal(input.pagesToScrape, 1);
});

step('si la primera receta falla, el repuesto de la cascada también lleva el filtro', () => {
  const first = rows[0];
  const failedRun = { actor_id: first.id, status: 'FAILED', started_at: new Date(now - 3600_000).toISOString(), finished_at: new Date(now - 3500_000).toISOString(), harvested: 0 };
  const cascade = orderRecipes(up, rows, [failedRun], now);
  assert.equal(cascade[0].actor, 'blackfalcondata/upwork-scraper', 'la receta que falló pasa al final');
  assert.equal(cascade.at(-1).actor, first.actor);
  for (const recipe of cascade) assertLocations(inputFor(recipe));
});

for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? '\n      ' + message : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
process.exit(failed ? 1 : 0);
