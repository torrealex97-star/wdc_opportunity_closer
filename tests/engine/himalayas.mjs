#!/usr/bin/env node
// Cuota de Himalayas (2026-12-10). Medido desde el egreso del Worker con `/api/probe/himalayas`: el
// buscador (`/jobs/api/search`) contestó 429 en la PRIMERA petición de todas las rutas probadas, con
// `Retry-After` de horas y el cuerpo «Rate limit reached. Get a free API key…». La misma sonda midió dos
// rutas públicas que SÍ responden 200 desde el Worker: el feed (`/jobs/rss`) y el listado completo
// (`/jobs/api`, 20 fichas por página con `description` y `nextCursor`). Estos bloques fijan el orden:
//   1. una cuota agotada NO se reintenta y la fuente se mide con el LISTADO (da fichas del perfil),
//   2. si el listado también cae, se mide con el FEED (rescate intacto),
//   3. un 429 corto sí se reintenta (eso es ritmo, no cuota),
//   4. unos 429 cortos que no ceden también acaban en el listado (cobertura 100 %, no 29/30),
//   5. con clave, el `Authorization` va en la petición.
//
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/engine/himalayas.mjs
import assert from 'node:assert/strict';
import { __test as t } from '../../sites/engine/worker.js';
const calls = [];
let apiMode = 'ok';          // 'ok' | 'cuota' | 'corto' | 'corto-ok'
let listMode = 'ok';         // 'ok' | 'fail'
let apiAttempts = 0;
const JOB = (title, link, extra = {}) => ({
  title, companyName: 'Grupo Ejemplo', locationRestrictions: ['Mexico'], applicationLink: link,
  guid: link, pubDate: Math.floor(Date.now() / 1000) - 3600,
  description: `<p>Buscamos ${title.toLowerCase()} para agendar citas con clientes de habla hispana. Remoto.</p>`,
  ...extra,
});
const LIST = { jobs: [
  JOB('Ejecutivo comercial en esquema Home Office', 'https://himalayas.app/companies/acme/jobs/ejecutivo'),
  JOB('Network Engineer', 'https://himalayas.app/companies/acme/jobs/network', { locationRestrictions: ['Germany'] }),
], nextCursor: null };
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
  if (url.includes('/jobs/api/search')) {
    apiAttempts += 1;
    if (apiMode === 'cuota') return json({ ok: false, errors: 'Rate limit reached.' }, 429, { 'retry-after': '41908' });
    if (apiMode === 'corto') return json({ ok: false, errors: 'slow down' }, 429, { 'retry-after': '1' });
    if (apiMode === 'corto-ok' && apiAttempts === 1) return json({ ok: false, errors: 'slow down' }, 429, { 'retry-after': '1' });
    const term = new URL(url).searchParams.get('q');
    return json({ jobs: [{ id: `hm-${term}`, title: 'Closer de Ventas High-Ticket | 100% Remoto', companyName: 'Selection Book', locationRestrictions: 'Mexico', applicationLink: `https://himalayas.app/jobs/${term}` }] });
  }
  if (url.includes('/jobs/api')) {
    if (listMode === 'fail') return new Response('boom', { status: 500 });
    return json(LIST);
  }
  if (url.includes('/jobs/rss')) return new Response(RSS, { status: 200, headers: { 'content-type': 'application/rss+xml' } });
  return new Response('', { status: 404 });
};

const paso = (nombre, fn) => { fn(); console.log(`PASS  ${nombre}`); };
const apiCalls = () => calls.filter(c => c.url.includes('/jobs/api/search')).length;
const listCalls = () => calls.filter(c => c.url.includes('/jobs/api') && !c.url.includes('/jobs/api/search')).length;
const feedCalls = () => calls.filter(c => c.url.includes('/jobs/rss')).length;
const reset = (mode = 'ok', list = 'ok') => {
  t.resetSourceNotes(); t.resetExtractFiltered(); t.setHimalayasKey(null);
  apiMode = mode; listMode = list; apiAttempts = 0; calls.length = 0;
};

