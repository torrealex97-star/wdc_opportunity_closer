// Automejora de la búsqueda (2026-12-26): qué decide con los datos, cuándo vuelve atrás y qué barre. Todo con datos inventados.
import assert from 'node:assert/strict';
import { buildPlan, usablePlan, wronglyRetired, isQuotaError, attribute } from '../../apps/web/lib/autotune.ts';
import { pickSweep, sweepLabel, SWEEP_COMBOS, SWEEP_DAILY_USD, sweptToday } from '../../apps/web/lib/sweep.ts';
import { mapItem } from '../../apps/web/lib/apify.ts';
import { preferActor, recipeState, retirementCandidates } from '../../apps/web/lib/apifyAuto.ts';
import { portalById } from '../../apps/web/lib/apifyCatalog.ts';
import { rapidApiQuota } from '../../apps/web/lib/rapidapiCollect.ts';

const results = []; const step = async (n, f) => { try { await f(); results.push(['PASS', n]); } catch (e) { results.push(['FAIL', n, e.message]); } };
const DAY = 86_400_000, NOW = Date.parse('2026-12-26T05:00:00Z');
const at = (days, h = 0) => new Date(NOW - days * DAY + h * 3_600_000).toISOString();
const run = (source, query, days, usd, extra = {}) => ({ source, actor: `a/${source}`, query, started_at: at(days), status: 'SUCCEEDED', cost_usd: usd, items_total: 50, error: null, ...extra });
const offers = (source, query, days, n) => Array.from({ length: n }, () => ({ source, query, first_seen_at: at(days, 0.1) }));
const portal = (source, terms, extra = {}) => ({ id: source, source, terms, actors: [`a/${source}`], daily: true, ...extra });
const QUOTA = "Apify rechazó la ejecución (HTTP 403: platform-feature-disabled · You've used the $5.00 of monthly usage)";

await step('cada oferta se apunta a la búsqueda que la trajo, no a la última del portal', () => {
  const a = run('x', 'closer', 5, 0.1), b = run('x', 'setter', 4, 0.1);
  const credit = attribute([a, b], [{ source: 'x', query: 'closer', first_seen_at: at(3.9) }]);
  assert.equal(credit.get(a), 1); assert.equal(credit.get(b), undefined);
});

