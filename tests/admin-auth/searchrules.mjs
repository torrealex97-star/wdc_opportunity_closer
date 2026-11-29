// Reglas de búsqueda con memoria. Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/searchrules.mjs
import assert from 'node:assert/strict';
import { pickSearch } from '../../apps/web/lib/searchRules.ts';

const results = [];
const step = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };
const now = Date.parse('2026-11-29T12:00:00Z');
const ago = h => new Date(now - h * 3_600_000).toISOString();
const run = (query, window_hours, hoursAgo, items_new, status = 'SUCCEEDED') => ({ query, window_hours, started_at: ago(hoursAgo), status, items_new });
const terms = ['closer', 'closer online', 'cerrador online'];
const W = [168, 72, 24]; // el orden que da windowsFor: la primera es la de hoy

step('sin historial: empieza por el término del día y su primera ventana', () => {
  const p = pickSearch(terms, [], { now, windows: W, startIndex: 1 });
  assert.deepEqual([p.query, p.window_hours, p.rule], ['closer online', 168, 'rotacion']);
});
step('R1 no repite la misma combinación en el día: pasa a otra fecha del mismo término si está en espera por vacía, o al siguiente', () => {
  const p = pickSearch(terms, [run('closer', 168, 5, 12)], { now, windows: W });
  assert.deepEqual([p.query, p.window_hours], ['closer', 72], 'con resultados hoy, la misma fecha no se repite: otra ventana');
});
step('R2 un término sin ofertas nuevas en una fecha se prueba en OTRA fecha, no se abandona', () => {
  const p = pickSearch(terms, [run('closer', 168, 30, 0)], { now, windows: W });
  assert.deepEqual([p.query, p.window_hours, p.rule], ['closer', 72, 'otra_fecha']);
});
step('R2 si todas las fechas del término están vacías pasa al siguiente término', () => {
  const hist = W.map(w => run('closer', w, 30, 0));
  const p = pickSearch(terms, hist, { now, windows: W });
  assert.deepEqual([p.query, p.window_hours, p.rule], ['closer online', 168, 'otro_termino']);
});
step('R2 el término NO se retira: pasados 3 días vuelve a probarse', () => {
  const hist = W.map(w => run('closer', w, 24 * 4, 0));
  const p = pickSearch(terms, hist, { now, windows: W });
  assert.deepEqual([p.query, p.window_hours, p.rule], ['closer', 168, 'rotacion']);
});
step('R3 una ejecución fallida no cuenta como «sin novedad»', () => {
  const p = pickSearch(terms, [run('closer', 168, 30, 0, 'FAILED')], { now, windows: W });
  assert.deepEqual([p.query, p.window_hours], ['closer', 168]);
});
step('R4 ejecuciones sin término (anteriores a la migración) no bloquean nada', () => {
  const p = pickSearch(terms, [{ query: null, window_hours: null, started_at: ago(1), status: 'SUCCEEDED', items_new: 0 }], { now, windows: W });
  assert.equal(p.query, 'closer');
});
step('sin ventanas verificadas (actor sin campo de fechas) rota solo por término y no inventa ventana', () => {
  const p = pickSearch(terms, [run('closer', null, 30, 0)], { now });
  assert.deepEqual([p.query, p.window_hours, p.rule], ['closer online', null, 'otro_termino']);
});
step('todo en espera → null: no se gasta en repetir lo mismo', () => {
  const hist = terms.flatMap(t => W.map(w => run(t, w, 3, 5)));
  assert.equal(pickSearch(terms, hist, { now, windows: W }), null);
});
step('R5 un recuento de nuevas desconocido (null) no es «sin novedad»: el término no se aparta', () => {
  const p = pickSearch(terms, [run('closer', 168, 30, null)], { now, windows: W });
  assert.deepEqual([p.query, p.window_hours], ['closer', 168]);
});
step('sin términos devuelve null', () => { assert.equal(pickSearch([], [], { now }), null); });

for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? '\n      ' + message : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
process.exit(failed ? 1 : 0);
