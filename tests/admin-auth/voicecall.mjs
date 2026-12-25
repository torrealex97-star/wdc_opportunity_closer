// Una llamada de práctica de principio a fin en el navegador, con ElevenLabs simulado por dentro del WebSocket: descuelga, se habla,
// cuelga el personaje y llega el feedback; si la voz del personaje no abre, se usa otra de España; si se corta, se retoma.
// Contra la app real (BASE). SHOTS=carpeta guarda capturas.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const BASE = process.env.BASE ?? 'http://127.0.0.1:3199', SHOTS = process.env.SHOTS;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE || undefined, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
const SOUND = Buffer.alloc(16000 * 2 * 1).map((_, i) => i % 2 ? 0 : (i % 40)).toString('base64'); // 1 s
const DEBRIEF = { summary: 'Has explicado tu experiencia con un ejemplo concreto.', focus: 'Pide el siguiente paso antes de colgar.', strengths: ['Un ejemplo con cifra'], improvements: ['Cerrar con fecha'], axes: [{ id: 'a', label: 'Ejemplos', score: 72, note: '', quote: '' }], score: 72, signals: [], next: 'Repite el cierre.' };
let passed = 0, failed = 0;

async function room({ viewport = { width: 1280, height: 860 }, script, enabled = true, apps = [], debrief = DEBRIEF }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: SHOTS ? 2 : 1 }), page = await context.newPage();
  const sent = [], ended = [], debriefs = [], errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/student/voice', r => json(r, { enabled, reason: enabled ? 'ready' : 'no_consent' }));
  await page.route('**/api/student/applications', r => json(r, { applications: apps }));
  await page.route('**/api/student/progress?*', r => json(r, { progress: { axes: [], last_practice_at: null }, metrics: { mastery: [] } }));
  await page.route('**/api/student/voice/session', r => { const b = r.request().postDataJSON(); sent.push(b); return json(r, { signed_url: `wss://voz.test/llamada?n=${sent.length}`, overrides: { agent: { prompt: { prompt: 'x' }, language: 'es' }, tts: { voiceId: b.stock_voice ? 'serie' : 'propia' } }, max_seconds: 600, ticket: `t${sent.length}` }); });
  await page.route('**/api/student/voice/session/end', r => { ended.push(r.request().postDataJSON()); return json(r, { recorded_seconds: 5 }); });
  await page.route('**/api/practice', r => { if (r.request().method() === 'GET') return json(r, { labels: {} }); debriefs.push(r.request().postDataJSON()); return json(r, { debrief }); });
  await page.routeWebSocket(/voz\.test/, ws => {
    const n = sent.length, say = m => ws.send(JSON.stringify(m)); let ev = 0;
    const agent = text => { ev++; say({ type: 'agent_response', agent_response_event: { agent_response: text, event_id: ev } }); say({ type: 'audio', audio_event: { audio_base_64: SOUND, event_id: ev } }); };
    const user = text => { ev++; say({ type: 'user_transcript', user_transcription_event: { user_transcript: text, event_id: ev } }); };
    ws.onMessage(raw => { const m = JSON.parse(raw); if (m.type !== 'conversation_initiation_client_data') return;
      say({ type: 'conversation_initiation_metadata', conversation_initiation_metadata_event: { conversation_id: 'c' + n, agent_output_audio_format: 'pcm_16000', user_input_audio_format: 'pcm_16000' } });
      setTimeout(() => script({ n, agent, user, close: (code, reason) => ws.close({ code, reason }) }), 80); });
  });
  await page.goto(BASE + '/'); return { page, context, sent, ended, debriefs, errors };
}
const openRoom = async (page, name = 'Entrevistas') => { await page.getByRole('navigation', { name: 'Navegación principal' }).getByRole('button', { name }).click(); };
const shot = async (page, name) => { if (SHOTS) { await page.waitForTimeout(250); await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }); } };
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${String(err.message).split('\n').slice(0, 6).join(' | ')}`); } };
// La sala enseña solo la última frase: la primera tiene que durar lo bastante para poder verla.
const talk = ({ agent, user, close }) => { agent('[sighs] Hola, gracias por venir.'); setTimeout(() => user('Hola, vengo de hostelería.'), 2000); setTimeout(() => agent('¿Y un ejemplo?'), 2600); setTimeout(() => user('Subí el ticket medio un doce por ciento.'), 3200); setTimeout(() => close(1000, 'fin'), 4900); };

await step('la llamada se oye, cuelga el personaje y el feedback llega solo, con lo que dijo y sin marcas de voz', async () => {
  const { page, context, sent, ended, debriefs, errors } = await room({ script: talk });
  await openRoom(page); await page.getByTestId('next-call').waitFor(); await shot(page, 'entrada');
  await page.getByTestId('next-call').getByRole('button', { name: /Empezar/ }).click(); await page.getByTestId('call-room').waitFor(); await shot(page, 'antes');
  await page.getByTestId('start-call').click(); await page.getByText('Hola, gracias por venir.').waitFor(); await shot(page, 'llamada');
  await page.getByRole('heading', { name: 'Qué ha funcionado y qué pulir.' }).waitFor(); await shot(page, 'feedback');
  assert.equal(sent.length, 1); assert.equal(sent[0].stock_voice, false); assert.deepEqual(ended, [{ ticket: 't1', failed: false }]);
  assert.deepEqual(debriefs[0].messages.map(m => m.role), ['coach', 'user', 'coach', 'user']); assert.equal(debriefs[0].messages[0].content, 'Hola, gracias por venir.');
  assert.deepEqual(errors, []); await context.close();
});
await step('repetir un momento: vuelve a la frase del personaje, sin empezar de cero', async () => {
  const { page, context, sent } = await room({ script: talk, debrief: { ...DEBRIEF, score: 48, focus: 'Di el dato antes que el adjetivo.', said: 'Subí el ticket medio un doce por ciento.', model: 'Entré con un ticket de 20 euros y lo dejé en 22,40.' } });
  await openRoom(page); await page.getByTestId('next-call').getByRole('button', { name: /Empezar/ }).click(); await page.getByTestId('start-call').click();
  const moment = page.getByTestId('retry-moment'); await moment.waitFor(); await shot(page, 'momento'); assert.equal(await page.locator('.practice-debrief button.primary:visible, .practice-debrief a.primary:visible').count(), 1, 'un solo botón principal'); await page.getByText('Ver mi nota y el detalle').click(); await page.getByText('Un ejemplo con cifra').waitFor(); await shot(page, 'momento-abierto');
  await moment.getByText('«¿Y un ejemplo?»').waitFor(); await moment.getByText('«Subí el ticket medio un doce por ciento.»').waitFor();
  await page.setViewportSize({ width: 390, height: 844 }); await shot(page, 'movil-momento');
  const box = await moment.getByRole('button', { name: 'Repetir desde aquí' }).boundingBox(); assert.ok(box.x >= 0 && box.x + box.width <= 390, 'el botón cabe en el móvil');
  await moment.getByRole('button', { name: 'Repetir desde aquí' }).click(); await page.getByText('Hola, gracias por venir.').waitFor();
  assert.equal(sent.length, 2); assert.equal(sent[1].retry, true); assert.deepEqual(sent[1].history.map(m => m.content), ['Hola, gracias por venir.', 'Hola, vengo de hostelería.', '¿Y un ejemplo?']); await context.close();
});
await step('una llamada suya: se pega tal cual, un botón, la frase que falla y a practicarla', async () => {
  const review = { ...DEBRIEF, score: 44, focus: 'Pregunta antes de dar el precio.', said: 'Pues son dos mil euros.', model: 'Antes de hablar de precio, ¿qué te cuesta seguir igual?' };
  const { page, context, debriefs, errors } = await room({ script: talk }), prepared = [];
  await page.route('**/api/practice/review-source', r => { prepared.push(r.request().postDataJSON()); return prepared.length === 1 ? r.fulfill({ status: 422, contentType: 'application/json', body: '{"detail":"No se ha podido separar quién habla."}' }) : r.fulfill({ contentType: 'application/json', body: JSON.stringify({ transcript: 'VENDEDOR: Hola, ¿qué tal?\nCLIENTE: ¿Cuánto cuesta?\nVENDEDOR: Pues son dos mil euros.\nCLIENTE: Me lo pienso.' }) }); });
  await page.route('**/api/practice', r => r.request().method() === 'GET' ? r.fulfill({ contentType: 'application/json', body: '{"labels":{}}' }) : (debriefs.push(r.request().postDataJSON()), r.fulfill({ contentType: 'application/json', body: JSON.stringify({ debrief: review, call_type: { type: 'frio', source: 'detectada', confidence: 'alta', reason: 'x' } }) })));
  await openRoom(page, 'Revisión de llamada'); await page.getByTestId('call-review-entry').waitFor(); await shot(page, 'revision-entrada');
  const go = page.getByRole('button', { name: 'Evaluar llamada' }); assert.equal(await go.isDisabled(), true);
  await page.getByLabel('Transcripción').fill('Hola, ¿qué tal? ¿Cuánto cuesta? Pues son dos mil euros. Me lo pienso.');
  await go.click(); await page.getByText('No se ha podido separar quién habla.').waitFor(); assert.match(await page.getByLabel('Transcripción').inputValue(), /Cuánto cuesta/, 'un fallo no borra lo pegado');
  await go.click(); const moment = page.getByTestId('retry-moment'); await moment.getByText('«¿Cuánto cuesta?»').waitFor(); await shot(page, 'revision');
  assert.equal(prepared.length, 2); assert.equal(debriefs.length, 1); assert.match(debriefs[0].transcript, /^VENDEDOR: Hola/); assert.equal(await page.locator('.practice-debrief .primary:visible').count(), 1);
  await page.setViewportSize({ width: 390, height: 844 }); await shot(page, 'movil-revision'); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desborde');
  await moment.getByRole('button', { name: /^Practicarlo con / }).click(); await page.getByTestId('call-room').waitFor(); assert.deepEqual(errors, []); await context.close();
});
await step('una llamada suya por audio: se sube una vez aunque falle la evaluación', async () => {
  const { page, context } = await room({ script: talk, viewport: { width: 390, height: 844 } }); let uploads = 0, tries = 0;
  await page.route('**/api/practice/review-source', r => { uploads++; return r.fulfill({ contentType: 'application/json', body: JSON.stringify({ transcript: 'VENDEDOR: Hola.\nCLIENTE: Dime.' }) }); });
  await page.route('**/api/practice', r => r.request().method() === 'GET' ? r.fulfill({ contentType: 'application/json', body: '{"labels":{}}' }) : ++tries === 1 ? r.fulfill({ status: 502, contentType: 'application/json', body: '{"detail":"Vuelve a intentarlo."}' }) : r.fulfill({ contentType: 'application/json', body: JSON.stringify({ debrief: DEBRIEF }) }));
  await openRoom(page, 'Revisión de llamada'); await page.getByRole('tab', { name: 'Subir audio' }).click(); await page.locator('#call-audio').setInputFiles({ name: 'llamada.mp3', mimeType: 'audio/mpeg', buffer: Buffer.from('x') });
  await page.getByText('llamada.mp3').waitFor(); await shot(page, 'movil-revision-audio'); await page.getByRole('button', { name: 'Evaluar llamada' }).click(); await page.getByText('Vuelve a intentarlo.').waitFor();
  await page.getByRole('button', { name: 'Evaluar llamada' }).click(); await page.getByRole('heading', { name: 'Qué pasó en la llamada.' }).waitFor(); assert.equal(uploads, 1); assert.equal(tries, 2); await context.close();
});
await step('si la voz del personaje no abre la llamada, se intenta con otra sin que ella haga nada', async () => {
  const { page, context, sent, ended } = await room({ script: s => s.n === 1 ? s.close(3000, 'voice not available') : talk(s) });
  await openRoom(page); await page.getByTestId('next-call').getByRole('button', { name: /Empezar/ }).click(); await page.getByTestId('start-call').click();
  await page.getByText('Hola, gracias por venir.').waitFor(); assert.deepEqual(sent.map(b => b.stock_voice), [false, true]); assert.deepEqual(ended[0], { ticket: 't1', failed: true }); await context.close();
});
await step('si tampoco abre la segunda, lo dice y deja practicar escribiendo', async () => {
  const { page, context, sent } = await room({ script: s => s.close(3000, 'no') });
  await openRoom(page); await page.getByTestId('next-call').getByRole('button', { name: /Empezar/ }).click(); await page.getByTestId('start-call').click();
  await page.getByText(/No se ha podido abrir la llamada/).waitFor(); assert.equal(sent.length, 2);
  await page.getByRole('button', { name: 'Prefiero practicar escribiendo' }).click(); await page.getByLabel('Tu respuesta').waitFor(); await context.close();
});
await step('si se corta, puede seguir donde estaba: la segunda llamada sabe lo hablado', async () => {
  const { page, context, sent, debriefs } = await room({ script: s => { if (s.n > 1) return talk(s); s.agent('Cuéntame.'); setTimeout(() => s.user('Vengo de hostelería.'), 200); setTimeout(() => s.close(3000, 'red'), 700); } });
  await openRoom(page); await page.getByTestId('next-call').getByRole('button', { name: /Empezar/ }).click(); await page.getByTestId('start-call').click();
  await page.getByRole('heading', { name: 'Se ha cortado' }).waitFor(); await shot(page, 'cortada'); assert.equal(debriefs.length, 0); await page.getByRole('button', { name: 'Seguir la llamada' }).click();
  await page.getByRole('heading', { name: 'Qué ha funcionado y qué pulir.' }).waitFor(); assert.deepEqual(sent[1].history.map(t => t.content), ['Cuéntame.', 'Vengo de hostelería.']); await context.close();
});
await step('la entrevista de una oferta suya manda su candidatura, y en el móvil no hay desbordes', async () => {
  const apps = [{ id: '11111111-1111-4111-8111-111111111111', offer_title: 'Closer de formación online', offer_company: 'Empresa Ejemplo' }];
  const { page, context, sent } = await room({ viewport: { width: 390, height: 844 }, script: talk, apps });
  await openRoom(page); await page.getByRole('button', { name: 'Ensayar entrevista' }).waitFor(); await shot(page, 'movil-entrada');
  const spill = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth); assert.ok(await spill() <= 0);
  await page.getByRole('button', { name: 'Ensayar entrevista' }).click(); await shot(page, 'movil-antes'); assert.ok(await spill() <= 0); await page.getByTestId('start-call').click(); await page.getByText('Hola, gracias por venir.').waitFor(); await shot(page, 'movil-llamada');
  assert.equal(sent[0].application_id, apps[0].id); await page.getByRole('button', { name: 'Colgar la llamada' }).click(); await page.getByRole('heading', { name: /muy corta|Qué ha funcionado/ }).waitFor(); await context.close();
});
await browser.close();
console.log(`\n${passed}/${passed + failed} pasos OK`);
if (failed) process.exit(1);