const base = {
  runs: [1, 2, 3, 4, 5, 6].flatMap(d => [run('bueno', d % 2 ? 'closer' : 'ventas', d, 0.05), run('malo', 'closer', d, 0.15)]),
  offers: [1, 3, 5].flatMap(d => offers('bueno', 'closer', d, 8)).concat(offers('malo', 'closer', 2, 1)),
  portals: [portal('bueno', ['ventas', 'closer', 'nuevo']), portal('malo', ['closer', 'otro'])],
};
await step('más búsquedas a lo que rinde, una prueba cada 14 días a lo que no; nada queda a cero', () => {
  const plan = buildPlan({ ...base, previous: null, now: NOW });
  assert.equal(plan.portals.bueno.state, 'impulsar'); assert.equal(plan.portals.bueno.every_h, 10);
  assert.equal(plan.portals.malo.state, 'explorar'); assert.equal(plan.portals.malo.every_h, 14 * 24);
});
await step('el término que trae aprobadas manda y se guarda un hueco para probar uno nuevo', () => {
  const { terms, main } = buildPlan({ ...base, previous: null, now: NOW }).portals.bueno;
  assert.deepEqual(main, ['closer']); assert.equal(terms[0], 'closer'); assert.ok(terms.includes('nuevo'), 'explora lo nunca probado');
  assert.ok(!terms.includes('ventas'), 'lo que rindió mal hace poco descansa');
});
await step('sin datos no se inventa nada: rotación de siempre y una búsqueda al día', () => {
  const p = buildPlan({ runs: [], offers: [], portals: [portal('x', ['a', 'b'])], previous: null, now: NOW }).portals.x;
  assert.deepEqual(p.terms, ['a', 'b']); assert.equal(p.every_h, 20); assert.equal(p.per_usd, null);
});
const observed = change => ({ v: 1, at: at(1), weekly_at: at(1), mean: 40, portals: {}, pins: [], log: [], watching: [{ source: 'x', at: at(6), kind: 'terminos', from: { main: ['antes'], every_h: 20 }, to: { main: ['ahora'], every_h: 20 }, base: 40, text: '', ...change }] });
await step('un cambio que empeora se deshace y lo anterior queda fijado 14 días', () => {
  const runs = [1, 2, 3, 4, 5].map(d => run('x', 'ahora', d, 0.1)).concat([10, 11, 12].map(d => run('x', 'antes', d, 0.1)));
  const args = { runs, offers: [10, 11, 12].flatMap(d => offers('x', 'antes', d, 4)), portals: [portal('x', ['ahora', 'antes'])], now: NOW };
  const plan = buildPlan({ ...args, previous: observed({}) });
  assert.deepEqual(plan.portals.x.main, ['antes']); assert.equal(plan.pins.length, 1); assert.equal(plan.watching.length, 0);
  assert.match(plan.log[0], /peor resultado/);
  const next = buildPlan({ ...args, previous: plan, now: NOW + DAY });
  assert.deepEqual(next.portals.x.main, ['antes'], 'al día siguiente sigue fijado');
  assert.equal(buildPlan({ ...args, previous: plan, now: NOW + 15 * DAY }).pins.length, 0, 'y a los 14 días se libera');
});
await step('un cambio que va bien se queda; con pocas búsquedas aún no se juzga', () => {
  const good = buildPlan({ runs: [1, 2, 3, 4].map(d => run('x', 'ahora', d, 0.1)), offers: [1, 2, 3, 4].flatMap(d => offers('x', 'ahora', d, 5)), portals: [portal('x', ['ahora', 'antes'])], previous: observed({}), now: NOW });
  assert.equal(good.pins.length, 0); assert.match(good.log[0], /se queda/);
  const few = buildPlan({ runs: [run('x', 'ahora', 1, 0.1)], offers: [], portals: [portal('x', ['ahora', 'antes'])], previous: observed({}), now: NOW });
  assert.equal(few.pins.length, 0); assert.equal(few.watching.length, 1);
});
await step('cada semana se prueba un solo buscador nuevo, y no se cambia hasta que corre', () => {
  const portals = [portal('bueno', ['closer'], { actors: ['a/bueno', 'b/otro'] }), portal('malo', ['closer'], { actors: ['a/malo', 'b/dos'] })];
  const plan = buildPlan({ ...base, portals, previous: null, now: NOW });
  assert.equal(Object.values(plan.portals).filter(p => p.trial).length, 1);
  assert.equal(buildPlan({ ...base, portals, previous: plan, now: NOW + DAY }).portals.bueno.trial, 'b/otro');
});
await step('un plan viejo no manda', () => {
  const plan = buildPlan({ ...base, previous: null, now: NOW });
  assert.ok(usablePlan(plan, NOW + DAY)); assert.equal(usablePlan(plan, NOW + 5 * DAY), null); assert.equal(usablePlan(null, NOW), null);
});

await step('cuenta sin saldo: ni es fallo del buscador ni lo retira, y lo retirado por eso vuelve', () => {
  assert.ok(isQuotaError(QUOTA) && isQuotaError('Apify respondió HTTP 402.')); assert.ok(!isQuotaError('Apify respondió HTTP 400.'));
  const p = portalById('trabajos'), row = (id, actor) => ({ id, actor, source: p.source, label: actor, status: 'active', schedule_daily: true });
  const rows = p.recipes.slice(0, 2).map((r, i) => row(String(i), r.actor));
  const failed = error => [1, 2, 3].map(d => ({ actor_id: '0', run_id: `r${d}`, status: 'FAILED', started_at: at(d), finished_at: at(d), harvested: 0, error }));
  assert.equal(retirementCandidates(p, rows, failed(QUOTA), NOW).length, 0);
  assert.equal(retirementCandidates(p, rows, failed('Apify respondió HTTP 400.'), NOW).length, 1, 'los fallos propios sí retiran');
  assert.equal(recipeState('0', [{ ...failed(QUOTA)[0], started_at: at(0.1) }], NOW).state, 'unknown');
  const bad = error => [1, 2, 3].map(d => run('x', 'a', d, 0, { status: 'FAILED', error }));
  assert.ok(wronglyRetired(bad(QUOTA))); assert.ok(!wronglyRetired(bad('HTTP 400'))); assert.ok(!wronglyRetired([]), 'retirado a mano: no se toca');
});
await step('el buscador a prueba va primero, salvo si ha fallado hoy', () => {
  const list = ['a', 'b', 'c'].map(x => ({ actor: `z/${x}`, name: x }));
  assert.deepEqual(preferActor(list, { actor: 'z/b', trial: 'z/c' }, () => true).map(r => r.name), ['c', 'a', 'b']);
  assert.deepEqual(preferActor(list, { actor: 'z/b', trial: 'z/c' }, a => a !== 'z/c').map(r => r.name), ['b', 'a', 'c']);
  assert.deepEqual(preferActor(list, undefined, () => true), list);
});

