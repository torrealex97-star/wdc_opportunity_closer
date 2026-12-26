// La vista de la automejora: lenguaje llano, sin nombres técnicos, y «aún no hay» distinto de «nada cambió».
import assert from 'node:assert/strict';
const { tuneView, plain } = await import('../../apps/web/lib/autotuneView.ts');
const now = Date.parse('2026-12-26T12:00:00Z'), at = '2026-12-26T04:13:00.000Z', portal = state => ({ terms: [], main: [], every_h: 20, state, per_usd: 1, why: 'x' });
const plan = (over = {}) => ({ v: 1, at, weekly_at: null, mean: 1, portals: { a: portal('normal'), b: portal('impulsar'), c: portal('explorar') }, watching: [], pins: [], log: [], ...over });
const active = [{ source: 'a', name: 'Uno' }, { source: 'b', name: 'Dos' }, { source: 'z', name: 'Sin plan' }];
const empty = tuneView([], active, now); assert.equal(empty.at, null); assert.equal(empty.stale, false); assert.deepEqual(empty.changes, []);
const v = tuneView([{ note: JSON.stringify(plan({ watching: [{}], pins: [{ until: '2026-12-30T00:00:00Z' }, { until: '2026-12-01T00:00:00Z' }], log: ['Uno: el cambio del 2026-12-20 dio peor resultado (1 buenas por dólar frente a 3). Se vuelve a lo anterior.', 'Dos: esta semana se prueba otro buscador (autor/buscador-x).'] })), created_at: at }, { note: 'roto', created_at: at }, { note: JSON.stringify(plan({ log: ['Tres: el cambio del 2026-12-10 se queda (4 buenas por dólar; antes 2).'] })), created_at: at }], active, now);
assert.deepEqual(v.portals.map(p => p.name), ['Dos', 'Uno'], 'primero donde busca más; los apagados y los que no tienen plan no salen');
assert.deepEqual(v.changes.map(c => c.good), [false, null, true]); assert.ok(v.changes.every(c => !/\w\/\w/.test(c.text))); assert.equal(v.watching, 1); assert.equal(v.pinned, 1);
assert.equal(tuneView([{ note: JSON.stringify(plan({ at: '2026-12-10T00:00:00Z' })), created_at: at }], active, now).stale, true);
assert.equal(plain('LinkedIn: vuelve a estar disponible autor/mi-buscador. Se había retirado porque la cuenta se quedó sin saldo, no por fallar.'), 'LinkedIn: vuelve a estar disponible uno de sus buscadores. Se había retirado porque la cuenta se quedó sin saldo, no por fallar.');
assert.equal(plain('X: el cambio del 2026-12-05 dio peor resultado (1 buenas por dólar frente a 3.5).'), 'X: el cambio del 5 dic dio peor resultado (1 buena por dólar frente a 3,5).');
console.log('PASS  vista de la automejora');
