// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voiceboard.mjs
import assert from 'node:assert/strict';
const { voiceBoard } = await import('../../apps/web/lib/voiceBoard.ts');
let n = 0; const step = (name, fn) => { fn(); n += 1; console.log('PASS ', name); };
const now = new Date('2026-12-25T12:00:00Z'), at = '2026-12-20T10:00:00Z';
const good = { settings: { enabled: true, monthlyUsd: 10, agent: true }, provider: { state: 'activo', reason: '', tested: true }, usage: [], sessions: [], consents: 6, now };
const call = (seconds, closed_at = at) => ({ opened_at: at, closed_at, seconds, max_seconds: 600 }), use = (student_id, seconds, cost_usd, day = '2026-12-20') => ({ day, student_id, provider: 'elevenlabs_agents', seconds, cost_usd });
step('«funciona» solo con una conversación de verdad; con todo puesto y sin llamadas, está por estrenar', () => {
  assert.equal(voiceBoard(good).status, 'por_probar'); assert.equal(voiceBoard({ ...good, sessions: [call(5)] }).status, 'por_probar', 'una llamada de 5 s no demuestra nada');
  assert.equal(voiceBoard({ ...good, sessions: [call(300)] }).status, 'funciona');
});
step('encendida pero con la clave rechazada, sin agente o sin tope: no funciona, y dice qué falta', () => {
  const off = b => b.needs.filter(x => x.ok === false).map(x => x.id);
  assert.deepEqual(off(voiceBoard({ ...good, provider: { state: 'activo', reason: '', tested: false } })), ['key']); assert.equal(voiceBoard({ ...good, provider: { state: 'activo', reason: '', tested: false } }).status, 'parada');
  assert.deepEqual(off(voiceBoard({ ...good, provider: { state: 'sin_clave', reason: 'Falta', tested: null }, settings: { ...good.settings, agent: false }, usage: [use('a', 600, 10)] })), ['key', 'agent', 'budget']);
  assert.equal(voiceBoard({ ...good, settings: { ...good.settings, enabled: false } }).status, 'apagada');
});
step('sin leer no es cero ni es una avería', () => {
  const b = voiceBoard({ ...good, usage: null, sessions: null, consents: null }); assert.equal(b.status, 'sin_leer');
  for (const k of ['days', 'month', 'students', 'consents', 'calls', 'short_calls', 'cost_per_call']) assert.equal(b[k], null, k);
  assert.equal(voiceBoard({ ...good, settings: null, provider: { state: 'sin_clave', reason: '', tested: null } }).status, 'sin_leer', 'sin ajustes no se puede decir que esté encendida');
});
step('cuenta alumnas distintas, minutos por día, llamadas cortas y coste; el mes no mezcla el anterior', () => {
  const b = voiceBoard({ ...good, usage: [use('a', 300, .8), use('a', 60, .16), use('b', 240, .64, '2026-11-30')], sessions: [call(300), call(10), call(null, null)] });
  assert.equal(b.students, 2); assert.equal(b.month.minutes, 6); assert.equal(b.month.cost_usd, .96); assert.equal(b.days.length, 30); assert.equal(b.days.at(-1).day, '2026-12-25');
  assert.equal(b.days.reduce((a, d) => a + d.minutes, 0), 10); assert.equal(b.calls, 3); assert.equal(b.short_calls, 1, 'la que sigue abierta no es corta'); assert.equal(b.cost_per_call.toFixed(2), '0.53');
});
step('con la cuenta gratuita avisa de la voz; deja de funcionar cuando ElevenLabs retira las suyas', () => {
  const free = voiceBoard({ ...good, plan: 'gratis' }), plan = b => b.needs.find(x => x.id === 'plan');
  assert.equal(plan(free).ok, false); assert.match(plan(free).text, /España/); assert.equal(free.status, 'por_probar');
  assert.equal(voiceBoard({ ...good, plan: 'gratis', now: new Date('2027-01-02T12:00:00Z') }).status, 'parada');
  assert.equal(plan(voiceBoard({ ...good, plan: 'pago' })).ok, true); assert.equal(plan(voiceBoard({ ...good, plan: null })), undefined, 'sin leer no se inventa');
});
console.log(`${n}/5 OK`);
