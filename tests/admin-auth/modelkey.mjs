// La clave de Groq: la variable de entorno manda y, si falta, vale la guardada (cifrada) en Integraciones. Sin red.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/modelkey.mjs
import assert from 'node:assert/strict';
const saved = process.env.GROQ_API_KEY; delete process.env.GROQ_API_KEY;
const { modelKey, hasModelKey } = await import('../../apps/web/lib/aiProvider.ts');
let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };

await step('sin variable de entorno vale la clave guardada en Integraciones (antes: «La sala de práctica no está configurada» con la clave ya guardada)', async () => {
  assert.equal(await modelKey(async () => 'gsk_guardada'), 'gsk_guardada');
  assert.equal(await hasModelKey(async () => 'gsk_guardada'), true);
});
await step('la variable de entorno manda y no se lee la base', async () => {
  process.env.GROQ_API_KEY = 'gsk_entorno'; let reads = 0;
  assert.equal(await modelKey(async () => { reads++; return 'otra'; }), 'gsk_entorno'); assert.equal(reads, 0);
  delete process.env.GROQ_API_KEY;
});
await step('sin ninguna de las dos: no hay clave; un fallo de lectura no rompe nada', async () => {
  assert.equal(await modelKey(async () => null), null); assert.equal(await hasModelKey(async () => null), false);
  assert.equal(await modelKey(async () => { throw new Error('base caída'); }), null);
});
if (saved) process.env.GROQ_API_KEY = saved;
console.log(`\n${passed}/${passed + failed} pasos OK`);
if (failed) process.exit(1);
