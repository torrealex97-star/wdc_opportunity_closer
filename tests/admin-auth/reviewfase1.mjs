// Code review fase 1: timeout y tope del enlace de review-source, origen en las escrituras de voz,
// recuperación de admin limitada y linkStudent filtrado por organización.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/reviewfase1.mjs
import http from 'node:http';
import assert from 'node:assert/strict';

let recoverCalls = [];
let studentPatch = '';
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let body = ''; for await (const chunk of req) body += chunk;
  const send = (code, data) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(data === null ? '' : JSON.stringify(data)); };
  if (url.pathname === '/rest/v1/admin_users' && req.method === 'GET') {
    const email = url.searchParams.get('email')?.replace(/^eq\./, '');
    return send(200, email === 'owner@test.dev' ? [{ role: 'owner' }] : []);
  }
  if (url.pathname === '/auth/v1/recover' && req.method === 'POST') {
    recoverCalls.push(JSON.parse(body || '{}'));
    return send(200, {});
  }
  if (url.pathname === '/rest/v1/students' && req.method === 'PATCH') {
    studentPatch = req.url;
    res.writeHead(204); res.end(); return;
  }
  return send(200, []);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

process.env.SUPABASE_URL = `http://127.0.0.1:${port}`;
process.env.SUPABASE_PUBLISHABLE_KEY = 'anon-key';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.ADMIN_PUBLIC_URL = 'https://app.test.dev';
process.env.GROQ_API_KEY = 'test-key';
process.env.GROQ_BASE_URL = 'https://llm.test';
process.env.REVIEW_LINK_TIMEOUT_MS = '100';

const { POST: reviewSource } = await import('../../apps/web/app/api/practice/review-source/route.ts');
const { POST: voiceSession } = await import('../../apps/web/app/api/student/voice/session/route.ts');
const { POST: voiceEnd } = await import('../../apps/web/app/api/student/voice/session/end/route.ts');
const { POST: consentPost, DELETE: consentDelete } = await import('../../apps/web/app/api/student/voice/consent/route.ts');
const { POST: adminRecover } = await import('../../apps/web/app/api/admin/auth/recover/route.ts');
const { linkStudent } = await import('../../apps/web/lib/students.ts');

const results = [];
const step = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };
const realFetch = globalThis.fetch;
const reviewReq = (body) => new Request('http://localhost/api/practice/review-source', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});

await step('review-source: el enlace tiene timeout y se corta (no se queda colgado)', async () => {
  process.env.REVIEW_LINK_TIMEOUT_MS = '80';
  let sawSignal = false;
  globalThis.fetch = (_url, init) => new Promise((_resolve, reject) => {
    const signal = init?.signal;
    sawSignal ||= signal instanceof AbortSignal;
    if (!signal) return; // sin tope, como antes: la petición queda colgada
    const abort = () => reject(signal.reason ?? new Error('abortado'));
    if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true });
  });
  try {
    const pending = reviewSource(reviewReq({ url: 'https://fathom.video/share/prueba' }));
    const response = await Promise.race([pending, new Promise(resolve => setTimeout(() => resolve(null), 1500))]);
    assert.ok(response, 'la petición debe cortarse por timeout, no quedarse colgada');
    assert.equal(response.status, 422);
    assert.match((await response.json()).detail, /No se pudo abrir el enlace/);
    assert.equal(sawSignal, true, 'cada salto del enlace lleva AbortSignal');
  } finally { globalThis.fetch = realFetch; process.env.REVIEW_LINK_TIMEOUT_MS = '100'; }
});

await step('review-source: los saltos de redirección también llevan timeout y la página se lee al pasar', async () => {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), signal: init?.signal instanceof AbortSignal });
    if (seen.length === 1) return new Response(null, { status: 302, headers: { location: '/share/real' } });
    const long = 'VENDEDOR: Te cuento cómo funciona el programa de formación y acompañamiento. '.repeat(4);
    return new Response(`<html><body><p>${long}</p><p>CLIENTE: Perfecto, me interesa saber más.</p><p>VENDEDOR: Genial.</p></body></html>`, { status: 200, headers: { 'content-type': 'text/html' } });
  };
  try {
    const response = await reviewSource(reviewReq({ url: 'https://fathom.video/share/redir' }));
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.match(data.transcript, /VENDEDOR:/);
    assert.equal(seen.length, 2, 'seguimiento manual de un salto');
    assert.ok(seen.every(item => item.url.startsWith('https://fathom.video/') && item.signal), JSON.stringify(seen));
  } finally { globalThis.fetch = realFetch; }
});

