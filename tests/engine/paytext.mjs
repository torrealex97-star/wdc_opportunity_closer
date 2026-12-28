// Compensación extraída de la descripción: empieza en la pista de pago, no en el inicio de una
// línea que mezcla ubicación, idiomas y pago. Sin red.
// Uso: node --experimental-strip-types tests/engine/paytext.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-engine-pay-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const workerModule = await import(pathToFileURL(stage).href);
const { payEvidence, payFromDescription } = workerModule.__test;

// El caso de la captura: una línea que empieza por ubicación e idiomas y acaba en el pago.
const dump = 'Location & Workplace: Barcelona, Spain — 22@ Tech Hub / 22@ Technology District (100% On-site, full-time)Languages: Fluent German (C1) and business English (B2)Pay & Bonus:…';
assert.equal(payFromDescription(dump), null, 'sin importe tras la pista de pago no hay compensación, y menos el volcado entero');
assert.equal(payEvidence(dump), null);

const withPay = `${dump.replace('Pay & Bonus:…', 'Pay & Bonus: Base salary: 1,800 USD/month.')}`;
const evidence = payFromDescription(withPay);
assert.ok(evidence, 'con una cláusula de pago válida sí hay compensación');
assert.ok(!/Location|Languages|Workplace/i.test(evidence), `no arrastra secciones que no son el pago: ${evidence}`);
assert.ok(/^Base salary: 1,800 USD\/month\.?$/.test(evidence), `empieza en la cláusula de pago: ${evidence}`);

// Las frases españolas de siempre siguen saliendo enteras.
assert.equal(payEvidence('Salario base de 600 USD + comisiones.'), 'Salario base de 600 USD + comisiones.');
assert.equal(payFromDescription('Buscamos una closer para nuestro equipo. Salario: 1.200 € al mes + comisiones.'), 'Salario: 1.200 € al mes + comisiones.');
assert.equal(payEvidence('Ofrecemos 1.200 € al mes + comisiones'), 'Ofrecemos 1.200 € al mes + comisiones', 'una línea corta con importe no necesita etiqueta');

// Una línea larga sin pista de pago cerca del importe no se publica como salario.
assert.equal(payEvidence('Buscamos una persona para nuestro equipo comercial y atención de clientes con experiencia previa en ventas y muchas ganas; el puesto incluye 40 horas semanales.'), null);

console.log('PASS  pago extraído desde la cláusula correcta, sin volcar la descripción');
