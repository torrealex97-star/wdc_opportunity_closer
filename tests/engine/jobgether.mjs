// El cuerpo de Jobgether: su API no publica descripción, así que el texto se extrae del HTML de la ficha
// (la pinta el cliente y va escapado dentro de un JSON) y se guarda en `raw.description`, que es lo único
// que leen el gate de idioma (`spanishBodyGate`) y la huella de contenido. Sin la marca `hashBody`, una
// ficha que entra sin cuerpo y vuelve con cuerpo da la misma huella y `ingestStep` la declara `duplicado`:
// el cuerpo pedido no se re-evalúa nunca. Las dos piezas eran maquinaria nueva sin prueba propia.
//
// Lo que fija esta prueba, con el HTML REAL de una ficha (recortado: 3,5 KB de la página de oferta del
// 2026-12-08 y 2,2 KB de su cabecera para el caso «sin cuerpo»):
//   · `jobgetherDescription` saca el bloque de texto español de la página (1.532 caracteres) y descarta el
//     chrome (`ld+json`, rutas de assets) que también va entre comillas;
//   · una página sin ficha (solo cabecera y chrome) devuelve '' y `sourceJobgether` lo deja escrito en su
//     nota de fuente («1 pedidas, 0 con cuerpo; primer fallo: sin cuerpo extraíble»), sin tumbar la pasada;
//   · el cuerpo extraído es el que el GATE acepta: `descriptionOf` lo ve y `spanishBodyGate` lo aprueba;
//   · `hashBody` cambia la huella al aparecer el cuerpo (y sin la marca no cambia): con la marca, la ficha
//     que vuelve con cuerpo es `nuevo` para `ingestStep`, sin ella queda `duplicado`.
// Sin red ni D1: `fetch` simulado y funciones puras.
// Uso: node --experimental-strip-types tests/engine/jobgether.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const stage = join(mkdtempSync(join(tmpdir(), 'wdc-jobgether-')), 'worker.mjs');
copyFileSync(fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url)), stage);
const mod = await import(pathToFileURL(stage).href);
const t = mod.__test;
const shape = mod.__testShape; // `ingestStep` vive aquí (lo comparte `tests/engine/ingeststep.mjs`)

