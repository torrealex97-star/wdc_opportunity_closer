// Reproceso de ofertas guardadas: recalcula mercado/idioma/score con las reglas actuales, en seco por defecto, sin tocar el estado
// editorial, con filtro de fuente, cursor y fallo de lectura declarado.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/reprocess.mjs
import assert from 'node:assert/strict';
import http from 'node:http';

const now = Date.parse('2026-12-15T12:00:00Z');
const future = new Date(now + 5 * 864e5).toISOString();
const rows = new Map();
const patches = [];
let failReads = false;
const failPatches = new Set();
let lastGetQuery = null;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const send = (s, d) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (!url.pathname.endsWith('/external_offers')) return send(200, []);
    if (req.method === 'PATCH') {
      const id = url.searchParams.get('id')?.replace('eq.', '');
      const patch = JSON.parse(body || '{}');
      if (failPatches.has(id)) return send(503, { message: 'escritura rechazada' });
      patches.push({ id, query: url.search, patch });
      const r = rows.get(id);
      if (r) Object.assign(r, patch);
      return send(200, []);
    }
    if (req.method !== 'GET') return send(200, []);
    lastGetQuery = url.search;
    if (failReads) return send(500, { message: 'lectura rechazada' });
    const q = Object.fromEntries(url.searchParams);
    let list = [...rows.values()];
    if (q.expires_at?.startsWith('gt.')) list = list.filter(r => r.expires_at > decodeURIComponent(q.expires_at.slice(3)));
    if (q.source?.startsWith('eq.')) list = list.filter(r => r.source === q.source.slice(3));
    if (q.id?.startsWith('gt.')) list = list.filter(r => r.id > q.id.slice(3));
    list.sort((a, b) => a.id.localeCompare(b.id));
    const offset = Number(q.offset) || 0, limit = Number(q.limit) || 200;
    return send(200, list.slice(offset, offset + limit));
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
process.env.SUPABASE_URL = `http://127.0.0.1:${server.address().port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.SUPABASE_PUBLISHABLE_KEY = 'anon-key';

const { enrich } = await import('../../apps/web/lib/offerScore.ts');
const { reprocessOffers } = await import('../../apps/web/lib/reprocessOffers.ts');

let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };
const reset = () => { rows.clear(); patches.length = 0; failReads = false; failPatches.clear(); lastGetQuery = null; };
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const description = 'We need an experienced remote sales professional to qualify leads and book calls for our coaching programme. You will work with our team on a commission basis. '.repeat(2);
const base = (n, over = {}) => ({
  id: id(n), source: 'apify-upwork', title: 'Sales closer', company: 'Acme', location: 'Canada', salary: '$3.000/mes', description,
  posted_at: new Date(now - 864e5).toISOString(), raw: {}, role: 'closer', spain: true, score: 70, market: 'ES', market_basis: 'ubicacion_espana',
  currency: 'USD', language: 'en', remote: null, pay_model: 'no_indicado', editorial_status: 'approved', expires_at: future, ...over,
});
const good = (n, over = {}) => {
  const row = base(n, { location: 'Madrid, España', source: 'apify-infojobs', ...over });
  const e = enrich(row, now);
  return { ...row, role: e.role, spain: e.spain, score: e.score, market: e.market, market_basis: e.market_basis, currency: e.currency, language: e.language ?? row.language, remote: e.remote, pay_model: e.pay_model };
};

await step('en seco: detecta Canadá→EE. UU. (mercado en dólares) y no escribe nada', async () => {
  reset(); const r = base(1); rows.set(r.id, r);
  const out = await reprocessOffers({ now, dryRun: true });
  assert.equal(out.dry_run, true); assert.equal(out.scanned, 1); assert.equal(out.changed, 1); assert.equal(out.updated, 0);
  assert.equal(patches.length, 0, 'sin PATCH en seco');
  assert.equal(out.samples[0].before.spain, true); assert.equal(out.samples[0].before.score, 70); assert.equal(out.samples[0].before.market, 'ES'); assert.equal(out.samples[0].before.market_basis, 'ubicacion_espana');
  assert.equal(out.samples[0].after.market, 'US_LATINO'); assert.equal(out.samples[0].after.market_basis, 'ubicacion_estados_unidos');
  assert.equal(out.samples[0].after.spain, false); assert.ok(out.samples[0].after.score < 70);
  assert.equal(rows.get(r.id).market, 'ES', 'la fila sigue intacta');
  assert.ok(lastGetQuery.includes('expires_at=gt.'), 'solo ofertas vivas');
});

await step('aplicado: guarda los campos corregidos sin tocar el estado editorial', async () => {
  reset(); const r = base(1); rows.set(r.id, r);
  const out = await reprocessOffers({ now, dryRun: false });
  assert.equal(out.updated, 1); assert.equal(out.failed_writes, 0); assert.equal(patches.length, 1);
  const p = patches[0];
  assert.equal(p.patch.market, 'US_LATINO'); assert.equal(p.patch.market_basis, 'ubicacion_estados_unidos'); assert.equal(p.patch.spain, false);
  assert.ok(!('editorial_status' in p.patch), 'el cuerpo no incluye el estado'); assert.ok(!p.query.includes('editorial_status'), 'el filtro no incluye el estado');
  assert.equal(rows.get(r.id).editorial_status, 'approved'); assert.equal(rows.get(r.id).market, 'US_LATINO'); assert.equal(rows.get(r.id).spain, false);
  const again = await reprocessOffers({ now, dryRun: false });
  assert.equal(again.changed, 0); assert.equal(again.updated, 0); assert.equal(patches.length, 1, 'una fila ya correcta no se vuelve a escribir');
});

await step('filtro de fuente: solo reprocesa la fuente pedida', async () => {
  reset(); rows.set(base(1).id, base(1)); rows.set(good(2).id, good(2));
  const out = await reprocessOffers({ now, dryRun: true, source: 'apify-infojobs' });
  assert.equal(out.scanned, 1); assert.equal(out.changed, 0);
  assert.ok(lastGetQuery.includes('source=eq.apify-infojobs'));
  const up = await reprocessOffers({ now, dryRun: true, source: 'apify-upwork' });
  assert.equal(up.scanned, 1); assert.equal(up.changed, 1); assert.equal(up.by_source['apify-upwork'], 1);
});

await step('límite y cursor: corta con next_after y la siguiente llamada sigue donde quedó', async () => {
  reset(); rows.set(base(1).id, base(1)); rows.set(base(2).id, base(2)); rows.set(base(3).id, base(3));
  const first = await reprocessOffers({ now, dryRun: true, limit: 2 });
  assert.equal(first.scanned, 2); assert.equal(first.changed, 2); assert.equal(first.truncated, true); assert.equal(first.next_after, id(2));
  const second = await reprocessOffers({ now, dryRun: true, limit: 2, after: first.next_after });
  assert.equal(second.scanned, 1); assert.equal(second.changed, 1); assert.equal(second.truncated, false); assert.equal(second.next_after, null);
});

await step('escritura fallida: el cursor no pasa de la fila fallida y la siguiente llamada la reintenta', async () => {
  reset(); rows.set(base(1).id, base(1)); rows.set(base(2).id, base(2)); rows.set(base(3).id, base(3));
  failPatches.add(id(2));
  const first = await reprocessOffers({ now, dryRun: false, limit: 3 });
  assert.equal(first.updated, 1); assert.equal(first.failed_writes, 1);
  assert.equal(first.truncated, true, 'se corta para no saltar la fila fallida');
  assert.equal(first.next_after, id(1), 'el cursor se queda en la última fila guardada, no en la fallida');
  assert.equal(patches.length, 1);
  assert.equal(rows.get(id(1)).market, 'US_LATINO'); assert.equal(rows.get(id(2)).market, 'ES', 'la fila fallida sigue pendiente');
  assert.equal(rows.get(id(3)).market, 'ES', 'la fila posterior no se saltó');
  failPatches.delete(id(2));
  const second = await reprocessOffers({ now, dryRun: false, limit: 3, after: first.next_after });
  assert.equal(second.scanned, 2); assert.equal(second.updated, 2); assert.equal(second.failed_writes, 0);
  assert.equal(second.truncated, false); assert.equal(second.next_after, null);
  assert.ok([1, 2, 3].every(n => rows.get(id(n)).market === 'US_LATINO' && rows.get(id(n)).spain === false), 'las tres quedan reprocesadas');
});

await step('escritura fallida en la primera fila: no devuelve un cursor de una fila sin guardar y se reintenta desde el principio', async () => {
  reset(); rows.set(base(1).id, base(1)); rows.set(base(2).id, base(2));
  failPatches.add(id(1));
  const out = await reprocessOffers({ now, dryRun: false, limit: 2 });
  assert.equal(out.updated, 0); assert.equal(out.failed_writes, 1);
  assert.equal(out.truncated, true); assert.equal(out.next_after, null);
  assert.equal(patches.length, 0);
  assert.equal(rows.get(id(1)).market, 'ES');
  failPatches.delete(id(1));
  const retry = await reprocessOffers({ now, dryRun: false, limit: 2 });
  assert.equal(retry.updated, 2); assert.equal(retry.failed_writes, 0); assert.equal(retry.truncated, false); assert.equal(retry.next_after, null);
  assert.ok(rows.get(id(1)).market === 'US_LATINO' && rows.get(id(2)).market === 'US_LATINO');
});

await step('la fuente de España correcta no cambia; un fallo de lectura devuelve null (no «0 cambiadas»)', async () => {
  reset(); rows.set(good(1).id, good(1));
  const out = await reprocessOffers({ now, dryRun: true });
  assert.equal(out.scanned, 1); assert.equal(out.changed, 0);
  failReads = true;
  assert.equal(await reprocessOffers({ now, dryRun: true }), null);
});

server.close();
console.log(`\n${passed}/${passed + failed} pasos OK`);
if (failed) process.exit(1);
