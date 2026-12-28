// Texto de presentación de las ofertas: títulos en español legible (sin mayúsculas gritadas ni
// inglés que sepamos traducir) y compensaciones que no sean volcados de la descripción.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/offertext.mjs
import assert from 'node:assert/strict';
import { displayTitle, payText } from '../../apps/web/lib/offerText.ts';

let n = 0;
const ok = name => { n += 1; console.log(`PASS  ${name}`); };

// Los cuatro títulos de la captura del propietario (2026-12-28).
assert.equal(displayTitle('German Speaking Business Developer (on-site)'), 'Closer comercial B2B con alemán (presencial)');
assert.equal(displayTitle('Sales Closer'), 'Closer de ventas');
assert.equal(displayTitle('BUSCAMOS CLOSERS COMERCIALES – SECTOR FORMACIÓN'), 'Closers comerciales – sector formación');
assert.equal(displayTitle('CLOSER - EXECUTIVO(A) DE VENTAS Remote'), 'Closer – ejecutivo(a) de ventas (remoto)');
ok('los títulos problemáticos de la captura quedan escritos en español');

// Siglas, cifras y títulos que ya estaban bien no se estropean.
assert.equal(displayTitle('SDR B2B - CLOSER HIGH TICKET'), 'SDR B2B – closer de high ticket');
assert.equal(displayTitle('Closer High Ticket'), 'Closer de high ticket');
assert.equal(displayTitle('High Ticket Closer'), 'Closer de high ticket');
assert.equal(displayTitle('Closer de ventas'), 'Closer de ventas');
assert.equal(displayTitle('Setter comercial'), 'Setter comercial');
assert.equal(displayTitle('H/M/X - ASESOR COMERCIAL'), 'H/M/X – asesor comercial');
assert.equal(displayTitle('Closer de ventas | InfoJobs'), 'Closer de ventas');
assert.equal(displayTitle('Remote Sales Closer'), 'Closer de ventas (remoto)');
assert.equal(displayTitle('High-Ticket Sales Closer'), 'Closer de high ticket');
assert.equal(displayTitle('Account Executive SaaS'), 'Ejecutivo comercial SaaS');
assert.equal(displayTitle('Sales development representative'), 'SDR comercial');
assert.equal(displayTitle('Community Manager'), 'Community Manager');
assert.equal(displayTitle('Responsable de marketing'), 'Responsable de marketing');
assert.equal(displayTitle('Closer comercial B2B'), 'Closer comercial B2B');
ok('siglas, cifras, portal y títulos ya correctos se conservan');

// «Desarrollador de negocio» no se enseña: casi todos esos anuncios buscan un closer comercial B2B.
assert.equal(displayTitle('Business Developer'), 'Closer comercial B2B');
assert.equal(displayTitle('BUSCAMOS BUSINESS DEVELOPMENT REPRESENTATIVE'), 'Closer comercial B2B');
assert.equal(displayTitle('Business Development Representative - Remote'), 'Closer comercial B2B (remoto)');
assert.equal(displayTitle('Business Development - German Speaking'), 'Closer comercial B2B con alemán');
assert.equal(displayTitle('Business Development Manager'), 'Responsable comercial B2B');
assert.equal(displayTitle('Head of Business Development'), 'Responsable comercial B2B');
assert.equal(displayTitle('Business Development Director'), 'Director comercial B2B');
assert.equal(displayTitle('Business Development Specialist'), 'Especialista comercial B2B');
assert.equal(displayTitle('Inside Sales Representative'), 'Representante de ventas telefónicas');
assert.equal(displayTitle('Customer Success Specialist'), 'Especialista en éxito del cliente');
assert.equal(displayTitle('Head of Marketing'), 'Responsable de marketing');
ok('business development se presenta como closer comercial B2B y los puestos derivados se entienden');

// Sin título o con ruido que no es un puesto: se usa el texto de respaldo, no se enseña basura.
const fallback = 'Puesto no especificado en el anuncio';
assert.equal(displayTitle('', fallback), fallback);
assert.equal(displayTitle('   ', fallback), fallback);
assert.equal(displayTitle('🚀🚀', fallback), fallback);
assert.equal(displayTitle('https://ejemplo.test/oferta', fallback), fallback);
assert.equal(displayTitle('palabra '.repeat(40), fallback), fallback);
assert.equal(displayTitle(null, fallback), fallback);
ok('título vacío, símbolos, enlace o volcado larguísimo caen al respaldo honesto');

// Compensación: la frase inglesa se traduce y se formatea a español, sin inventar cifras.
assert.equal(payText('Base Salary: Starting around $1,000 USD/month.'), 'Salario base: desde unos 1.000 USD/mes.');
assert.equal(payText('SALARY + COMMISSION'), 'Salario + comisiones');
assert.equal(payText('SALARIO BASE 1.200 €'), 'Salario base 1.200 €');
assert.equal(payText('1,500 - 2,000 USD per month + uncapped commissions'), '1.500 – 2.000 USD/mes + comisiones sin límite');
assert.equal(payText('Pay: 2.000 € gross/month'), 'Pago: 2.000 € bruto/mes');
assert.equal(payText('Salary: 1.200 € + health insurance'), 'Salario: 1.200 € + seguro médico');
assert.equal(payText('Competitive salary'), 'Salario competitivo');
const longPay = 'Salario base de 1.800 € brutos mensuales, más comisiones por venta sin límite y seguro médico privado, con revisión salarial anual según desempeño y objetivos del equipo comercial.';
assert.equal(payText(longPay), longPay, 'una cláusula de pago española larga no se confunde con un volcado');
ok('compensación inglesa común traducida y con formato español');

// Lo que ya estaba bien se queda tal cual (pruebas actuales de la app).
assert.equal(payText('Salario base de 600 USD + comisiones.'), 'Salario base de 600 USD + comisiones.');
assert.equal(payText('24.000 €'), '24.000 €');
assert.equal(payText('1.800 € + comisión'), '1.800 € + comisión');
assert.equal(payText('1.200 € + variable'), '1.200 € + variable');
ok('compensaciones españolas existentes sin cambios');

// No es un importe: plantillas vacías y el volcado de descripción de la captura.
for (const raw of [null, '', '   ', 'Importe no publicado', 'No publicado', 'No publicada', 'No especificado', 'Importe no publicado en campos estructurados', 'No indicado']) {
  assert.equal(payText(raw), null, `no es importe: ${raw}`);
}
const dump = 'Location & Workplace: Barcelona, Spain — 22@ Tech Hub / 22@ Technology District (100% On-site, full-time)Languages: Fluent German (C1) and business English (B2)Pay & Bonus:…';
assert.equal(payText(dump), null, 'un volcado de ubicación e idiomas no es un salario');
assert.equal(payText(dump.replace('Pay & Bonus:…', 'Pay & Bonus: Base salary: Starting around $1,500 USD/month.')), 'Salario base: desde unos 1.500 USD/mes.', 'si el volcado trae una cláusula de pago corta, se rescata solo esa');
assert.equal(payText('We offer a competitive salary and benefits'), null, 'si queda inglés que no sabemos traducir, no se enseña a medias');
ok('plantillas y volcados se tratan como importe no publicado; una cláusula de pago válida se rescata');

console.log(`\n${n}/${n} bloques OK`);
