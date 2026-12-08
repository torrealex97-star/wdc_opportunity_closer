// El cuerpo del anuncio es lo que el gate de idioma lee. Tres fuentes con señal en español estaban en
// cero (2026-12-07) porque el payload llegaba SIN cuerpo, no porque la oferta fuera inglesa:
//   · Greenhouse: el listado `/jobs` no incluye el contenido → se pide con `content=true`.
//   · Freelancer: la API devuelve `preview_description` y no se mapeaba (`descriptionOf` no la lee).
//   · SmartRecruiters: el detalle ya se mapeaba; su problema era el presupuesto (4 detalles), cubierto
//     en `smartrecruiters.mjs`.
//
// Lo que fija esta prueba: la petición de Greenhouse lleva `content=true` y el cuerpo llega a
// `descriptionOf`; el `preview_description` de Freelancer acaba en el payload que ven los gates.
// Sin red: `fetch` simulado.
// Uso: node --experimental-strip-types tests/engine/cuerpos.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../../', import.meta.url);
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-cuerpos-')), 'worker.mjs');
copyFileSync(fileURLToPath(new URL('sites/engine/worker.js', root)), stage);
const t = (await import(pathToFileURL(stage).href)).__test;

const realFetch = globalThis.fetch;
try {
  // 1) Greenhouse: el cuerpo se pide y se lee.
  {
    let pedida = '';
    globalThis.fetch = async url => {
      pedida = String(url);
      return new Response(JSON.stringify({ jobs: [{
        id: 1, title: 'Asesor comercial', location: { name: 'Madrid' },
        absolute_url: 'https://job-boards.greenhouse.io/cabify/jobs/1',
        updated_at: new Date().toISOString(),
        content: '&lt;p&gt;Buscamos asesor comercial para cerrar ventas con clientes en español.&lt;/p&gt;',
      }] }), { status: 200 });
    };
    const rows = await t.sourceGreenhouse({ code: 'ats-x', name: 'X · Greenhouse', slug: 'cabify' });
    assert.match(pedida, /content=true/, 'el listado se pide con el cuerpo incluido');
    assert.equal(rows.length, 1);
    assert.match(t.descriptionOf(rows[0].payload), /cerrar ventas/i, 'descriptionOf ve el cuerpo de Greenhouse');
  }

  // 2) Freelancer: `preview_description` es el cuerpo y antes se perdía.
  {
    globalThis.fetch = async () => new Response(JSON.stringify({ result: { projects: [{
      id: 40803298, title: 'Closer Remoto para Academia de DJs', seo_url: 'sales/Closer-Remoto',
      time_submitted: Math.floor(Date.now() / 1000), preview_description: 'Buscamos closer para cerrar ventas de cursos online en español.',
      location: { country: { name: 'España' } },
    }] } }), { status: 200 });
    const rows = await t.sourceFreelancer({ code: 'freelancer-closer', termsPerRun: 1 });
    assert.equal(rows.length, 1, 'el encargo en español entra');
    assert.match(t.descriptionOf(rows[0].payload), /cerrar ventas/i, 'descriptionOf ve el preview_description');
    assert.equal(rows[0].payload.raw.description, rows[0].payload.raw.preview_description, 'el cuerpo se mapea explícito');
  }

  // 3) Y con cuerpo, el gate puede aprobar: la misma oferta de Freelancer cuenta como cualificada.
  {
    globalThis.fetch = async () => new Response(JSON.stringify({ result: { projects: [{
      id: 40809999, title: 'Closer Remoto', seo_url: 'sales/Closer-Remoto-2',
      time_submitted: Math.floor(Date.now() / 1000),
      preview_description: 'Buscamos closer de ventas para cerrar demos con leads cualificados; comisiones por cierre y experiencia comercial.',
      location: { country: { name: 'España' } },
    }] } }), { status: 200 });
    const rows = await t.sourceFreelancer({ code: 'freelancer-closer', termsPerRun: 1 });
    assert.equal(t.countQualified(rows), 1, 'con cuerpo español la oferta pasa los gates');
  }
  // 4) Jobicy: su API SÍ trae `jobDescription` y el extractor no lo mapeaba, así que el gate nunca veía
  //    cuerpo y la fuente solo podía aprobar por título. Medido el 2026-12-08: 10 fichas, 0 con cuerpo.
  {
    globalThis.fetch = async () => new Response(JSON.stringify({ jobs: [{
      id: 778899, jobTitle: 'Comercial de ventas', companyName: 'Acme', jobGeo: 'Anywhere',
      url: 'https://jobicy.com/jobs/778899-comercial', pubDate: new Date().toISOString(),
      jobDescription: '<p>Buscamos comercial para cerrar ventas con clientes en español; experiencia en prospección.</p>',
      jobExcerpt: 'Buscamos comercial para cerrar ventas…',
    }] }), { status: 200 });
    const rows = await t.sourceJobicy({ code: 'jobicy-marketing' });
    assert.equal(rows.length, 1);
    assert.match(t.descriptionOf(rows[0].payload), /cerrar ventas/i, 'descriptionOf ve el jobDescription de Jobicy');
    assert.equal(rows[0].payload.raw.description, rows[0].payload.raw.jobDescription, 'el cuerpo se mapea explícito en raw.description');
    assert.ok(t.spanishBodyGate(t.descriptionOf(rows[0].payload)), 'y el gate lo acepta: es cuerpo en español');
  }
} finally {
  globalThis.fetch = realFetch;
}

console.log('cuerpos: 4 bloques OK');
