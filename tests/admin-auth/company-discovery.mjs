// Portales de empresa nuevos: qué empresas se comprueban cada día, con qué nombres, y quién puede pedir la lista.
import assert from 'node:assert/strict';
Object.assign(process.env, { SUPABASE_URL: 'http://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', SUPABASE_PUBLISHABLE_KEY: 'k', INGEST_TOKEN: 'ficha-de-prueba-0123456789' });
const { slugsOf, dayOf, pick, MAX_PER_DAY } = await import('../../apps/web/lib/companyDiscovery.ts');
const { GET } = await import('../../apps/web/app/api/ingest/empresas/route.ts');

assert.deepEqual(slugsOf('Acme Ventas S.L.'), ['acmeventas', 'acme-ventas']); assert.deepEqual(slugsOf('Educación Única, S.A.'), ['educacionunica', 'educacion-unica']);
assert.deepEqual(slugsOf('Beta'), ['beta']); assert.deepEqual(slugsOf('Beta | Madrid'), ['beta']);
for (const bad of ['Empresa confidencial', 'InfoJobs', '', 'SL', 'Importante empresa del sector de la formación', 'Una empresa con un nombre demasiado largo']) assert.deepEqual(slugsOf(bad), [], bad);
console.log('PASS  nombres: sin forma jurídica ni tildes; ni tablones ni empresas ocultas');

const rows = Array.from({ length: 700 }, (_, i) => ({ company: `Empresa${i} Ventas`, source: 'apify-indeed', editorial_status: 'approved', raw: null }));
const week = Array.from({ length: 7 }, (_, d) => pick(rows, d * 86_400_000).empresas.map(e => e.slugs[0]));
assert.equal(new Set(week.flat()).size, 700, 'en una semana pasan todas'); assert.equal(week.flat().length, 700, 'y ninguna dos veces'); assert.ok(week.every(d => d.length > 60 && d.length <= MAX_PER_DAY)); assert.ok(dayOf('x') < 7);
const mixed = pick([{ company: 'Gamma', source: 'ats-lever', editorial_status: 'withdrawn', raw: { ats: 'lever', board: 'gamma' } }, { company: 'Gamma', source: 'ats-lever', editorial_status: 'draft', raw: { ats: 'lever', board: 'gamma' } }, { company: 'Mala', source: 'ats-lever', editorial_status: 'draft', raw: { ats: 'lever', board: '../x' } }, { company: 'Delta', source: 'apify-indeed', editorial_status: 'withdrawn', raw: null }]);
assert.deepEqual(mixed.portales, [{ ats: 'lever', slug: 'gamma', name: 'Gamma' }]); assert.equal(mixed.total, 0, 'una empresa sin ofertas aprobadas no se comprueba');
console.log('PASS  reparto semanal completo y portales que ya dieron ofertas, a diario');

let status = 200, asked = '';
globalThis.fetch = async input => { asked = decodeURIComponent(String(input)); return new Response(JSON.stringify(rows.slice(0, 3)), { status }); };
const call = async token => { const r = await GET(new Request('http://app.test/api/ingest/empresas', { headers: { authorization: `Bearer ${token}` } })); return { status: r.status, body: await r.json() }; };
assert.equal((await call('otra')).status, 401); assert.equal(asked, '', 'sin la clave no se lee nada');
let r = await call(process.env.INGEST_TOKEN); assert.equal(r.status, 200); assert.equal(r.body.total, 3); assert.match(asked, /select=company,source,editorial_status,raw&/);
status = 500; r = await call(process.env.INGEST_TOKEN); assert.equal(r.status, 503, 'un fallo de lectura no es «no hay empresas»');
console.log('PASS  la lista solo sale con la clave y un fallo se dice');
