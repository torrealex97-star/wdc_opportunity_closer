// RemotoJOB: el feed general es técnico en inglés; la búsqueda por término de su WordPress
// (`/feed/?s=`) trae ofertas comerciales en español con cuerpo. Lo que se fija: una petición por
// término, dedupe por enlace entre términos, descarte de rol contado, una caída no tumba las demás
// y el coste declarado es el de los tres términos.
// Uso: node --experimental-strip-types tests/engine/remotojob.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const stage = join(mkdtempSync(join(tmpdir(), 'wdc-remotojob-')), 'worker.mjs');
copyFileSync(fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url)), stage);
const worker = await import(pathToFileURL(stage).href);
const { sourceRemotojob, SOURCES, fetchCost, filteredOf, resetExtractFiltered, countQualified, REMOTOJOB_TERMS_ES } = worker.__test;

// Fixture recortado de los feeds reales del 2026-12-18 (`/feed/?s=ventas`, `?s=comercial`, `?s=closer`).
const item = ({ title, link, body, date = new Date(Date.now() - 86400000).toUTCString() }) => `<item>
  <title>${title}</title>
  <link>${link}</link>
  <pubDate>${date}</pubDate>
  <description><![CDATA[${body.slice(0, 120)}]]></description>
  <content:encoded><![CDATA[${body}]]></content:encoded>
</item>`;
const feed = items => `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>RemotoJOB</title>${items.join('')}</channel></rss>`;

const AE = item({
  title: 'ES &#8211; Account Executive',
  link: 'https://remotojob.com/oferta/es-account-executive-jobandtalent/',
  body: '<p>Buscamos un/a Account Executive orientado/a a resultados para impulsar nuestro negocio en toda España. Con un salario base competitivo y comisiones, este puesto comercial busca clientes nuevos.</p>',
});
const GTM = item({
  title: 'Founding GTM Lead / Head of Revenue',
  link: 'https://remotojob.com/oferta/founding-gtm-lead-head-of-revenue/',
  body: '<p>Buscamos un líder de ventas para nuestro equipo comercial. Experiencia en ventas B2B, clientes y crecimiento en España.</p>',
});
const PARTNER = item({
  title: 'Partner Account Manager (Europe)',
  link: 'https://remotojob.com/oferta/partner-account-manager-europe-rewind/',
  body: '<p>Buscamos un Account Manager para gestionar clientes y ventas en Europa. Salario y comisiones según experiencia.</p>',
});
const NOISE = item({
  title: 'Analista Contable (Reemplazo)',
  link: 'https://remotojob.com/oferta/analista-contable-reemplazo-cabify/',
  body: '<p>¿POR QUÉ CABIFY? En Cabify creemos que una nueva forma de movilidad urbana es posible: más accesible, eficiente y ética.</p>',
});

const realFetch = globalThis.fetch;
const respond = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'application/rss+xml' } });

try {
  // 1) Una petición por término, dedupe entre términos y ruido contado.
  {
    const urls = [];
    globalThis.fetch = async url => {
      urls.push(String(url));
      if (urls.length === 1) return respond(feed([AE, NOISE]));
      if (urls.length === 2) return respond(feed([AE, GTM]));
      return respond(feed([PARTNER]));
    };
    resetExtractFiltered();
    const rows = await sourceRemotojob({ code: 'remotojob', terms: true, termsPerRun: 3, termsList: REMOTOJOB_TERMS_ES });
    assert.equal(urls.length, 3, 'una petición por término');
    for (const url of urls) assert.match(url, /^https:\/\/remotojob\.com\/feed\/\?s=/);
    assert.equal(new Set(rows.map(r => r.external_id)).size, rows.length, 'sin duplicados entre términos');
    assert.equal(rows.length, 3, 'entran las tres ofertas comerciales');
    assert.ok(!rows.some(r => /Analista Contable/.test(r.payload.title)), 'el ruido de otro oficio no entra');
    assert.ok(filteredOf('remotojob') >= 1, 'el ruido se cuenta, no se esconde');
    assert.equal(countQualified(rows), 3, 'las tres pasan los gates reales de rol, idioma y frescura');
    assert.equal(rows[0].payload.raw.search_term, 'ventas', 'se declara con qué término se pidió');
  }

  // 2) Un término que falla no tumba la fuente; si fallan todos, se declara caída con el motivo.
  {
    let n = 0;
    globalThis.fetch = async () => { n++; return n === 1 ? respond('error', 500) : respond(feed([AE])); };
    assert.ok((await sourceRemotojob({ code: 'remotojob', terms: true, termsPerRun: 3, termsList: REMOTOJOB_TERMS_ES })).length > 0,
      'lo bueno de los otros términos se conserva');
    globalThis.fetch = async () => respond('error', 500);
    await assert.rejects(() => sourceRemotojob({ code: 'remotojob', terms: true, termsPerRun: 3, termsList: REMOTOJOB_TERMS_ES }),
      /ningún término respondió/);
  }
} finally {
  globalThis.fetch = realFetch;
}

// 3) Declarada en el motor con su vocabulario y coste honesto: 3 términos = 3 peticiones.
const source = SOURCES.find(s => s.code === 'remotojob');
assert.ok(source, 'remotojob está en SOURCES');
assert.equal(source.kind, 'remotojob');
assert.deepEqual(source.termsList, ['ventas', 'comercial', 'closer']);
assert.equal(fetchCost(source), 3, 'tres términos = tres peticiones');

console.log('PASS  RemotoJOB: búsqueda por término, dedupe, ruido contado, caída solo si fallan todos y coste 3');