const both = ['apify-indeed', 'apify-linkedin'];
await step('barrido: cubre países distintos, respeta el tope del día y no repite en 20 h', () => {
  const first = pickSweep([], [], { now: NOW, roomUsd: SWEEP_DAILY_USD, sources: both });
  assert.ok(first.length >= 15); assert.ok(first.reduce((t, c) => t + c.capUsd, 0) <= SWEEP_DAILY_USD + 1e-9);
  assert.ok(new Set(first.map(c => c.country)).size >= 2);
  const done = first.map(c => ({ ...run(c.source, c.label, 0.1, c.capUsd), sweep: true }));
  const second = pickSweep(done, [], { now: NOW, roomUsd: 1, sources: both });
  assert.ok(second.every(c => !first.some(f => f.source === c.source && f.label === c.label)));
  assert.equal(pickSweep([], [], { now: NOW, roomUsd: 0, sources: both }).length, 0);
  assert.ok(pickSweep([], [], { now: NOW, roomUsd: 1, sources: ['apify-indeed'] }).every(c => c.source === 'apify-indeed'), 'un portal apagado no se barre');
  assert.equal(new Set(SWEEP_COMBOS.map(c => c.source + c.label)).size, SWEEP_COMBOS.length);
});
await step('barrido: lo que ya trajo ofertas buenas se repite antes', () => {
  const label = sweepLabel('closer', 'CR'), runs = [{ ...run('apify-indeed', label, 2, 0.002), sweep: true }];
  assert.equal(pickSweep(runs, offers('apify-indeed', label, 2, 3), { now: NOW, roomUsd: 1, sources: both })[0].label, label);
});
await step('barrido: su gasto no cambia la medida del portal y cuenta para el tope del día', () => {
  const sweep = [{ ...run('bueno', 'closer · mx', 0.1, 0.004), sweep: true }];
  const a = buildPlan({ ...base, previous: null, now: NOW }), b = buildPlan({ ...base, runs: [...base.runs, ...sweep], offers: [...base.offers, ...offers('bueno', 'closer · mx', 0.1, 9)], previous: null, now: NOW });
  assert.equal(a.portals.bueno.per_usd, b.portals.bueno.per_usd); assert.equal(sweptToday(sweep, NOW), 0.004);
});
await step('las ofertas de Indeed con campos anidados entran enteras', () => {
  const c = mapItem({ key: 'k1', url: 'https://es.indeed.com/viewjob?jk=1', title: 'Closer de ventas', datePublished: '2026-12-21', employer: { name: 'Empresa Ficticia' }, location: { countryName: 'México', city: 'Puebla' }, description: { text: 'Cierre de ventas en remoto', html: '<p/>' }, baseSalary: { min: 1000, max: 2000, unitOfWork: 'MONTH', currencyCode: 'MXN' } });
  assert.equal(c.company, 'Empresa Ficticia'); assert.equal(c.location, 'Puebla, México'); assert.equal(c.description, 'Cierre de ventas en remoto');
  assert.equal(c.salary, '1000–2000 MXN / month'); assert.equal(c.posted_at, '2026-12-21');
});
await step('JSearch: reparte su cupo gratuito entre los días que quedan', () => {
  assert.deepEqual(rapidApiQuota(0, Date.parse('2027-01-01T04:00:00Z'), 0.005), { used: 0, today: 2 });
  assert.equal(rapidApiQuota(61 * 0.005, NOW, 0.005).today, 3); assert.equal(rapidApiQuota(180 * 0.005, NOW, 0.005).today, 0);
  assert.equal(rapidApiQuota(null, NOW, 0.005).today, 0, 'gasto desconocido: no se gasta');
});

for (const r of results) console.log(r.join(' · '));
if (results.some(r => r[0] === 'FAIL')) process.exit(1);
