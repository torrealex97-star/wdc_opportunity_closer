// Recogida y reglas: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/rules.mjs
import assert from 'node:assert/strict';
import { judgeOffer } from '../../apps/web/lib/autoReview';
import { computeRules, passesWithout, RULE_ORDER, withSample } from '../../apps/web/lib/ruleBoard';
let n = 0; const ok = name => { n += 1; console.log(`PASS  ${name}`); };
const day = d => new Date(Date.now() - d * 864e5).toISOString();
const row = (editorial_status, why, extra = {}) => ({ source: 'jooble', editorial_status, reviewed_by: editorial_status === 'withdrawn' ? 'auto-retira' : null, auto_review: why ? { why } : null, first_seen_at: day(1), posted_at: day(2), ...extra });

const board = computeRules([
  row('approved', 'cumple_reglas'), row('published', 'cumple_reglas'), row('needs_review', 'mercado_dudoso'), row('draft', null),
  row('withdrawn', 'score_bajo'), row('withdrawn', 'score_bajo', { source: 'indeed' }), row('withdrawn', 'sin_perfil'),
  row('withdrawn', 'caducada', { posted_at: day(20) }), row('withdrawn', 'caducada', { first_seen_at: day(9), posted_at: day(12) }), row('withdrawn', 'caducada', { posted_at: null }),
  row('withdrawn', 'score_bajo', { reviewed_by: 'persona@ejemplo.test' }), row('withdrawn', 'cumple_reglas', { reviewed_by: 'auto-vigencia' }), row('withdrawn', null),
], 30);
assert.deepEqual([board.collected, board.approved, board.human, board.pending, board.other], [13, 2, 1, 1, 3], 'lo retirado a mano o al cerrarse no se culpa a una regla');
assert.equal(board.approved + board.human + board.pending + board.other + board.rules.reduce((a, r) => a + r.lost, 0), board.collected, 'el recorrido cuadra: nada se pierde ni se cuenta dos veces');
assert.deepEqual(board.rules.map(r => [r.why, r.lost]), [['caducada', 3], ['sin_perfil', 1], ['score_bajo', 2]], 'en el orden en que juzga la regla, no por tamaño');
assert.equal(board.rules[0].late, 1, 'solo la que ya tenía 10 días al llegar; sin fecha no se inventa');
assert.deepEqual(board.rules[2].sources, [{ source: 'indeed', n: 1 }, { source: 'jooble', n: 1 }]); ok('recorrido y recuentos');

const offer = { id: '1', source: 'jooble', title: 'Closer de ventas', company: 'Acme', description: 'Buscamos una persona con experiencia en ventas para el equipo comercial de la empresa en Madrid', location: 'Madrid, España', salary: null, role: 'closer', score: 80, spain: true, verified_result: 'open', market: 'ES', market_basis: 'ubicacion_espana', url: 'https://ejemplo.test/oferta/1', posted_at: day(1) };
assert.equal(judgeOffer(offer).decision, 'approve', 'la oferta de partida cumple todo');
// Cada caso lo descarta esa regla de verdad, y sin ella entraría.
for (const [why, change] of [['caducada', { posted_at: day(15) }], ['sin_mercado', { market: null, location: null, title: 'Closer', description: 'Buscamos una persona con experiencia en ventas para el equipo comercial de la empresa' }], ['score_bajo', { score: 50 }], ['comercial_sin_claridad', { role: 'account_executive', title: 'Comercial' }]]) {
  if (why !== 'sin_mercado') assert.equal(judgeOffer({ ...offer, ...change }).why, why);
  assert.equal(passesWithout(why, { ...offer, ...change }), true, why);
}
assert.equal(passesWithout('score_bajo', { ...offer, score: 20 }), false, 'lejos del mínimo no es una buena perdida');
assert.equal(passesWithout('caducada', { ...offer, posted_at: day(15), score: 20 }), false, 'si también falla otra regla, no la frena solo esta');
assert.equal(passesWithout('caducada', { ...offer, posted_at: day(15), red_flags: ['x'] }), false, 'con señales de riesgo no se cuenta como buena');
assert.equal(passesWithout('sin_perfil', { ...offer, role: null, title: 'High ticket salesperson' }), true); assert.equal(passesWithout('sin_perfil', { ...offer, role: null, title: 'Enfermera de noche' }), false);
assert.equal(passesWithout('no_es_oferta', offer), null); ok('buenas que solo frena una regla');

const rule = board.rules[2];
const read = withSample(rule, [{ ...offer, id: 'a', score: 20 }, { ...offer, id: 'b', score: 50 }]);
assert.deepEqual([read.looked, read.good, read.examples.map(e => e.id)], [2, 1, ['b', 'a']], 'primero las que valdrían');
assert.deepEqual([withSample(rule, null).good, withSample(rule, null).examples], [null, null], 'lectura caída no es cero');
assert.deepEqual([withSample(rule, []).good, withSample(rule, []).examples], [0, []]);
assert.equal(withSample({ ...rule, why: 'no_es_oferta' }, [offer]).good, null, 'lo que no se puede poner a prueba no dice «0 buenas»');
assert.equal(new Set(RULE_ORDER).size, RULE_ORDER.length); ok('ejemplos y lectura caída');
console.log(`${n}/${n} recogida y reglas OK`);
