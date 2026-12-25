// Búsqueda automática: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/searchboard.mjs
import assert from 'node:assert/strict';
import { inView, perGood, portalStats, sortPortals } from '../../apps/web/lib/searchBoard';
let n = 0; const ok = name => { n += 1; console.log(`PASS  ${name}`); };
const now = Date.parse('2026-12-25T12:00:00Z'), at = h => new Date(now - h * 3_600_000).toISOString();
const run = (hours, extra) => ({ actor_id: 'a', status: 'SUCCEEDED', started_at: at(hours), finished_at: at(hours - 0.1), harvested: 10, cost_usd: 0.05, error: null, ...extra });

const s = portalStats([run(30, { items_new: 4 }), run(5, { harvested: 0 }), run(50, { status: 'FAILED', harvested: 0, error: 'Monthly usage hard limit exceeded' }), run(60, { status: 'ABORTED', harvested: 0, cost_usd: null })], true, now);
assert.deepEqual([s.runs, s.failed, s.quota, s.empty, s.found, s.fresh], [4, 2, 1, 1, 10, 4]); assert.deepEqual(s.recent.map(r => r.result), ['empty', 'ok', 'failed', 'failed']); assert.equal(s.recent[3].usd, null, 'coste desconocido, no cero');
assert.equal(s.trend.length, 14); assert.equal(s.trend[12], 10); assert.equal(portalStats([run(2)], true, now).fresh, null, 'sin medir las nuevas no son 0');
ok('cuenta búsquedas, fallos, vacías y encontradas');
const next = (runs, daily = true) => portalStats(runs, daily, now).next;
assert.equal(next([run(30)], false).kind, 'off'); assert.equal(next([]).kind, 'soon'); assert.equal(next([run(1, { status: 'RUNNING', finished_at: null })]).kind, 'running');
assert.deepEqual(next([run(5)]), { kind: 'from', at: at(-15) }); assert.equal(next([run(21)]).kind, 'soon'); assert.equal(next([run(1, { harvested: 0 })]).kind, 'soon', 'una fallida no frena la siguiente');
ok('próxima búsqueda con la misma regla que el proceso diario');
const row = (name, approved, usd, extra = {}) => ({ name, daily: true, priority: { approved, usd }, stats: portalStats([], true, now), ...extra });
const rows = [row('A', 5, 1), row('B', 20, 1), row('C', null, 0), row('D', 0, 2)];
assert.deepEqual(sortPortals(rows, 'buenas').map(r => r.name), ['B', 'A', 'D', 'C']); assert.deepEqual(sortPortals(rows, 'coste').map(r => r.name), ['B', 'A', 'C', 'D']);
assert.equal(perGood(rows[0]), 0.2); assert.equal(perGood(rows[3]), null); assert.equal(inView(row('E', 1, 1, { daily: false }), 'apagada'), true); assert.equal(inView(rows[0], 'fallos'), false); assert.equal(inView({ ...rows[0], stats: s }, 'fallos'), true);
ok('orden y vistas; sin dato, al final');
console.log(`${n}/${n} búsqueda automática OK`);