// 1) Cuota agotada: UNA petición al buscador, cero reintentos, y el LISTADO hace el trabajo.
reset('cuota');
const conCuota = await t.sourceHimalayas({ code: 'himalayas-closer', terms: true, termsPerRun: 4 });
paso('cuota agotada: una sola petición al buscador (Retry-After de horas no se reintenta)', () => {
  assert.equal(apiCalls(), 1, `el 429 de 41.908 s se insistió ${apiCalls()} veces`);
});
paso('cuota agotada: se mide con el listado público, que sí trae fichas del perfil', () => {
  assert.ok(listCalls() >= 1, 'sin listado no hay medición');
  assert.equal(feedCalls(), 0, 'el feed solo entra si el listado no trae nada');
  assert.ok(conCuota.length >= 1, 'la ficha del perfil entra');
  assert.ok(conCuota.some(o => o.payload.raw?.ruta === 'listado'), 'la fila dice que vino del listado');
  assert.ok(/listado público/i.test(t.noteOf('himalayas-closer') ?? ''), `la nota declara la ruta: ${t.noteOf('himalayas-closer')}`);
  assert.ok(/41908/.test(t.noteOf('himalayas-closer') ?? ''), 'y el Retry-After que pidió el proveedor');
  assert.ok(!conCuota.some(o => /Network Engineer/.test(o.payload.title)), 'lo que no es del perfil no entra');
});

// 2) Si el listado también cae, el FEED sigue midiendo (rescate intacto).
reset('cuota', 'fail');
const conFeed = await t.sourceHimalayas({ code: 'himalayas-closer', terms: true, termsPerRun: 1 });
paso('listado caído: se mide con el feed público y se declara', () => {
  assert.ok(feedCalls() >= 1, 'sin feed la fuente quedaría sin medir');
  assert.ok(conFeed.length >= 1, 'el setter del feed entra al perfil');
  assert.ok(conFeed.some(o => o.payload.raw?.ruta === 'rss'), 'la fila dice que vino por el feed');
  assert.ok(/feed público/i.test(t.noteOf('himalayas-closer') ?? ''), 'la nota declara el feed');
});

// 3) 429 corto: eso es ritmo, no cuota; se reintenta y no se toca ninguna ruta de rescate.
reset('corto-ok');
const conRitmo = await t.sourceHimalayas({ code: 'himalayas-closer', terms: true, termsPerRun: 1 });
paso('429 corto: se reintenta y la medición sale del buscador (sin listado ni feed)', () => {
  assert.equal(apiCalls(), 2, 'un reintento tras el 429 corto');
  assert.equal(listCalls(), 0, 'el listado no se usa si el buscador responde');
  assert.equal(feedCalls(), 0, 'el feed tampoco');
  assert.ok(conRitmo.length >= 1);
  assert.ok(!/listado|feed/i.test(t.noteOf('himalayas-closer') ?? ''), 'sin nota de rescate');
});

// 4) 429 cortos que NO ceden: el buscador no trae nada, pero la fuente se mide (cobertura 100 %).
reset('corto');
const conRitmoDuro = await t.sourceHimalayas({ code: 'himalayas-closer', terms: true, termsPerRun: 1 });
paso('429 corto sin ceder: la fuente se mide con el listado y no se queda sin medir', () => {
  assert.ok(apiAttempts >= 2, `el 429 corto se reintenta (${apiAttempts} peticiones)`);
  assert.ok(listCalls() >= 1, 'sin rescate la fuente quedaría sin medir');
  assert.ok(conRitmoDuro.length >= 1, 'el listado aporta filas del perfil');
  const nota = t.noteOf('himalayas-closer') ?? '';
  assert.ok(/listado público/i.test(nota), `la nota declara la ruta: ${nota}`);
  assert.ok(/ritmo/i.test(nota), 'y que fue ritmo, no cuota de horas');
});

// 5) Con clave, el Authorization viaja en cada petición al buscador (la cuota del API depende de ella).
reset('ok');
t.setHimalayasKey('clave-de-prueba');
await t.sourceHimalayas({ code: 'himalayas-closer', terms: true, termsPerRun: 2 });
paso('clave: `Authorization: Bearer` en las peticiones al API', () => {
  const api = calls.filter(c => c.url.includes('/jobs/api/search'));
  assert.ok(api.length >= 1);
  assert.ok(api.every(c => c.auth === 'Bearer clave-de-prueba'), 'todas llevan la clave');
});
t.setHimalayasKey(null);

console.log('\n5 bloques OK');
