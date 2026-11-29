// Puntuación y huella de ofertas: node --experimental-strip-types tests/admin-auth/score.mjs
import assert from 'node:assert/strict';
import { enrich, fingerprintOf } from '../../apps/web/lib/offerScore.ts';

const now = Date.parse('2026-10-16T12:00:00Z');
const best = enrich({ title: 'Closer High Ticket', company: 'Acme', location: 'Madrid, España', salary: '30.000 € brutos/año', posted_at: '2026-10-15', raw: { is_remote: true },
  description: 'Buscamos una persona con experiencia en ventas para el equipo comercial de la empresa. Comisiones altas. '.repeat(5) }, now);
const meh = enrich({ title: 'Asesor comercial', company: 'Beta', location: 'Sevilla, España', posted_at: '2026-10-08', description: 'Trabajo en la empresa con ventas para el cliente' }, now);
const abroad = enrich({ title: 'Closer', company: 'Gamma', location: 'Austin, Texas', posted_at: '2026-10-15', description: 'Closer needed for our sales team' }, now);
const noRole = enrich({ title: 'Desarrollador Backend', company: 'Delta', location: 'Madrid, España' }, now);
assert.equal(best.role, 'closer'); assert.equal(best.spain, true); assert.ok(best.score >= 90, `best=${best.score}`);
assert.ok(best.score > meh.score && meh.score > abroad.score, `${best.score} > ${meh.score} > ${abroad.score}`);
assert.equal(abroad.spain, false); assert.ok(abroad.score <= 30, `abroad=${abroad.score}`);
assert.equal(noRole.role, null); assert.ok(noRole.score < meh.score);
assert.ok(enrich({ title: 'Closer', location: null }, now).spain === null);
// Huella: la misma oferta con otra grafía/fuente coincide; empresa distinta o ciudad distinta no.
const a = fingerprintOf({ title: 'Closer de ventas (H/M)', company: 'Acme S.L.', location: 'Madrid, España' });
assert.equal(a, fingerprintOf({ title: 'closer de ventas', company: 'ACME', location: 'Madrid' }));
assert.notEqual(a, fingerprintOf({ title: 'Closer de ventas', company: 'Otra', location: 'Madrid' }));
assert.notEqual(a, fingerprintOf({ title: 'Closer de ventas', company: 'Acme', location: 'Barcelona' }));
assert.equal(fingerprintOf({ title: 'Closer', company: null }), null);
// Una oferta de LatAm es mercado objetivo: no se castiga como «fuera de España» (sumaba 33-45 y nunca aprobaba sola).
const latamOffer = enrich({ title: 'Closer', company: 'Zeta', location: 'México', posted_at: '2026-10-15', raw: { is_remote: true },
  description: 'Buscamos closer con experiencia en ventas para el equipo comercial de la empresa. Comisiones. '.repeat(5) }, now);
assert.equal(latamOffer.market, 'LATAM'); assert.ok(latamOffer.score >= 55, `LATAM=${latamOffer.score}`);
console.log('PASS  puntuación y huella: ordena mejor→peor y deduplica variantes');
// EE. UU. (2026-11-29, orden del propietario): un closer en dólares ya no pierde 30 puntos si el anuncio está en español o es remoto;
// en inglés y presencial sigue castigado (es lo que `abroad` fija arriba).
const usSpanish = enrich({ title: 'Closer de ventas high ticket', company: 'Eta', location: 'Miami, FL', salary: '3.000 USD al mes', posted_at: '2026-10-15',
  description: 'Buscamos closer con experiencia en ventas para el equipo comercial de la empresa. Comisiones altas. '.repeat(5) }, now);
assert.equal(usSpanish.market, 'US_LATINO'); assert.ok(usSpanish.score >= 55, `US español=${usSpanish.score}`);
const usRemoteEn = enrich({ title: 'Remote Sales Closer', company: 'Theta', location: 'New York, NY', posted_at: '2026-10-15', raw: { is_remote: true },
  description: 'We are hiring a high ticket closer for our sales team. Inbound leads provided. '.repeat(10) }, now);
assert.equal(usRemoteEn.market, 'US_LATINO'); assert.ok(usRemoteEn.score > abroad.score + 25, `US remoto inglés=${usRemoteEn.score}`);
const usOnsiteEn = enrich({ title: 'Closer', company: 'Iota', location: 'Austin, Texas', posted_at: '2026-10-15', description: 'Closer needed for our sales team' }, now);
assert.ok(usOnsiteEn.score <= 30, `US presencial inglés sigue castigado=${usOnsiteEn.score}`);
console.log('PASS  EE. UU.: sin castigo si el anuncio está en español o es remoto');

