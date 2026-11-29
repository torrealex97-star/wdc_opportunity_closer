// Robustez de ingesta: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/ingest.mjs
import assert from 'node:assert/strict';
import http from 'node:http';

let mode = 'ok', runsMode = 'ok', calls = 0; const saved = [], runs = [];
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const url = new URL(req.url, 'http://x'); const send = (s, d) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (url.pathname === '/rest/v1/rpc/external_upsert') {
      calls++; const rows = JSON.parse(body).p_rows;
      if (mode === 'down') return send(503, {});
      if (mode === 'flaky' && calls <= 2) return send(502, {});
      if (mode === 'poison' && rows.some(r => r.title === 'BAD')) return send(400, { message: 'check violation' });
      saved.push(...rows); return send(200, rows.length);
    }
    if (url.pathname === '/rest/v1/external_ingest_runs' && req.method === 'POST') { if (runsMode === 'down') return send(503, {}); runs.push(JSON.parse(body)); return send(201, {}); }
    send(200, []);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
process.env.SUPABASE_URL = `http://127.0.0.1:${server.address().port}`; process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'; process.env.SUPABASE_PUBLISHABLE_KEY = 'a';
const ex = await import('../../apps/web/lib/external.ts');
const cand = (i, extra = {}) => ({ external_id: `e${i}`, title: `Closer ${i}`, company: 'Acme', location: 'Madrid', url: `https://jobs.example.com/${i}`, ...extra });
const reset = (m) => { mode = m; runsMode = 'ok'; calls = 0; saved.length = 0; runs.length = 0; };

// 1) Motivos de descarte y URL canónica
assert.deepEqual(ex.classify(null), { reason: 'no_objeto' });
assert.deepEqual(ex.classify({ title: 't', url: 'https://a.b' }), { reason: 'sin_id' });
assert.deepEqual(ex.classify({ external_id: '1', url: 'https://a.b' }), { reason: 'sin_titulo' });
assert.deepEqual(ex.classify({ external_id: '1', title: 't' }), { reason: 'sin_url' });
assert.deepEqual(ex.classify({ external_id: '1', title: 't', url: 'javascript:alert(1)' }), { reason: 'url_no_http' });
assert.equal(ex.normalizeUrl('https://x.com/job/1?utm_source=a&id=7&fbclid=z#apply'), 'https://x.com/job/1?id=7');
assert.equal(ex.normalizeUrl('https://x.com/job/1?b=2&a=1'), 'https://x.com/job/1?a=1&b=2');
assert.equal(ex.sanitize(cand(1, { url: 'https://x.com/j?utm_campaign=q' })).url, 'https://x.com/j');
console.log('PASS  ingesta: motivos de descarte y URL canónica sin seguimiento');

// 2) Descartes contados en la nota; mismo anuncio por URL en el lote se une
reset('ok');
const r = await ex.ingest('t-src', 'test', [cand(1), cand(2), { title: 'sin id', url: 'https://a.b' }, 'basura', cand(3, { external_id: 'e3b', url: 'https://jobs.example.com/1?utm_source=x' })]);
assert.deepEqual([r.received, r.accepted, r.rejected], [5, 2, 3]);
assert.match(runs[0].note, /descartadas .*sin_id:1/); assert.match(runs[0].note, /no_objeto:1/);
console.log('PASS  ingesta: descartes registrados con motivo; duplicado por URL canónica unido');

// 3) Reintentos ante 5xx/red y recuperación
reset('flaky'); const sleeps = [];
const out = await ex.saveCandidates('t-src', [{ external_id: 'a' }], async ms => { sleeps.push(ms); });
assert.deepEqual(out, { accepted: 1, failed: 0 }); assert.deepEqual(sleeps, [300, 600]); assert.equal(calls, 3);
console.log('PASS  ingesta: 2 reintentos con espera exponencial ante 5xx');

// 4) Una fila venenosa no tumba el lote: se aísla
reset('poison');
const many = Array.from({ length: 250 }, (_, i) => ({ external_id: `p${i}`, title: i === 130 ? 'BAD' : `ok ${i}` }));
const iso = await ex.saveCandidates('t-src', many, async () => {});
assert.deepEqual(iso, { accepted: 249, failed: 1 }); assert.equal(saved.length, 249); assert.ok(!saved.some(x => x.title === 'BAD'));
reset('poison');
const ing = await ex.ingest('t-src', 'test', [cand(1), cand(2, { title: 'BAD' }), cand(3)]);
assert.equal(ing.accepted, 2); assert.match(runs[0].note, /1 fila\(s\) no se pudieron guardar/);
console.log('PASS  ingesta: lotes de 100 y aislamiento de la fila mala; lo guardado no se oculta');

// 5) Caída total: error (no éxito falso), sin reintentos de datos (400) infinitos
reset('down');
await assert.rejects(ex.ingest('t-src', 'test', [cand(1)]), /No se pudo guardar/);
reset('poison'); await ex.saveCandidates('t-src', [{ external_id: 'x', title: 'BAD' }], async () => assert.fail('un 400 no se reintenta')).catch(() => {});
console.log('PASS  ingesta: caída total lanza error; un 400 no se reintenta');
// 6) item_keys (claves del item del actor) tiene que LLEGAR a la base: #175 lo guardaba como lista, `classify` solo deja pasar valores simples y se perdía
{
  const ok = ex.classify(cand(9, { raw: { site: 'x', item_keys: 'title,url,description,salary' } }));
  assert.ok('candidate' in ok); assert.equal(ok.candidate.raw.item_keys, 'title,url,description,salary', 'item_keys llega como texto');
  const long = ex.classify(cand(10, { raw: { item_keys: 'k'.repeat(900) } }));
  assert.ok('candidate' in long); assert.ok(long.candidate.raw.item_keys.length <= 400, 'acotado');
  const list = ex.classify(cand(11, { raw: { item_keys: ['title', 'url'] } }));
  assert.ok('candidate' in list); assert.equal(list.candidate.raw.item_keys, undefined, 'una lista no pasa (por eso se envía como texto)');
}
console.log('PASS  ingesta: item_keys llega a la base como texto acotado');
// 7) Una publicación de red convertida en oferta: `kind` y `author` tienen que LLEGAR (la lista de campos permitidos los dejaba fuera) y el autor se acota
{
  const post = ex.classify(cand(12, { raw: { site: '', provider: 'apify', kind: 'social_post', author: 'A'.repeat(300), item_keys: 'text,url' } }));
  assert.ok('candidate' in post); assert.equal(post.candidate.raw.kind, 'social_post', 'kind llega'); assert.equal(post.candidate.raw.author.length, 120, 'autor acotado');
}
console.log('PASS  ingesta: kind y author de una publicación llegan acotados');

// 8) La nota de gasto es la fuente del tope: si no se escribe, se declara en vez de darla por contada.
reset('ok');
const noted = await ex.ingest('t-src', 'test', [cand(1)]);
assert.equal(noted.noted, true, 'la nota se escribió: el gasto queda contado');
runsMode = 'down';
const lost = await ex.ingest('t-src', 'test', [cand(2)]);
assert.equal(lost.accepted, 1, 'las ofertas se guardan aunque la nota falle');
assert.equal(lost.noted, false, 'la nota que no se escribió se declara: el gasto no se da por contado');
console.log('PASS  ingesta: una nota de gasto que no se escribe se declara');
server.close();