await step('review-source: la página de YouTube se lee con tope de bytes (no se carga entera)', async () => {
  const CAP = 4 * 1024 * 1024, TOTAL = 6 * 1024 * 1024, CHUNK = 256 * 1024;
  let pulled = 0, sent = 0, canceled = false;
  const prefix = '<script>"captionTracks":[{"baseUrl":"https://www.youtube.com/api/timedtext?v=dQw4w9WgXcQ","languageCode":"es"}]</script>';
  const pad = 'a'.repeat(CHUNK);
  const encoder = new TextEncoder();
  const page = new ReadableStream({
    pull(controller) {
      if (sent >= TOTAL) { controller.close(); return; }
      const room = Math.min(CHUNK, TOTAL - sent);
      const text = sent === 0 ? (prefix + pad).slice(0, room) : pad.slice(0, room);
      const bytes = encoder.encode(text);
      sent += bytes.byteLength; pulled += bytes.byteLength;
      controller.enqueue(bytes);
    },
    cancel() { canceled = true; },
  });
  const seen = [];
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    seen.push({ url: target, signal: init?.signal instanceof AbortSignal });
    if (target.includes('/watch?v=')) return new Response(page, { status: 200 });
    if (target.includes('/api/timedtext')) return new Response('VENDEDOR: Hola, te cuento cómo funciona el programa de formación y acompañamiento. '.repeat(3), { status: 200 });
    if (target === 'https://llm.test/chat/completions') {
      return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ transcript: 'VENDEDOR: Hola\nCLIENTE: Bien' }) } }] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    throw new Error(`fetch inesperado: ${target}`);
  };
  try {
    const response = await reviewSource(reviewReq({ url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }));
    assert.equal(response.status, 200, `status ${response.status}: ${JSON.stringify(await response.clone().json().catch(() => null))}`);
    assert.ok(pulled <= CAP + CHUNK, `se leyeron ${pulled} bytes para una página de ${TOTAL} (tope ${CAP})`);
    assert.ok(pulled < TOTAL, 'no se debe leer la página entera');
    assert.ok(canceled || pulled <= CAP + CHUNK);
    assert.ok(seen.every(item => item.signal), 'la página y los subtítulos llevan timeout');
  } finally { globalThis.fetch = realFetch; }
});

await step('voz de alumna: las escrituras rechazan peticiones de otro origen', async () => {
  const cross = { host: 'app.test', origin: 'https://evil.test', 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' };
  const call = (handler, method = 'POST') => handler(new Request('http://app.test/api/student/voice/x', { method, headers: cross, body: method === 'POST' ? '{}' : undefined }));
  assert.equal((await call(voiceSession)).status, 403, 'abrir sesión de voz');
  assert.equal((await call(voiceEnd)).status, 403, 'cerrar sesión de voz');
  assert.equal((await call(consentPost)).status, 403, 'dar consentimiento');
  assert.equal((await call(consentDelete, 'DELETE')).status, 403, 'retirar consentimiento');
});

await step('voz de alumna: el mismo origen no queda bloqueado por el guardián (llega a la sesión: 401 sin cookies)', async () => {
  const same = { host: 'app.test', origin: 'https://app.test', 'content-type': 'application/json' };
  const r = await voiceSession({ headers: new Headers(same), cookies: { get: () => undefined } });
  assert.equal(r.status, 401, 'pasa el control de origen y llega a la sesión de alumna');
});

await step('recuperación de admin: limita los correos por IP y email', async () => {
  recoverCalls = [];
  const req = () => new Request('http://localhost/api/admin/auth/recover', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.9' }, body: JSON.stringify({ email: 'owner@test.dev' }),
  });
  for (let i = 0; i < 10; i++) assert.equal((await adminRecover(req())).status, 200);
  assert.equal(recoverCalls.length, 8, `se pidieron ${recoverCalls.length} correos en vez de 8 como máximo`);
  assert.ok(recoverCalls.every(call => call.email === 'owner@test.dev'));
  const unknown = new Request('http://localhost/api/admin/auth/recover', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.10' }, body: JSON.stringify({ email: 'nadie@test.dev' }),
  });
  assert.equal((await adminRecover(unknown)).status, 200);
  assert.equal(recoverCalls.length, 8, 'un email ajeno no dispara correo');
});

await step('linkStudent: el PATCH filtra por organización', async () => {
  studentPatch = '';
  const student = { id: '11111111-1111-4111-8111-111111111111', email: 'ana@alumna.dev', user_id: null, status: 'invited', invited_by: null, created_at: '' };
  await linkStudent(student, '22222222-2222-4222-8222-222222222222');
  assert.match(studentPatch, /org_id=eq\.cloud-wdc/, `PATCH sin organización: ${studentPatch}`);
  assert.match(studentPatch, /id=eq\.11111111-1111-4111-8111-111111111111/);
  assert.match(studentPatch, /status=neq\.paused/);
});

server.close();
for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? '\n      ' + message : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
process.exit(failed || !results.length ? 1 : 0);
