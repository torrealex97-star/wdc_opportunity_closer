// Campos deducidos del texto que se guardan en sus columnas: remote, language, pay_model. Uso:
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/derivedfields.mjs
import assert from 'node:assert/strict';
import { remoteOf, languageOf, payModelOf } from '../../apps/web/lib/derivedFields.ts';
import { enrich } from '../../apps/web/lib/offerScore.ts';

const results = [];
const step = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

step('remote: true si es remoto/online, false si es presencial o híbrido, null si no lo dice o dice las dos cosas', () => {
  assert.equal(remoteOf({ title: 'Closer de ventas 100% remoto', location: 'España' }), true);
  assert.equal(remoteOf({ title: 'Cerrador online', location: null }), true);
  assert.equal(remoteOf({ title: 'Closer', location: 'Madrid', description: 'Puesto presencial en nuestras oficinas.' }), false);
  assert.equal(remoteOf({ title: 'Closer', location: 'Madrid', description: 'Modelo híbrido, 3 días en la oficina.' }), false);
  assert.equal(remoteOf({ title: 'Closer', location: 'Madrid', description: 'Buscamos closer con experiencia.' }), null, 'no lo dice: no se inventa');
  assert.equal(remoteOf({ title: 'Closer', description: 'Remoto o presencial según el candidato.' }), null, 'dice las dos cosas');
  assert.equal(remoteOf({ title: 'Closer', raw: { is_remote: true } }), true, 'la bandera de la fuente cuenta');
});
step('language: es / en / null según señal suficiente', () => {
  assert.equal(languageOf('Buscamos closer para el equipo de ventas de la empresa con experiencia'), 'es');
  assert.equal(languageOf('We are hiring a remote sales closer for our team. You will work with clients and the company.'), 'en');
  assert.equal(languageOf('Closer'), null);
  assert.equal(languageOf(''), null);
});
step('pay_model: comisión, fijo, mixto y no_indicado (que es un dato, no un hueco)', () => {
  assert.equal(payModelOf({ salary: null, description: 'Solo comisiones por venta cerrada, sin tope.' }), 'comision');
  assert.equal(payModelOf({ salary: '1.800 €/mes', description: 'Contrato indefinido.' }), 'fijo');
  assert.equal(payModelOf({ salary: '1.200 € fijo', description: 'Más comisiones por objetivos.' }), 'mixto');
  assert.equal(payModelOf({ salary: null, description: 'Buscamos closer con ganas de crecer.' }), 'no_indicado');
});
step('enrich entrega los tres campos listos para guardar', () => {
  const e = enrich({ title: 'Closer de ventas remoto', company: 'Acme', location: 'Remoto', description: 'Buscamos closer para el equipo de ventas de la empresa. Salario fijo de 1.500 € más comisiones.', posted_at: new Date().toISOString() });
  assert.equal(e.remote, true); assert.equal(e.language, 'es'); assert.equal(e.pay_model, 'mixto');
  const none = enrich({ title: 'Closer', description: null }); assert.equal(none.remote, null); assert.equal(none.language, null); assert.equal(none.pay_model, 'no_indicado');
});

for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? '\n      ' + message : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
process.exit(failed ? 1 : 0);
