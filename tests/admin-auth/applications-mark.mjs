// Marcar como aplicada una oferta desde la vista de alumna: crea la candidatura enviada si no existía,
// pasa a `applied` un borrador o una descartada, y no duplica la que ya estaba enviada.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/applications-mark.mjs
import http from 'node:http';
import assert from 'node:assert/strict';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const rows = [];
let failList = false, inserts = 0, patches = 0, seq = 0;

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const q = Object.fromEntries(url.searchParams);
  const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (url.pathname === '/rest/v1/student_profiles') return send(200, [{ full_name: 'Ana Pérez', city: 'Madrid', target_roles: ['closer'], languages: ['es'], availability: null, video_url: null, consent_at: '2026-12-01T00:00:00Z', consent_version: 1 }]);
  if (url.pathname === '/rest/v1/student_application_profiles') return send(200, []);
  if (url.pathname !== '/rest/v1/student_applications') return send(404, { message: 'no' });
  const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
  if (req.method === 'GET') {
    if (failList) return send(500, { message: 'boom' });
    let hit = rows.filter(r => (!eqv('user_id') || r.user_id === eqv('user_id')) && (!eqv('id') || r.id === eqv('id')) && (!eqv('status') || r.status === eqv('status')));
    const offset = Number(q.offset) || 0, limit = Number(q.limit) || 1000;
    return send(200, hit.slice(offset, offset + limit));
  }
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    const data = body ? JSON.parse(body) : {};
    if (req.method === 'POST') {
      inserts += 1;
      const existing = rows.find(r => r.user_id === data.user_id && r.offer_ref === data.offer_ref);
      if (existing) return send(201, [existing]);
      const row = { id: `22222222-2222-4222-8222-${String(++seq).padStart(12, '0')}`, cover_message: null, notes: null, created_at: new Date().toISOString(), applied_at: null, ...data };
      rows.push(row);
      return send(201, [row]);
    }
    if (req.method === 'PATCH') {
      patches += 1;
      const hit = rows.filter(r => (!eqv('user_id') || r.user_id === eqv('user_id')) && (!eqv('id') || r.id === eqv('id')) && (!eqv('status') || r.status === eqv('status')));
      if (hit.length !== 1) return send(200, []);
      Object.assign(hit[0], data);
      return send(200, [hit[0]]);
    }
    return send(405, { message: 'no' });
  });
});
await new Promise(r => server.listen(8798, '127.0.0.1', r));
process.env.SUPABASE_URL = 'http://127.0.0.1:8798';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
process.env.SUPABASE_PUBLISHABLE_KEY = 'anon';

const { markApplied, prepareApplication } = await import('../../apps/web/lib/applications.ts');
const results = [];
const step = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

await step('oferta del motor sin borrador: se guarda directamente como enviada, con su fecha y su fuente', async () => {
  const out = await markApplied(USER, { id: 'job-123', title: 'Closer de ventas', company: 'Acme', url: 'https://acme.example/oferta', source: 'infojobs' });
  assert.equal(out.ok, true);
  assert.equal(out.created, true);
  assert.equal(out.application.status, 'applied');
  assert.ok(out.application.applied_at, 'applied_at informado');
  assert.equal(out.application.offer_ref, 'job-123');
  assert.equal(out.application.offer_title, 'Closer de ventas');
  assert.equal(out.application.offer_company, 'Acme');
  assert.equal(out.application.offer_url, 'https://acme.example/oferta');
  assert.equal(out.application.offer_source, 'infojobs');
  assert.equal(inserts, 1);
});

await step('una fuente con formato raro no se guarda como fuente', async () => {
  const out = await markApplied(USER, { id: 'job-badsource', title: 'Closer', company: 'Acme', url: 'https://acme.example/oferta', source: 'Info Jobs!' });
  assert.equal(out.ok, true);
  assert.equal(out.application.offer_source, null);
});

await step('una fila antigua ya enviada sin fuente se completa al volver a marcarla', async () => {
  rows.push({ id: '22222222-2222-4222-8222-000000000102', user_id: USER, org_id: 'cloud-wdc', offer_ref: 'job-old', offer_title: 'Closer', offer_company: 'Acme', offer_url: 'https://acme.example/old', status: 'applied', cover_message: null, notes: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), applied_at: '2026-12-01T00:00:00Z', offer_source: null });
  const out = await markApplied(USER, { id: 'job-old', title: 'Closer', company: 'Acme', url: 'https://acme.example/old', source: 'jobtoday' });
  assert.equal(out.ok, true);
  assert.equal(out.application.offer_source, 'jobtoday');
  assert.equal(out.application.status, 'applied');
  assert.equal(out.application.applied_at, '2026-12-01T00:00:00Z', 'no cambia la fecha de envío');
});

await step('repetir en la misma oferta no duplica la fila ni vuelve a escribir', async () => {
  const before = inserts + patches;
  const out = await markApplied(USER, { id: 'job-123', title: 'Closer de ventas', company: 'Acme', url: 'https://acme.example/oferta' });
  assert.equal(out.ok, true);
  assert.equal(out.created, false);
  assert.equal(out.application.status, 'applied');
  assert.equal(inserts + patches, before);
  assert.equal(rows.filter(r => r.offer_ref === 'job-123').length, 1);
});

