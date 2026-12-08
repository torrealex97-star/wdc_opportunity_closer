// Ajustes de voz editables desde la app (interruptor, topes y agente de ElevenLabs). El entorno solo es el valor de respaldo.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voicesettings.mjs
import assert from 'node:assert/strict';
const { effectiveVoiceSettings, parseVoiceSettingsInput } = await import('../../apps/web/lib/voiceSettings.ts');
let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };

await step('sin fila manda el entorno; con fila manda lo que el propietario guardó (también apagar)', () => {
  assert.equal(effectiveVoiceSettings(null, { VOICE_ROLEPLAY: 'on' }).enabled, true);
  assert.equal(effectiveVoiceSettings({ enabled: false }, { VOICE_ROLEPLAY: 'on' }).enabled, false);
  assert.equal(effectiveVoiceSettings({ enabled: true }, {}).enabled, true);
  assert.equal(effectiveVoiceSettings(null, {}).enabled, false);
});
await step('topes: fila > entorno > defecto, y el diario nunca pasa de 10 min', () => {
  assert.equal(effectiveVoiceSettings({ monthly_usd: 25 }, { VOICE_MONTHLY_USD: '5' }).monthlyUsd, 25);
  assert.equal(effectiveVoiceSettings(null, { VOICE_MONTHLY_USD: '5' }).monthlyUsd, 5);
  assert.equal(effectiveVoiceSettings(null, {}).monthlyUsd, 10);
  assert.equal(effectiveVoiceSettings({ daily_minutes: 30 }, {}).dailySeconds, 600);
  assert.equal(effectiveVoiceSettings({ daily_minutes: 4 }, {}).dailySeconds, 240);
});
await step('entrada del panel: valida tipos, rangos y el agent_id (sin espacios ni símbolos raros)', () => {
  assert.deepEqual(parseVoiceSettingsInput({ enabled: true, monthly_usd: 15, daily_minutes: 8, elevenlabs_agent_id: 'agent_abc123' }), { ok: true, value: { enabled: true, monthly_usd: 15, daily_minutes: 8, elevenlabs_agent_id: 'agent_abc123' } });
  assert.equal(parseVoiceSettingsInput({ monthly_usd: -1 }).ok, false);
  assert.equal(parseVoiceSettingsInput({ monthly_usd: 100000 }).ok, false);
  assert.equal(parseVoiceSettingsInput({ daily_minutes: 0 }).ok, false);
  assert.equal(parseVoiceSettingsInput({ elevenlabs_agent_id: 'a b;c' }).ok, false);
  assert.equal(parseVoiceSettingsInput({ enabled: 'si' }).ok, false);
  assert.deepEqual(parseVoiceSettingsInput({ elevenlabs_agent_id: '' }), { ok: true, value: { elevenlabs_agent_id: null } });
});
await step('precios y voces desde /admin: se validan, y uno inválido rechaza todo el guardado (no se guarda a medias)', () => {
  const ok = parseVoiceSettingsInput({ prices: { deepgram_agent: { low: 0.04, high: 0.08 } }, default_voice_id: 'voz123ABC', voice_ids: { 'entrevista-closer': 'abcDEF1234' } });
  assert.equal(ok.ok, true); assert.deepEqual(ok.value.voice_ids, { 'entrevista-closer': 'abcDEF1234' });
  assert.equal(parseVoiceSettingsInput({ prices: { deepgram_agent: { low: 9, high: 1 } } }).ok, false);
  assert.equal(parseVoiceSettingsInput({ prices: { inventado: { low: 1, high: 2 } } }).ok, false);
  assert.equal(parseVoiceSettingsInput({ default_voice_id: 'a b' }).ok, false);
  assert.equal(parseVoiceSettingsInput({ voice_ids: { 'x': 'sí' } }).ok, false);
  assert.deepEqual(effectiveVoiceSettings({ voice_ids: { 'entrevista-closer': 'abcDEF1234', malo: '??' } }, {}).voiceIds, { 'entrevista-closer': 'abcDEF1234' });
});
console.log(`\n${passed}/${passed + failed} pasos OK`);
if (failed) process.exit(1);