// --- HTML real recortado (jobgether.com/offer/6b1822cb…, 2026-12-08) -------------------------------
// `String.raw` a propósito: el JSON de la página lleva las secuencias `\n` y `\"` LITERALES, y con una
// plantilla normal se convertirían en saltos de línea y comillas y el extractor no vería nada.
const HTML_CON_CUERPO = String.raw`.com/astro/fonts/roboto/v30/KFOmCnqEu92Fr1Mu4mxK.woff2" as="font" type="font/woff2" crossorigin><script type="module" src="https://jobgether.com/_astro/default.astro_astro_type_script_index_0_lang.BOi3lwBR.js"></script><script type="application/ld+json">{"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Remote jobs","item":"https://jobgether.com/remote-jobs"},{"@type":"ListItem","position":2,"name":"¡Buscamos Teleoperadores! Tú Eliges El Horario, Nosotros Te Damos La Oportunidad.","item":"https://jobgether.com/offer/6b1822cb0665d8902635eddf-buscamos-teleoperadores-tu-eliges-el-horario-nosotros-te-damos-la-oportunidad."}]}</script><script type="application/ld+json">{"@context":"https://schema.org","@type":"JobPosting","title":"¡Buscamos Teleoperadores! Tú Eliges El Horario, Nosotros Te Damos La Oportunidad.","description":"<p>This is a fully remote job, the offer is available from: Anywhere</p> <p>🚀 <strong>¡TRABAJA DESDE CASA CON PARTNER SERVICE!</strong> 🏡🦉</p>\n<p>📢 <strong>CAMPAÑA: UPGRADE FIJA – CLARO</strong></p>\n<p>💻 <strong>MODALIDAD: 100% REMOTO</strong></p>\n<p>🔥 <strong>¡NUEVO INGRESO! INICIAMOS CAPACITACIONES ESTE VIERNES 11</strong></p>\n<p>🎓 <strong>¡CAPACITACIONES PAGADAS!</strong></p>\n<p>¡Aprende, desarrolla tus habilidades y comienza a generar ingresos desde la comodidad de tu hogar!</p>\n<p>🎯 <strong>¿CUÁL SERÁ TU FUNCIÓN?</strong></p>\n<p>Contactar a clientes actuales de Claro Hogar para ofrecerles mejores planes, promociones y beneficios en sus servicios de internet, cable y telefonía, brindándoles alternativas que se adapten a sus necesidades.</p>\n<p>⏰ <strong>¡ELIGE EL HORARIO QUE MEJOR SE ADAPTE A TI!</strong></p>\n<p>🔹 <strong>FULL TIME:</strong> 9:00 a. m. a 6:00 p. m.</p>\n<p>💰 Sueldo fijo: <strong>S/ 1,230</strong></p>\n<p>🔹 <strong>MINI FULL:</strong> ¡Elige tu horario!</p>\n<ul>\n<li>9:00 a. m. a 3:00 p. m.</li>\n<li>10:00 a. m. a 4:00 p. m.</li>\n<li>11:00 a. m. a 5:00 p. m.</li>\n<li>12:00 p. m. a 6:00 p. m.</li>\n<li>1:00 p. m. a 7:00 p. m.</li>\n<li>2:00 p. m. a 8:00 p. m.</li>\n</ul>\n<p>💰 Sueldo fijo: <strong>S/ 922.50</strong></p>\n<p>🎉 <strong>¡DESCANSO FIJO TODOS LOS DOMINGOS!</strong></p>\n<p>🌟 <strong>¿QUÉ TE OFRECEMOS?</strong></p>\n<ul>\n<li>🎓 Capacitaciones pagadas.</li>\n<li>💸 Buenas comisiones.</li>\n<li>🎁 Bonos e incentivos.</li>\n<li>📈 Línea de carrera y oportunidades de crecimiento.</li>\n<li>🏡 Trabajo 100% remoto.</li>\n</ul>\n<p>📌 <strong>IMPORTANTE:</strong></p>\n<p>Contar con disponibilidad obligatoria para las capacitaciones de <strong>9:00 a. m. a 5:00 p. m.</strong> ¡Sí o sí!</p>\n<p>🧡 <strong>¡NO DEJES PASAR ESTA OPORTUNIDAD!</strong></p>\n<p>Elige tu horario, trabaja desde casa y crece profesionalmente con <strong>PARTNER SERVICE</strong>.</p>\n<p>📩 ¡POSTULA AHORA! 🦉💚</p>\n#LI-Onsite\n<h3>Requisitos</h3>\n<h4>Estudios</h4>\nEducación Secundaria\nNone\n<p>This offer from \"BH Partner S.A.C.\" has been enriched by <a title=\"Find ideal remote jobs at Jobgether\" href=\"/\">Jobgether.com</a> and got a 0% flex score.</p>","identifier":{"@type":"PropertyValue","name":"BH Partner S.A.C.","value":"6b1822cb0665d8902635eddf"},"hiringOrganization":{"@type":"Organization","name":"BH Partner S.A.C.","sameAs":"https://partner.pe/","logo":"https://cdn-s3.jobgether.com/6a7f9ba3ae6a8477c01d1e65/profile.webp"},"datePosted":"2026-12-08T15:31:23.567Z","employmentType":["FULL_TIME"],"jobLocationType":"TELECOMMUTE","applicantLocat`;

// La cabecera de la MISMA página, sin la ficha: chrome y metadatos, cero descripción.
const HTML_SIN_CUERPO = String.raw`<!DOCTYPE html><html lang="en" class="scroll-smooth"> <head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>¡Buscamos Teleoperadores! Tú Eliges El Horario, Nosotros Te Damos La Oportunidad. at BH Partner S.A.C.</title><link rel="canonical" href="https://jobgether.com/offer/6b1822cb0665d8902635eddf-buscamos-teleoperadores-tu-eliges-el-horario-nosotros-te-damos-la-oportunidad."><meta name="description" content="BH Partner S.A.C. is hiring a remote ¡Buscamos Teleoperadores! Tú Eliges El Horario, Nosotros Te Damos La Oportunidad.. Find out what is required and apply for this job on Jobgether."><meta name="image" content="https://jobgether.com/astro/images/1200x630-p-500.webp"><meta property="og:type" content="website"><meta property="og:title" content="¡Buscamos Teleoperadores! Tú Eliges El Horario, Nosotros Te Damos La Oportunidad. at BH Partner S.A.C."><meta property="og:description" content="BH Partner S.A.C. is hiring a remote ¡Buscamos Teleoperadores! Tú Eliges El Horario, Nosotros Te Damos La Oportunidad.. Find out what is required and apply for this job on Jobgether."><meta property="og:image" content="https://jobgether.com/astro/images/1200x630-p-500.webp"><meta property="og:url" content="https://jobgether.com/offer/6b1822cb0665d8902635eddf-buscamos-teleoperadores-tu-eliges-el-horario-nosotros-te-damos-la-oportunidad."><meta name="twitter:title" content="¡Buscamos Teleoperadores! Tú Eliges El Horario, Nosotros Te Damos La Oportunidad. at BH Partner S.A.C."><meta name="twitter:description" content="BH Partner S.A.C. is hiring a remote ¡Buscamos Teleoperadores! Tú Eliges El Horario, Nosotros Te Damos La Oportunidad.. Find out what is required and apply for this job on Jobgether."><meta name="twitter:image" content="https://jobgether.com/astro/images/1200x630-p-500.webp"><link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"><link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png"><link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png"><link rel="manifest" href="/site.webmanifest"><link rel="mask-icon" href="/safari-pinned-tab.svg" color="#5bbad5"><meta name`;

