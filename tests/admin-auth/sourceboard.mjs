// Panel de fuentes: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/sourceboard.mjs
import assert from 'node:assert/strict';
import { boardRows, decide, goodByDay, isQuotaError, monthSpend, reasonsOf } from '../../apps/web/lib/sourceBoard';
let n = 0; const ok = name => { n += 1; console.log(`PASS  ${name}`); };
const base = { kind: 'pago', snapshot: false, seen: 500, good: 40, lastGood: 0, runs: 10, failed: 0, quota: 0, usd: 1 };
const what = over => decide({ ...base, ...over }).decision;

assert.equal(what({}), 'mas'); assert.equal(what({ usd: 6 }), 'mantener');
assert.equal(what({ usd: 10 }), 'arreglar', 'cara, pero con menos de 1.000 recogidas no se propone parar');
assert.equal(what({ usd: 10, seen: 1200 }), 'parar'); assert.equal(what({ good: 0, lastGood: null }), 'arreglar'); assert.equal(what({ good: 0, lastGood: null, seen: 1000 }), 'parar');
assert.equal(what({ lastGood: 8 }), 'arreglar', 'dejó de dar buenas'); assert.equal(what({ seen: 12, good: 0, lastGood: null }), 'midiendo');
assert.equal(what({ usd: null }), 'mantener', 'de pago sin gasto legible no se llama barata'); assert.equal(what({ kind: 'gratuitas', usd: null }), 'mas');
assert.equal(what({ kind: 'gratuitas', usd: null, seen: 3000, good: 0, lastGood: null }), 'arreglar', 'una gratuita nunca se propone parar por coste');
assert.equal(what({ seen: null, good: null }), 'midiendo', 'sin lectura no es cero'); assert.equal(what({ seen: 0, good: 0, lastGood: null, runs: 0, usd: null }), 'nueva');
assert.match(decide({ ...base, seen: 0, good: 0, lastGood: null, failed: 3, quota: 3, runs: 3, usd: null }).because, /falta de saldo/);
ok('decisión: invertir, mantener, arreglar, parar, midiendo y sin estrenar, con su frase');

assert.equal(isQuotaError("HTTP 403: platform-feature-disabled · You've used the $5.00 of monthly usage"), true); assert.equal(isQuotaError('Apify respondió HTTP 402.'), true);
assert.equal(isQuotaError('No source returned any posting.'), false); assert.equal(isQuotaError(null), false);
ok('falta de saldo se distingue de un buscador roto');

const g = (s, a, good, k, extra = {}) => ({ s, a, m: 'ES', r: 'closer', w: good ? null : 'sin_perfil', good, live: good ? k : 0, n: k, ...extra });
const board = { generated_at: '', cap_usd: 30, truncated: false,
  groups: [g('p', 0, true, 5), g('p', 10, true, 20, { m: 'LATAM' }), g('p', 3, false, 75), g('p', 90, true, 2)],
  runs: [{ s: 'p', a: 1, ok: 3, fail: 0, quota: 0 }, { s: 'p', a: 20, ok: 0, fail: 2, quota: 2 }], queries: [], spend: [{ s: 'p', a: 1, usd: 0.25 }, { s: 'p', a: 20, usd: 0.5 }] };
const item = (source, extra) => ({ source, name: source.toUpperCase(), kind: 'gratuitas', state: 'cualificadas', collected: null, qualified: null, cause: 'causa', next: 'paso', done: true, engine: false, ...extra });
const items = [item('motor', { engine: true, collected: 10, qualified: 4 }), item('caida', { engine: false }), item('vacia', { collected: 0, qualified: 0 })];
const get = (days, filters = { m: '', r: '' }, b = board) => Object.fromEntries(boardRows(b, items, days, filters, s => s, () => true).map(row => [row.source, row]));
let rows = get(30); let p = rows.p;
assert.deepEqual([p.seen, p.good, p.live, p.lastGood, p.spend, p.runs, p.failed, p.quota], [100, 25, 27, 0, 0.75, 5, 2, 2], 'las vivas incluyen las de antes del periodo; las recogidas no'); assert.equal(p.perGood, 0.03); assert.equal(p.decision, 'mas');
p = get(7).p; assert.deepEqual([p.seen, p.good, p.spend, p.runs, p.failed], [80, 5, 0.25, 3, 0]); assert.equal(p.decision, 'mas', 'la decisión no cambia con el periodo');
p = get(30, { m: 'LATAM', r: '' }).p; assert.deepEqual([p.seen, p.good, p.spend, p.perGood], [20, 20, null, null], 'con filtro el gasto no se reparte a ojo'); assert.equal(p.decision, 'mas');
assert.deepEqual([rows.motor.snapshot, rows.motor.seen, rows.motor.good, rows.motor.live, rows.motor.decision], [true, 10, 4, null, 'mantener']);
assert.equal(rows.caida.seen, null); assert.equal(rows.caida.decision, 'midiendo'); assert.equal(rows.vacia.decision, 'nueva');
const down = get(30, undefined, { ...board, groups: null, spend: null }); assert.equal(down.p.good, null); assert.equal(down.p.spend, null); assert.equal(down.p.decision, 'midiendo');
ok('filas: periodo, filtros, catálogo del motor y huecos que no son cero');

assert.deepEqual(goodByDay(board.groups, 3), [0, 0, 5]); assert.deepEqual(reasonsOf(board.groups), [{ why: 'sin_perfil', n: 75 }]);
const m = monthSpend([{ s: 'p', a: 0, usd: 1 }, { s: null, a: 9, usd: 4 }, { s: 'p', a: 10, usd: 50 }], '2026-12-10');
assert.equal(m.points.length, 10); assert.equal(m.total, 5, 'lo del mes pasado no cuenta'); assert.equal(m.days, 31); assert.equal(m.forecast, 15.5); assert.equal(monthSpend(null, '2026-12-10'), null);
ok('serie diaria, motivos y gasto del mes con su previsión');
console.log(`${n}/${n} panel de fuentes OK`);