await step('un borrador existente pasa a enviada y sella applied_at', async () => {
  rows.push({ id: '22222222-2222-4222-8222-000000000100', user_id: USER, org_id: 'cloud-wdc', offer_ref: 'job-draft', offer_title: 'Setter', offer_company: 'Beta', offer_url: 'https://beta.example/x', status: 'opened', cover_message: 'Hola', notes: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), applied_at: null });
  const before = inserts, patchBefore = patches;
  const out = await markApplied(USER, { id: 'job-draft', title: 'Setter', company: 'Beta', url: 'https://beta.example/x' });
  assert.equal(out.ok, true);
  assert.equal(out.application.status, 'applied');
  assert.ok(out.application.applied_at);
  assert.equal(inserts, before, 'no se crea otra fila');
  assert.equal(patches, patchBefore + 1);
});

await step('una descartada se recupera y queda enviada', async () => {
  rows.push({ id: '22222222-2222-4222-8222-000000000101', user_id: USER, org_id: 'cloud-wdc', offer_ref: 'job-discarded', offer_title: 'Cold caller', offer_company: null, offer_url: 'https://x.example/y', status: 'discarded', cover_message: null, notes: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), applied_at: null });
  const out = await markApplied(USER, { id: 'job-discarded', title: 'Cold caller', company: null, url: 'https://x.example/y' });
  assert.equal(out.ok, true);
  assert.equal(out.application.status, 'applied');
});

await step('sin enlace válido o con id raro no guarda nada', async () => {
  const before = inserts;
  const badUrl = await markApplied(USER, { id: 'job-badurl', title: 'Closer', company: 'Acme', url: 'javascript:alert(1)' });
  assert.equal(badUrl.ok, false);
  assert.equal(badUrl.status, 422);
  const badId = await markApplied(USER, { id: 'id con espacio', title: 'Closer', company: 'Acme', url: 'https://acme.example/oferta' });
  assert.equal(badId.ok, false);
  assert.equal(badId.status, 422);
  assert.equal(inserts, before);
});

await step('sin título, se guarda el nombre del puesto por defecto y no «undefined»', async () => {
  const out = await markApplied(USER, { id: 'job-notitle', title: '', company: '', url: 'https://acme.example/oferta' });
  assert.equal(out.ok, true);
  assert.equal(out.application.offer_title, 'Puesto no especificado en el anuncio');
  assert.equal(out.application.offer_company, null);
});

await step('si no se pueden leer sus candidaturas, devuelve error y no inventa', async () => {
  failList = true;
  const out = await markApplied(USER, { id: 'job-x', title: 'Closer', company: 'Acme', url: 'https://acme.example/oferta' });
  failList = false;
  assert.equal(out.ok, false);
  assert.equal(out.status, 503);
});

await step('preparar candidatura de una oferta del motor crea un borrador con su fuente, su enlace y su mensaje', async () => {
  const before = inserts;
  const out = await prepareApplication(USER, { id: 'job-prep', title: 'Setter del motor', company: 'Motor Co', url: 'https://motor.example/job/2', source: 'himalayas' });
  assert.equal(out.ok, true);
  assert.equal(out.created, true);
  assert.equal(out.application.status, 'draft');
  assert.equal(out.application.offer_ref, 'job-prep');
  assert.equal(out.application.offer_title, 'Setter del motor');
  assert.equal(out.application.offer_company, 'Motor Co');
  assert.equal(out.application.offer_url, 'https://motor.example/job/2');
  assert.equal(out.application.offer_source, 'himalayas');
  assert.match(out.application.cover_message, /Hola, equipo de Motor Co/);
  assert.match(out.application.cover_message, /Setter del motor/);
  assert.equal(inserts, before + 1);
  const again = await prepareApplication(USER, { id: 'job-prep', title: 'Otro', company: 'Otro', url: 'https://motor.example/otro', source: 'infojobs' });
  assert.equal(again.ok, true);
  assert.equal(again.created, false);
  assert.equal(again.application.id, out.application.id);
  assert.equal(rows.filter(r => r.offer_ref === 'job-prep').length, 1);
});

await step('preparar una oferta del motor sin enlace válido o con id raro no guarda nada', async () => {
  const before = inserts;
  const badUrl = await prepareApplication(USER, { id: 'job-prep-bad', title: 'Closer', company: 'Acme', url: 'javascript:alert(1)' });
  assert.equal(badUrl.ok, false);
  assert.equal(badUrl.status, 422);
  const badId = await prepareApplication(USER, { id: 'id con espacio', title: 'Closer', company: 'Acme', url: 'https://acme.example/oferta' });
  assert.equal(badId.ok, false);
  assert.equal(badId.status, 422);
  const badExt = await prepareApplication(USER, { id: 'ext-no-es-uuid', title: 'Closer', url: 'https://acme.example/oferta' });
  assert.equal(badExt.ok, false);
  assert.equal(badExt.status, 422);
  assert.equal(inserts, before);
});

await step('una oferta del motor sin fuente guardada sigue siendo válida', async () => {
  const out = await prepareApplication(USER, { id: 'job-prep-nosource', title: 'Closer', company: 'Sin fuente', url: 'https://acme.example/oferta', source: 'no vale!' });
  assert.equal(out.ok, true);
  assert.equal(out.application.offer_source, null);
});

server.close();
for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? '\n      ' + message : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
process.exit(failed ? 1 : 0);