const sha = obj => createHash('sha256').update(JSON.stringify(obj), 'utf8').digest('hex');
const lista = (id, url) => JSON.stringify({ jobs: [{
  id, title: 'Comercial telefónico', company: { name: 'Acme' },
  location: 'España', remote: true, postedAt: new Date().toISOString(), url,
}], pagination: { hasMore: false } });

// 1) El extractor saca el cuerpo español del HTML real y descarta el chrome.
{
  const body = t.jobgetherDescription(HTML_CON_CUERPO);
  assert.equal(body.length, 1532, 'extrae el bloque de texto de la ficha (1.532 caracteres), no el chrome');
  assert.match(body, /TRABAJA DESDE CASA/, 'es la descripción de la oferta');
  assert.match(body, /100% REMOTO/, 'y llega como texto, no como marcado');
  assert.doesNotMatch(body, /<p>|<strong>/, 'las etiquetas HTML se quedan fuera');
  assert.doesNotMatch(body, /ld\+json|_astro\//, 'y el chrome (JSON-LD, rutas de assets) también');
  assert.ok(t.spanishBodyGate(body), 'el gate de idioma la acepta: es cuerpo en español');
}

// 2) Una página sin ficha no inventa cuerpo: '' y la fuente lo deja escrito en su nota.
{
  assert.equal(t.jobgetherDescription(HTML_SIN_CUERPO), '', 'cabecera y chrome sin ficha: sin cuerpo');
  assert.equal(t.jobgetherDescription(''), '', 'sin HTML tampoco');

  const realFetch = globalThis.fetch;
  t.resetSourceNotes();
  try {
    globalThis.fetch = async url => new Response(String(url).includes('/astroapi/ai/jobs.json')
      ? lista('jg-1', 'https://jobgether.com/offer/jg-1')
      : HTML_SIN_CUERPO, { status: 200 });
    const rows = await t.sourceJobgether({ code: 'jobgether', termsList: ['comercial'], termsPerRun: 1, detailBudget: 1 });
    assert.equal(rows.length, 1, 'la ficha sin cuerpo NO se pierde: se entrega igual y el gate decide con lo que hay');
    assert.equal(rows[0].payload.raw.description, undefined, 'y no se inventa un cuerpo vacío');
    assert.match(t.noteOf('jobgether'), /1 pedidas, 0 con cuerpo/, 'la nota dice cuántos detalles se pidieron y cuántos trajeron cuerpo');
    assert.match(t.noteOf('jobgether'), /sin cuerpo extraíble \(2200 B\)/, 'y la causa, con el tamaño de la página recibida');
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 3) El cuerpo extraído es el que llega al gate y lo aprueba (misma ficha, ahora con su HTML real).
{
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async url => new Response(String(url).includes('/astroapi/ai/jobs.json')
      ? lista('jg-2', 'https://jobgether.com/offer/jg-2')
      : HTML_CON_CUERPO, { status: 200 });
    const rows = await t.sourceJobgether({ code: 'jobgether', termsList: ['comercial'], termsPerRun: 1, detailBudget: 1 });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].payload.raw.description.length, 1532, 'el cuerpo queda en `raw.description`');
    assert.equal(t.descriptionOf(rows[0].payload), rows[0].payload.raw.description, 'y `descriptionOf` lo ve (una sola copia, la que lee el gate)');
    assert.ok(t.spanishBodyGate(t.descriptionOf(rows[0].payload)), 'con cuerpo el gate aprueba: la ficha puede contar como cualificada');
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 4) `hashBody`: la huella distingue «sin cuerpo» de «con cuerpo», para que la ficha se re-evalúe.
{
  const sinCuerpo = { title: 'Comercial', company: 'Acme', url: 'https://x/oferta', raw: { id: 1 } };
  const conCuerpo = { ...sinCuerpo, raw: { ...sinCuerpo.raw, description: t.jobgetherDescription(HTML_CON_CUERPO) } };
  const conMarca = { code: 'jobgether', hashBody: true };
  const sinMarca = { code: 'otra-fuente' };

  assert.notEqual(sha(t.contentHashPayload(conMarca, sinCuerpo)), sha(t.contentHashPayload(conMarca, conCuerpo)),
    'con `hashBody`, la huella cambia al aparecer el cuerpo');
  assert.equal(sha(t.contentHashPayload(sinMarca, sinCuerpo)), sha(t.contentHashPayload(sinMarca, conCuerpo)),
    'sin `hashBody` la huella NO cambia: así se comportan las fuentes cuyo API ya trae la descripción');

  // El efecto que importa: la ficha conocida SIN cuerpo, que vuelve CON cuerpo, no puede quedar duplicada.
  const captured = '2026-12-08T06:00:00Z';
  const fresca = Date.parse(captured) + 8 * 86400000;
  // La misma ficha, ya conocida SIN cuerpo, en cada uno de los dos mundos: con la marca y sin ella.
  const conocidaConMarca = new Map([[`jg-1|${sha(t.contentHashPayload(conMarca, sinCuerpo))}`, fresca]]);
  const conocidaSinMarca = new Map([[`jg-1|${sha(t.contentHashPayload(sinMarca, sinCuerpo))}`, fresca]]);
  assert.equal(shape.ingestStep(conCuerpo, 'jg-1', sha(t.contentHashPayload(conMarca, conCuerpo)), conocidaConMarca, captured), 'nuevo',
    'con `hashBody` la ficha que estrena cuerpo se re-evalúa (alta), no se da por duplicada');
  assert.equal(shape.ingestStep(conCuerpo, 'jg-1', sha(t.contentHashPayload(sinMarca, conCuerpo)), conocidaSinMarca, captured), 'duplicado',
    'sin la marca, el cuerpo nuevo se perdería como duplicado: es el fallo que la marca corrige');
}

