#!/usr/bin/env node
// Cuota de Himalayas (2026-12-10). Medido desde el egreso del Worker con `/api/probe/himalayas`: el API
// contestó 429 en la PRIMERA petición de las cinco rutas probadas (directa, www, cacheEverything, sin UA
// y el feed) con `Retry-After: 41.908` (~11,6 h) y el cuerpo «Rate limit reached. Get a free API key…»;
// el feed público `/jobs/rss` respondió 200. Estos bloques fijan lo que el conector hace con eso:
//   1. una cuota agotada NO se reintenta (no se gastan peticiones contra una puerta cerrada),
//   2. se mide con el feed público y se declara la ruta,
//   3. un 429 corto sí se reintenta (eso es ritmo, no cuota),
//   4. con clave, el `Authorization` va en la petición.
//
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/engine/himalayas.mjs
import assert from 'node:assert/strict';
import { __test as t } from '../../sites/engine/worker.js';
const calls = [];
let apiMode = 'ok';          // 'ok' | 'cuota' | 'corto' | 'corto-ok'
let apiAttempts = 0;
const RSS = `<?xml version="1.0"?><rss><channel>
  <item><title><![CDATA[Appointment Setter]]></title><link>https://himalayas.app/companies/acme/jobs/setter</link>
    <pubDate>Thu, 10 Dec 2026 09:00:00 GMT</pubDate><category><![CDATA[Sales]]></category>
    <description><![CDATA[Buscamos appointment setter en español para agendar citas con clientes de habla hispana.]]></description></item>
  <item><title><![CDATA[Network Engineer]]></title><link>https://himalayas.app/companies/acme/jobs/network</link>
    <pubDate>Thu, 10 Dec 2026 08:00:00 GMT</pubDate><category><![CDATA[Network-Engineer]]></category>
    <description><![CDATA[Redes y sistemas.]]></description></item>
</channel></rss>`;

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  calls.push({ url, auth: init?.headers?.Authorization ?? null });
  if (url.includes('/jobs/rss')) return new Response(RSS, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  if (url.includes('himalayas.app/jobs/api/search')) {
    apiAttempts += 1;
    if (apiMode === 'cuota') return json({ ok: false, errors: 'Rate limit reached.' }, 429, { 'retry-after': '41908' });
    if (apiMode === 'corto') return json({ ok: false, errors: 'slow down' }, 429, { 'retry-after': '1' });
    if (apiMode === 'corto-ok' && apiAttempts === 1) return json({ ok: false, errors: 'slow down' }, 429, { 'retry-after': '1' });
    const term = new URL(url).searchParams.get('q');
    return json({ jobs: [{ id: `hm-${term}`, title: 'Closer de Ventas High-Ticket | 100% Remoto', companyName: 'Selection Book', locationRestrictions: 'Mexico', applicationLink: `https://himalayas.app/jobs/${term}` }] });
  }
  return new Response('', { status: 404 });
};

const paso = (nombre, fn) => { fn(); console.log(`PASS  ${nombre}`); };

// 1) Cuota agotada: UNA petición al API, cero reintentos, y el feed hace el trabajo.
t.resetSourceNotes();
t.resetExtractFiltered();
t.setHimalayasKey(null);
apiMode = 'cuota'; apiAttempts = 0; calls.length = 0;
const conCuota = await t.sourceHimalayas({ code: 'himalayas-closer', terms: true, termsPerRun: 4 });
paso('cuota agotada: una sola petición al API (Retry-After de horas no se reintenta)', () => {
  const api = calls.filter(c => c.url.includes('/jobs/api/search'));
  assert.equal(api.length, 1, `el 429 de 41.908 s se insistió ${api.length} veces`);
});
paso('cuota agotada: se mide con el feed público y se declara la ruta', () => {
  assert.ok(calls.some(c => c.url.includes('/jobs/rss')), 'sin feed no hay medición');
  assert.ok(conCuota.length >= 1, 'el setter del feed entra al perfil');
  assert.ok(conCuota.some(o => o.payload.raw?.ruta === 'rss'), 'la fila dice que vino por el feed');
  const nota = t.noteOf('himalayas-closer') ?? '';
  assert.ok(/feed público/i.test(nota), `la nota de la pasada declara la ruta: ${nota}`);
  assert.ok(/41908/.test(nota), 'y el Retry-After que pidió el proveedor');
  assert.ok(!conCuota.some(o => /Network Engineer/.test(o.payload.title)), 'lo que no es del perfil no entra');
});

// 2) 429 corto: eso es ritmo, no cuota; se reintenta y no se toca el feed.
t.resetSourceNotes(); t.resetExtractFiltered();
apiMode = 'corto-ok'; apiAttempts = 0; calls.length = 0;
const conRitmo = await t.sourceHimalayas({ code: 'himalayas-closer', terms: true, termsPerRun: 1 });
paso('429 corto: se reintenta y la medición sale del API (sin feed)', () => {
  assert.equal(calls.filter(c => c.url.includes('/jobs/api/search')).length, 2, 'un reintento tras el 429 corto');
  assert.ok(!calls.some(c => c.url.includes('/jobs/rss')), 'el feed no se usa si el API responde');
  assert.ok(conRitmo.length >= 1);
  assert.ok(!/feed/i.test(t.noteOf('himalayas-closer') ?? ''), 'sin nota de rescate');
});

// 3) 429 cortos que NO ceden: el API no trae nada, pero la fuente se mide por el feed (cobertura 100 %).
// Este es el caso que dejaba la pasada en 29/30: antes el feed solo se pedía con cuota de horas.
t.resetSourceNotes(); t.resetExtractFiltered();
apiMode = 'corto'; apiAttempts = 0; calls.length = 0;
const conRitmoDuro = await t.sourceHimalayas({ code: 'himalayas-closer', terms: true, termsPerRun: 1 });
paso('429 corto sin ceder: la fuente se mide con el feed y no se queda sin medir', () => {
  assert.ok(apiAttempts >= 2, `el 429 corto se reintenta (${apiAttempts} peticiones)`);
  assert.ok(calls.some(c => c.url.includes('/jobs/rss')), 'sin feed la fuente quedaría sin medir');
  assert.ok(conRitmoDuro.length >= 1, 'el feed aporta filas del perfil');
  const nota = t.noteOf('himalayas-closer') ?? '';
  assert.ok(/feed público/i.test(nota), `la nota declara la ruta: ${nota}`);
  assert.ok(/ritmo/i.test(nota), 'y que fue ritmo, no cuota de horas');
});

// 4) Con clave, el Authorization viaja en cada petición (la cuota del API depende de ella).
t.resetSourceNotes(); t.resetExtractFiltered();
t.setHimalayasKey('clave-de-prueba');
apiMode = 'ok'; apiAttempts = 0; calls.length = 0;
await t.sourceHimalayas({ code: 'himalayas-closer', terms: true, termsPerRun: 2 });
paso('clave: `Authorization: Bearer` en las peticiones al API', () => {
  const api = calls.filter(c => c.url.includes('/jobs/api/search'));
  assert.ok(api.length >= 1);
  assert.ok(api.every(c => c.auth === 'Bearer clave-de-prueba'), 'todas llevan la clave');
});
t.setHimalayasKey(null);

console.log('\n4 bloques OK');
