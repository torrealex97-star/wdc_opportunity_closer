// Sesión de voz continua (ElevenLabs Agents): boleto firmado con tope de duración, ajustes por sesión y clasificación de fallos del proveedor.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voicesession.mjs
import assert from 'node:assert/strict';
process.env.ADMIN_SECRETS_KEY = 'prueba-prueba-prueba-prueba';
const { signTicket, verifyTicket, ticketSeconds, elevenOverrides, classifyProviderStatus, voiceSuffix, AGENT_OVERRIDES_BODY } = await import('../../apps/web/lib/voiceSession.ts');
let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };
const t0 = Date.parse('2026-12-08T10:00:00Z');
const base = { id: '22222222-2222-4222-8222-222222222222', sid: '11111111-1111-4111-8111-111111111111', provider: 'elevenlabs_agents', startedAt: t0, maxSeconds: 300 };

await step('el boleto se firma y se verifica; uno manipulado o caducado no vale', () => {
  const token = signTicket(base);
  assert.deepEqual(verifyTicket(token, t0 + 1000), base);
  const [body, sig] = token.split('.');
  const forged = Buffer.from(JSON.stringify({ ...base, maxSeconds: 9999 })).toString('base64url') + '.' + sig;
  assert.equal(verifyTicket(forged, t0 + 1000), null);
  assert.equal(verifyTicket(token, t0 + 3 * 3_600_000), null);
  assert.equal(verifyTicket('basura', t0), null);
  assert.ok(body);
});
await step('los segundos anotados salen del reloj del servidor y nunca pasan del tope de la sesión (+5 s de margen)', () => {
  assert.equal(ticketSeconds(base, t0 + 90_000), 90);
  assert.equal(ticketSeconds(base, t0 + 10 * 60_000), 305);
  assert.equal(ticketSeconds(base, t0 - 5000), 0);
});
await step('ajustes por sesión: el prompt del personaje, la primera frase y español; sin textos vacíos', () => {
  const o = elevenOverrides({ prompt: 'Eres Marta.', firstMessage: 'Dígame.' });
  assert.deepEqual(o, { agent: { prompt: { prompt: 'Eres Marta.' }, firstMessage: 'Dígame.', language: 'es' } });
  assert.equal(elevenOverrides({ prompt: 'x', firstMessage: '' }).agent.firstMessage, undefined);
  assert.deepEqual(elevenOverrides({ prompt: 'x', voiceId: 'abc123XYZ' }).tts, { voiceId: 'abc123XYZ' });
  assert.equal(elevenOverrides({ prompt: 'x' }).tts, undefined);
});
await step('fallos del proveedor: 401/403 clave, 402 y cuota pago, el resto error', () => {
  assert.equal(classifyProviderStatus(401), 'auth');
  assert.equal(classifyProviderStatus(403), 'auth');
  assert.equal(classifyProviderStatus(402), 'payment');
  assert.equal(classifyProviderStatus(429), 'payment');
  assert.equal(classifyProviderStatus(500), 'error');
});
await step('el sufijo de voz exige hablar natural y aceptar interrupciones; el agente se crea con los cambios por sesión permitidos', () => {
  assert.match(voiceSuffix('cliente'), /interrump/i);
  assert.match(voiceSuffix('entrevistador'), /entrevist/i);
  const ov = AGENT_OVERRIDES_BODY.platform_settings.overrides.conversation_config_override;
  assert.equal(ov.agent.prompt.prompt, true); assert.equal(ov.agent.first_message, true); assert.equal(ov.agent.language, true);
});
console.log(`\n${passed}/${passed + failed} pasos OK`);
if (failed) process.exit(1);