// 5) El presupuesto de detalle no se gasta dos veces en la misma ficha: `knownBodies` (las que ya tienen
//    cuerpo guardado en `raw_items`) hace que los 8 detalles vayan a fichas NUEVAS. Sin esto, el listado
//    nunca trae `description`, el filtro del extractor es siempre cierto y cada pasada pide el mismo
//    puñado de fichas: las demás se quedan sin cuerpo y sin poder cualificar (8 cualificadas por pasada,
//    medido el 2026-12-08).
{
  const realFetch = globalThis.fetch;
  const pedidas = [];
  try {
    globalThis.fetch = async url => {
      const u = String(url);
      if (u.includes('/astroapi/ai/jobs.json')) {
        return new Response(JSON.stringify({ jobs: [
          { id: 'jg-viejo', title: 'Comercial telefónico', company: { name: 'Acme' }, location: 'España',
            postedAt: '2026-12-08T10:00:00Z', url: 'https://jobgether.com/offer/jg-viejo' },
          { id: 'jg-nuevo', title: 'Asesor comercial', company: { name: 'Beta' }, location: 'España',
            postedAt: '2026-12-08T12:00:00Z', url: 'https://jobgether.com/offer/jg-nuevo' },
        ], pagination: { hasMore: false } }), { status: 200 });
      }
      pedidas.push(u);
      return new Response(HTML_CON_CUERPO, { status: 200 });
    };
    // La MÁS RECIENTE (`jg-nuevo`) ya tiene cuerpo guardado: el detalle tiene que ir a `jg-viejo`.
    const rows = await t.sourceJobgether({ code: 'jobgether', termsList: ['comercial'], termsPerRun: 1, detailBudget: 1,
      knownBodies: new Set(['jg-nuevo']) });
    assert.equal(pedidas.length, 1, 'se pide UN detalle (el presupuesto es 1) y no dos');
    assert.match(pedidas[0], /jg-viejo/, 'y va a la ficha que aún no tiene cuerpo, no a la más reciente');
    assert.equal(rows.find(r => r.external_id === 'jg-viejo').payload.raw.description.length, 1532, 'la ficha nueva se queda con su cuerpo');
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 6) El cuerpo que YA está guardado en `raw_items` viaja con la ficha de la pasada. Sin esto, el listado
//    (que nunca trae descripción) deja la ficha sin cuerpo aunque su texto esté en la base: el gate no
//    puede aprobarla y la fuente se queda a 0 cualificadas con el catálogo lleno (medido el 2026-12-10:
//    180 fichas aceptadas, 180 duplicadas, 0 cualificadas y 0 `idioma_ok` en `run-59991433`).
{
  const realFetch = globalThis.fetch;
  const CUERPO = 'Buscamos asesor comercial en español para agendar citas con clientes. Trabajo remoto desde Latinoamérica, sueldo fijo y comisiones.';
  try {
    globalThis.fetch = async url => new Response(String(url).includes('/astroapi/ai/jobs.json')
      ? lista('jg-conocido', 'https://jobgether.com/offer/jg-conocido')
      : '', { status: 200 });
    const rows = await t.sourceJobgether({ code: 'jobgether', termsList: ['comercial'], termsPerRun: 1, detailBudget: 0,
      knownBodyText: new Map([['jg-conocido', CUERPO]]) });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].payload.raw.description, CUERPO, 'el cuerpo guardado viaja con la ficha de la pasada');
    assert.equal(t.descriptionOf(rows[0].payload), CUERPO, 'y es el que lee el gate');
    assert.ok(t.spanishBodyGate(CUERPO, false, rows[0].payload.title).ok, 'con él, la ficha cuenta como española');
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 7) La ruta del listado: `/api/v1/jobs` está detrás del reto de Cloudflare (HTTP 403 «Just a moment...»
//    el 2026-12-17, desde el Worker y desde fuera); `/astroapi/ai/jobs.json` es el mismo manejador según
//    su llms.txt y responde 200. El conector tiene que pedir ese alias.
{
  const realFetch = globalThis.fetch;
  const pedidas = [];
  try {
    globalThis.fetch = async url => {
      pedidas.push(String(url));
      return new Response(String(url).includes('/astroapi/ai/jobs.json')
        ? lista('jg-alias', 'https://jobgether.com/offer/jg-alias') : '', { status: 200 });
    };
    await t.sourceJobgether({ code: 'jobgether', termsList: ['comercial'], termsPerRun: 1, detailBudget: 0 });
    assert.match(pedidas[0], /^https:\/\/jobgether\.com\/astroapi\/ai\/jobs\.json\?keyword=comercial/, 'el listado va por el alias que responde 200');
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 8) El 403 de Cloudflare se reintenta UNA sola vez por pasada (lo que declara el +1 de `fetchCost`):
//    si el reto sigue, los términos caen con su causa y no se gasta una petición extra por término.
{
  const realFetch = globalThis.fetch;
  const realSetTimeout = globalThis.setTimeout;
  const pedidas = [];
  try {
    globalThis.setTimeout = fn => { fn(); return 0; };
    globalThis.fetch = async url => {
      pedidas.push(String(url));
      return new Response('Just a moment...', { status: 403 });
    };
    await assert.rejects(
      t.sourceJobgether({ code: 'jobgether', termsList: ['comercial', 'setter'], termsPerRun: 2, detailBudget: 0 }),
      /ningún término respondió.*HTTP 403/,
      'si el 403 sigue, la fuente se declara caída con su causa, nunca como un cero',
    );
    assert.equal(pedidas.length, 3, '2 términos × 1 petición + 1 reintento del 403 en toda la pasada');
    const declarado = t.fetchCost({ kind: 'jobgether', termsPerRun: 2, detailBudget: 0 });
    assert.ok(pedidas.length <= declarado, `lo gastado (${pedidas.length}) no supera lo declarado (${declarado})`);
  } finally {
    globalThis.fetch = realFetch;
    globalThis.setTimeout = realSetTimeout;
  }
}

console.log('jobgether: 8 bloques OK (cuerpo real, sin cuerpo, gate, hashBody, presupuesto sin repetir ficha, cuerpo guardado que viaja, ruta del listado y un solo reintento del 403)');
