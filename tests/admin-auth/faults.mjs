// Fuentes, averías primero: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/faults.mjs
import assert from 'node:assert/strict';
import { faultsOf, inFaultView, placeOf } from '../../apps/web/lib/faults';
import { BLOCKED } from '../../apps/web/lib/sourceControl';
let n = 0; const ok = name => { n += 1; console.log(`PASS  ${name}`); };
const item = (source, state, extra) => ({ source, name: source, kind: 'gratuitas', state, owner: state === 'cualificadas' ? null : 'claude', collected: 1, qualified: 0, cause: 'c', next: 'n', done: state === 'cualificadas', engine: false, ...extra });
const g = (s, a) => ({ s, a, n: 1 });
const items = [item('bien', 'cualificadas'), item('nada', 'sin_recoger'), item('rota', 'rota'), item('dato', 'necesita_dato', { owner: 'propietario' }), item('motor', 'cualificadas', { engine: true })];

const rows = faultsOf(items, [g('bien', 9), g('bien', 5), g('rota', 0), g('motor', 9)]);
assert.deepEqual(rows.map(r => r.source), ['rota', 'dato', 'nada', 'bien', 'motor'], 'primero lo roto y lo que toca al propietario');
const by = Object.fromEntries(rows.map(r => [r.source, r]));
assert.equal(by.bien.last, 5); assert.equal(by.bien.stopped, true, 'funciona pero lleva 5 días sin nada nuevo'); assert.equal(by.rota.stopped, false);
assert.deepEqual([by.motor.last, by.motor.lastKnown, by.motor.stopped], [null, false, false], 'el motor no trae fecha: no se inventa'); assert.deepEqual([by.nada.last, by.nada.lastKnown], [null, true]);
assert.equal(faultsOf(items, null)[0].lastKnown, false, 'sin lectura no se dice «ninguna»');
const count = view => rows.filter(r => inFaultView(r, view)).length;
assert.deepEqual(['arreglar', 'tuyas', 'paradas', 'bien', ''].map(count), [3, 1, 1, 2, 5]); ok('orden, paradas y vistas');

const at = (source, state, extra) => placeOf(item(source, state, extra))?.tab ?? null;
assert.equal(at('apify-x', 'rota'), 'apify'); assert.equal(at('apify-x', 'necesita_dato', { next: 'Guardarla en APIs → Apify.' }), 'apis'); assert.equal(at('ats-x', 'rota', { kind: 'empresas' }), 'companies');
assert.equal(at('web', 'recoge_sin_cualificar'), 'external'); assert.equal(at('web', 'rota'), null, 'sin sitio donde arreglarlo no hay botón muerto');
for (const [source, blocked] of Object.entries(BLOCKED)) if (blocked.needsTargets) { assert.match(blocked.next, /Búsqueda automática → «Direcciones a vigilar»/, 'las direcciones viven en Búsqueda automática'); assert.equal(at(source, blocked.state, { next: blocked.next }), 'apify'); }
ok('cada avería lleva a la pantalla donde se arregla');
console.log(`${n}/${n} averías de fuentes OK`);
