// Una llamada de verdad (40 minutos, sin etiquetas) cabe entera, y el texto que se evalúa es el que se dijo.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/callreview.mjs
import assert from 'node:assert/strict';
process.env.GROQ_API_KEY = 'test-key'; process.env.GROQ_BASE_URL = 'https://llm.test';
const { applySpeakers, callLines, isLabelled } = await import('../../apps/web/lib/speakerLabels.ts');
const { parseCallTranscript, MAX_CALL_CHARS } = await import('../../apps/web/lib/callReview.ts');
const { POST } = await import('../../apps/web/app/api/practice/review-source/route.ts');
let n = 0; const step = async (name, fn) => { await fn(); n += 1; console.log('PASS ', name); };
const real = globalThis.fetch;
const prepare = text => POST(new Request('http://localhost/api/practice/review-source', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }));
const squash = text => text.replace(/(VENDEDOR|CLIENTE): /g, '').replace(/\s+/g, ' ').trim();
await step('una llamada larga sin etiquetas llega entera y se puede evaluar', async () => {
  const said = Array.from({ length: 300 }, (_, i) => i % 2 ? `Pues la verdad es que llevo ${i} semanas dándole vueltas a eso.` : `Cuéntame qué te ha hecho llamarme ahora, punto ${i}.`), long = said.join(' ');
  assert.ok(long.length > 16_000 && long.length < MAX_CALL_CHARS);
  globalThis.fetch = async () => Response.json({ choices: [{ message: { content: JSON.stringify({ turns: said.map((_, i) => ({ from: i + 1, who: i % 2 ? 'CLIENTE' : 'VENDEDOR' })) }) } }] });
  const r = await prepare(long), { transcript } = await r.json(); globalThis.fetch = real;
  assert.equal(r.status, 200); assert.equal(squash(transcript), long); const parsed = parseCallTranscript(transcript); assert.equal(parsed.ok, true, parsed.detail); assert.equal(parsed.turns.length, 300);
});
await step('si no cabe, lo dice en vez de recortar el cierre; y si el proveedor no la admite, también', async () => {
  const over = await prepare('Hola, buenas. '.repeat(4000)); assert.equal(over.status, 422); assert.match((await over.json()).detail, /demasiado larga/);
  globalThis.fetch = async () => new Response('{}', { status: 413 }); const big = await prepare('Hola. Dime. Te cuento.'); globalThis.fetch = real; assert.match((await big.json()).detail, /demasiado larga/);
});
await step('los subtítulos sin puntos se parten; los nombres repetidos se quitan y los demás no', () => {
  const words = Array.from({ length: 100 }, (_, i) => `p${i}`).join(' '); assert.ok(callLines(words).length >= 7); assert.equal(callLines(words).join(' '), words);
  const lines = callLines('Marta R: Hola.\nLuis: Dime.\nMarta R: Mira: es fácil.\nLuis: Vale.');
  assert.equal(applySpeakers(lines, JSON.stringify({ turns: [{ from: 1, who: 'VENDEDOR' }, { from: 2, who: 'CLIENTE' }, { from: 3, who: 'VENDEDOR' }, { from: 4, who: 'CLIENTE' }] })), 'VENDEDOR: Hola.\nCLIENTE: Dime.\nVENDEDOR: Mira: es fácil.\nCLIENTE: Vale.');
});
await step('una respuesta rara del modelo no se adivina, y lo ya etiquetado no se toca', () => {
  for (const raw of ['no', '{}', '{"turns":[{"from":2,"who":"CLIENTE"}]}', '{"turns":[{"from":9,"who":"CLIENTE"}]}', '{"turns":[{"from":1,"who":"OTRO"}]}', '{"turns":[null]}']) assert.equal(applySpeakers(['Hola.', 'Dime.'], raw), null, raw);
  assert.equal(isLabelled('VENDEDOR: Hola\nCLIENTE: Dime'), true); assert.equal(isLabelled('VENDEDOR: Hola\nCLIENTE: Dime\ny algo más'), false);
});
console.log(`${n}/4 OK`);
