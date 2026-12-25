// Agente de voz: lo que se promete a la alumna (sin grabar), que se pone al día solo, el guion hablado y la llamada larga con feedback.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voiceagent.mjs
import assert from 'node:assert/strict';
import http from 'node:http';
let agent = null, patches = [], refuse = null;
const server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
  if (refuse) return send(refuse, { detail: { message: 'missing permission' } });
  if (req.method === 'PATCH') { const b = JSON.parse(body); patches.push(b); agent = { ...agent, ...b }; }
  return send(200, agent);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
process.env.ELEVENLABS_API_BASE = `http://127.0.0.1:${server.address().port}`;
const { agentBody, agentIsCurrent, ensureAgent, forgetAgents, AGENT_VERSION } = await import('../../apps/web/lib/voiceAgent.ts');
const { CAST } = await import('../../apps/web/lib/voiceCast.ts');
const { buildVoicePrompt, voiceOpening } = await import('../../apps/web/app/api/practice/prompts.ts');
const { PRACTICE_SCENARIOS, scenarioById } = await import('../../apps/web/components/practiceScenarios.ts');
const { fitTranscript, spokenText, DEBRIEF_LIMITS } = await import('../../apps/web/lib/callTranscript.ts');
const { VOICE_CONSENT_TEXT } = await import('../../apps/web/lib/legal.ts');
let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };
const spoken = PRACTICE_SCENARIOS.filter(s => s.track !== 'setter');

await step('el agente cumple lo que se promete: no graba, no conserva y solo se llama con permiso de la app', () => {
  const p = agentBody().platform_settings;
  assert.match(VOICE_CONSENT_TEXT.join(' '), /no guarda mi audio/);
  assert.equal(p.privacy.record_voice, false); assert.equal(p.privacy.retention_days, 0); assert.equal(p.auth.enable_auth, true);
  assert.equal(p.overrides.conversation_config_override.tts.voice_id, true); assert.equal(p.overrides.conversation_config_override.agent.prompt.prompt, true);
});
await step('un agente antiguo o que graba se pone al día solo, una vez; el que está bien no se toca', async () => {
  agent = { tags: [], platform_settings: { privacy: { record_voice: true, retention_days: -1 }, auth: { enable_auth: false } } };
  assert.deepEqual(await ensureAgent('k', 'a1'), { ok: true, value: 'actualizado' }); assert.equal(patches.length, 1); assert.ok(agentIsCurrent(agent));
  await ensureAgent('k', 'a1'); forgetAgents(); await ensureAgent('k', 'a1'); assert.equal(patches.length, 1);
  agent = { ...agent, tags: [AGENT_VERSION], platform_settings: { ...agent.platform_settings, privacy: { record_voice: true, retention_days: 0 } } };
  forgetAgents(); await ensureAgent('k', 'a1'); assert.equal(patches.length, 2, 'si alguien activa la grabación a mano, se vuelve a quitar');
});
await step('sin poder comprobarlo no hay llamada', async () => {
  forgetAgents(); refuse = 401; const r = await ensureAgent('k', 'a1'); refuse = null;
  assert.equal(r.ok, false); assert.equal(r.kind, 'auth');
});
await step('cada personaje que habla tiene su voz, y del género de su nombre', () => {
  const men = new Set(['Javier', 'Andrés', 'Diego', 'Carlos', 'Miguel', 'Daniel', 'Marcos', 'Rodrigo', 'Álvaro', 'Iván']);
  for (const s of spoken) { assert.ok(CAST[s.id], `sin voz: ${s.id}`); assert.equal(CAST[s.id].gender, men.has(s.persona.name) ? 'hombre' : 'mujer', `${s.id} (${s.persona.name})`); }
});
await step('el guion hablado no arrastra el del chat y lleva su final', () => {
  for (const s of spoken) {
    const p = buildVoicePrompt(s);
    assert.doesNotMatch(p, /ha escrito|Nivel sugerido|undefined|60 palabras/, s.id); assert.match(p, /end_call/); assert.match(p, /embarazo/);
  }
});
await step('la entrevista de una oferta suya se presenta con el puesto y conoce el anuncio; una llamada cortada se retoma', () => {
  const s = scenarioById('entrevista-closer'), context = { offer: { available: true, title: 'Closer de formación', company: 'Empresa Ejemplo', location: null, modality: 'Remoto', compensation: null, language: null, description: 'Ciclo corto' }, candidate: null };
  assert.match(voiceOpening(s, context), /Empresa Ejemplo.*Closer de formación/); assert.match(buildVoicePrompt(s, context), /Ciclo corto/);
  assert.equal(voiceOpening(s), s.opening); assert.match(voiceOpening(s, null, true), /cortado/);
  assert.match(buildVoicePrompt(s, null, { history: [{ role: 'user', content: 'Vendí formación' }] }), /ELLA: Vendí formación/);
});
await step('una llamada de diez minutos cabe entera en el feedback: une frases, conserva el final y no pasa del tope', () => {
  const long = Array.from({ length: 300 }, (_, i) => ({ role: i % 4 < 2 ? 'user' : 'coach', content: `frase ${i} `.repeat(20) }));
  const out = fitTranscript(long);
  assert.ok(out.length <= DEBRIEF_LIMITS.turns && out.reduce((n, t) => n + t.content.length, 0) <= DEBRIEF_LIMITS.totalChars);
  assert.ok(out.every((t, i) => !i || t.role !== out[i - 1].role)); assert.match(out.at(-1).content, /frase 299/);
  assert.ok(out.every(t => t.content.length <= DEBRIEF_LIMITS.turnChars));
  assert.equal(spokenText('[sighs] Mira, [laughs] no sé.'), 'Mira, no sé.');
});
server.close();
console.log(`\n${passed}/${passed + failed} pasos OK`);
if (failed) process.exit(1);
