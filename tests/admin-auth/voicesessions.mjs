// Llamadas abiertas en el servidor: boleto de un solo uso, una abierta por alumna y las caducadas se cobran al tope.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voicesessions.mjs
import assert from 'node:assert/strict';
const { classifyOpenSessions, secondsToCharge } = await import('../../apps/web/lib/voiceSessions.ts');
const { estimateUsd, providersWith, parsePrices } = await import('../../apps/web/lib/voiceProvider.ts');
const { planCascade } = await import('../../apps/web/lib/voiceCascade.ts');
let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };
const now = Date.parse('2026-12-09T10:00:00Z');
const open = (id, agoS, max = 300) => ({ id, opened_at: new Date(now - agoS * 1000).toISOString(), max_seconds: max });

await step('una llamada dentro de su ventana está activa y bloquea abrir otra; la que pasó su tope más 30 s está caducada', () => {
  const { active, expired } = classifyOpenSessions([open('a', 100), open('b', 400), open('c', 320)], now);
  assert.deepEqual(active.map(s => s.id), ['a', 'c']);
  assert.deepEqual(expired.map(s => s.id), ['b']);
});
await step('lo que se cobra: el reloj del servidor con tope; una llamada caducada sin cierre se cobra al tope de la sesión', () => {
  assert.equal(secondsToCharge({ opened_at: new Date(now - 90_000).toISOString(), max_seconds: 300 }, now), 90);
  assert.equal(secondsToCharge({ opened_at: new Date(now - 900_000).toISOString(), max_seconds: 300 }, now), 305);
  assert.equal(secondsToCharge({ opened_at: new Date(now + 5000).toISOString(), max_seconds: 300 }, now), 0);
});
await step('precios editables: los de /admin mandan sobre los de serie, y un precio inválido se ignora', () => {
  assert.equal(estimateUsd('elevenlabs_agents', 60), 0.16);
  assert.equal(estimateUsd('elevenlabs_agents', 60, { elevenlabs_agents: { low: 0.1, high: 0.3 } }), 0.3);
  assert.deepEqual(parsePrices({ deepgram_agent: { low: 0.04, high: 0.08 }, elevenlabs_agents: { low: 5, high: 1 }, otro: { low: 1, high: 2 } }), { deepgram_agent: { low: 0.04, high: 0.08 } });
  assert.equal(providersWith({ deepgram_agent: { low: 0.04, high: 0.08 } }).find(p => p.id === 'deepgram_agent').usdPerMinute.high, 0.08);
});
await step('el precio de /admin cambia el orden de la cascada: el más barato con clave va primero', () => {
  const configured = new Set(['deepgram', 'elevenlabs']);
  assert.equal(planCascade({ configured, events: [] }).chosen, 'deepgram_agent');
  assert.equal(planCascade({ configured, events: [], prices: { deepgram_agent: { low: 0.5, high: 0.9 } } }).chosen, 'elevenlabs_agents');
});
console.log(`\n${passed}/${passed + failed} pasos OK`);
if (failed) process.exit(1);
