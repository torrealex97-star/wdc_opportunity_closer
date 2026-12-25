// Estrellas por personaje y paso siguiente tras practicar.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/practicestars.mjs
import assert from 'node:assert/strict';
const { stars, toNextStar, nextMove } = await import('../../apps/web/lib/practiceStars.ts');
let n = 0; const ok = name => { n += 1; console.log(`PASS  ${name}`); };
assert.deepEqual([undefined, null, 0, 59, 60, 79, 80, 100].map(stars), [0, 0, 1, 1, 2, 2, 3, 3]); assert.deepEqual([0, 60, 80].map(toNextStar), [60, 80, null]);
ok('hablar ya da una estrella; sin práctica no hay ninguna');
const app = (id, status) => ({ id, status, offer_title: id });
assert.deepEqual(nextMove(72, []), { first: 'apply', label: 'Buscar una oferta', href: '/' });
assert.equal(nextMove(72, [app('a', 'applied')]).href, '/', 'una ya enviada no se vuelve a proponer');
assert.deepEqual(nextMove(72, [app('a', 'draft')]), { first: 'apply', label: 'Enviar mi candidatura', href: '/alumna' });
assert.deepEqual(nextMove(41, [app('a', 'opened')]), { first: 'repeat', label: 'Enviar mi candidatura', href: '/alumna' }, 'con nota baja se propone repetir, sin quitarle aplicar');
assert.equal(nextMove(null, []).first, 'apply');
ok('tras practicar siempre puede aplicar');
console.log(`\n${n}/${n} pasos OK`);
