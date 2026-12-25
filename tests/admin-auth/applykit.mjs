// «Mis datos para aplicar», de uno en uno: mismas preguntas que cuenta el avance, cada una se puede contestar, y nada se da por bueno vacío.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/applykit.mjs
import assert from 'node:assert/strict';
const { KIT, pendingKit, isAnswered } = await import('../../apps/web/lib/applyKit.ts');
const { completeness, sanitizeAppProfile } = await import('../../apps/web/lib/applicationProfile.ts');
const good = { contact_email: 'ana@ejemplo.test', phone: '600 11 22 33', country_residence: 'España', work_authorization: 'eu_citizen', available_from: '2027-01-10', years_sales: '0', pitch: 'Hola', sales_experience: 'Tienda', cv_url: 'https://drive.google.com/x' };
const bad = { contact_email: 'ana', phone: '12', work_authorization: 'x', available_from: 'pronto', years_sales: '-1', cv_url: 'mi cv' };
let passed = 0, failed = 0;
const step = (name, fn) => { try { fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };
step('pregunta exactamente lo que cuenta el porcentaje de avance', () => {
  assert.deepEqual(KIT.map(q => q.label).sort(), completeness(null, 'v').missing.sort());
  assert.equal(completeness(sanitizeAppProfile(good), 'v').pct, 100); assert.deepEqual(pendingKit(sanitizeAppProfile(good)), []);
});
step('cada respuesta válida se guarda (0 años también) y las que no valen no cuentan como contestadas', () => {
  for (const [key, value] of Object.entries(good)) assert.ok(isAnswered(sanitizeAppProfile({ [key]: value }), key), key);
  for (const [key, value] of Object.entries(bad)) assert.ok(!isAnswered(sanitizeAppProfile({ [key]: value }), key), key);
});
console.log(`\n${passed}/${passed + failed} pasos OK`); if (failed) process.exit(1);
