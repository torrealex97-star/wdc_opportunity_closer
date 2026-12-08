// El umbral del propietario, comprobado de verdad: «más de un 80 % de las fuentes gratuitas dando
// ofertas, siempre». Hasta hoy el número se leía a mano en `/api/funnel`; este fichero lo convierte en
// una comprobación que **falla** (exit 1) si baja del umbral, y que corre en el mismo sitio que el resto
// de tests del motor.
//
// Qué mide, y con qué denominador:
//   · `declaradas` = `FREE_SOURCES.length` del propio worker (hoy 30). Es el denominador que pide el
//     propietario: una fuente caída o sin medir NO sale del denominador, así que un 429 no maquilla el %.
//   · `dando` = fuentes gratuitas con `cualificadas > 0` en la última pasada medida.
//   · `pct` = dando / declaradas. El borde es estricto: **80,0 % no cumple**, hay que superarlo.
//
// Dos modos:
//   · por defecto, dato REAL: lee `/api/funnel` del motor desplegado (público, sin clave).
//   · `--fixture=<fichero.json>`: mismo cálculo sobre un embudo guardado. Sirve para demostrar el rojo
//     sin tocar producción (`{"totales":{"fuentes_gratis":{"total":30,"dando":20}}}`).
//
// Uso: node tests/engine/umbral_gratis.mjs [--fixture=/tmp/funnel.json]

import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const workerSource = readFileSync(workerPath, 'utf8');
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-umbral-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const t = (await import(pathToFileURL(stage).href)).__test;

const OBJETIVO = 80;
const FUNNEL = process.env.WDC_FUNNEL_URL || process.env.ENGINE_URL
  || (workerSource.match(/const ENGINE_URL_DEFAULT = '([^']+)'/) || [])[1]
  || 'https://closer-engine.women-digital-closers.workers.dev';

// La misma cuenta que hace el chequeo, en un solo sitio: la usan los bloques sintéticos y el dato real.
function medida({ declaradas, dando }) {
  const pct = declaradas ? Math.round((1000 * dando) / declaradas) / 10 : null;
  return { declaradas, dando, pct, cumple: pct !== null && pct > OBJETIVO };
}

function exigir(etiqueta, dato) {
  assert.ok(dato.declaradas > 0, `${etiqueta}: no hay fuentes gratuitas declaradas`);
  assert.ok(
    dato.cumple,
    `${etiqueta}: ${dato.dando} de ${dato.declaradas} gratuitas dando ofertas (${dato.pct} %) — NO supera el ${OBJETIVO} %`,
  );
  console.log(`PASS  ${etiqueta}: ${dato.dando}/${dato.declaradas} = ${dato.pct} % > ${OBJETIVO} %`);
}

// 1) El catálogo gratuito se declara en el worker: sin eso, el denominador sería inventado.
assert.ok(Array.isArray(t.FREE_SOURCES) && t.FREE_SOURCES.length > 0, 'el worker declara sus fuentes gratuitas');
const declaradasWorker = t.FREE_SOURCES.length;
console.log(`      catálogo gratuito declarado en el worker: ${declaradasWorker} fuentes`);

// 2) Los bordes, con la misma función. Si el umbral se aflojara (>= en vez de >), esto se pone rojo.
assert.equal(medida({ declaradas: 30, dando: 30 }).cumple, true, '30/30 = 100 % cumple');
assert.equal(medida({ declaradas: 30, dando: 27 }).cumple, true, '27/30 = 90 % cumple');
assert.equal(medida({ declaradas: 30, dando: 25 }).cumple, true, '25/30 = 83,3 % cumple');
assert.equal(medida({ declaradas: 30, dando: 24 }).cumple, false, '24/30 = 80,0 % NO cumple: el borde es estricto');
assert.equal(medida({ declaradas: 30, dando: 20 }).cumple, false, '20/30 = 66,7 % no cumple');
assert.equal(medida({ declaradas: 10, dando: 2 }).cumple, false, '2/10 = 20 % no cumple');
assert.equal(medida({ declaradas: 30, dando: 27 }).pct, 90, 'el porcentaje se redondea a un decimal');
console.log('PASS  bordes del umbral: 100 %, 90 %, 83,3 % pasan; 80,0 %, 66,7 % y 20 % fallan');

// 3) Y el motor cuenta lo mismo cuando le llegan las filas de la pasada (no hay dos varas).
{
  const filas = (dando, total = declaradasWorker) => Array.from({ length: total }, (_, i) => ({
    code: t.FREE_SOURCES[i].code, status: 'completed', cualificadas: i < dando ? 3 : 0,
  }));
  const alto = t.freeSourcesTally(filas(27));
  assert.equal(alto.dando, 27); assert.equal(alto.total, declaradasWorker);
  assert.equal(alto.cumple, true, '27/30 dan: el motor también lo aprueba');
  const bajo = t.freeSourcesTally(filas(20));
  assert.equal(bajo.cumple, false, '20/30 dan: el motor lo suspende');
  assert.ok(/no supera el 80 %/.test(String(bajo.warning)), 'y lo dice con su número');
  // Cobertura corta: 2 de 30 medidas no pueden publicar 100 %.
  const corto = t.freeSourcesTally(filas(2).slice(0, 2));
  assert.equal(corto.cumple, null, 'sin cobertura no hay veredicto');
  console.log('PASS  el motor y el chequeo usan la misma cuenta (incluido el «sin veredicto» sin cobertura)');
}

// 4) El dato REAL (o el fixture que se le pase).
const arg = process.argv.find(a => a.startsWith('--fixture='));
let funnel = null;
if (arg) {
  const path = arg.slice('--fixture='.length);
  funnel = JSON.parse(readFileSync(path, 'utf8'));
  console.log(`      fixture: ${path}`);
} else {
  const url = `${FUNNEL.replace(/\/$/, '')}/api/funnel?cb=${Date.now()}`;
  let lastError = null;
  for (let attempt = 1; attempt <= 3 && !funnel; attempt++) {
    try {
      const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      funnel = await response.json();
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise(r => setTimeout(r, 2000 * attempt));
    }
  }
  assert.ok(funnel, `no se pudo leer el embudo real en ${url}: ${String(lastError?.message || lastError)}`);
}

const gratis = funnel?.totales?.fuentes_gratis;
assert.ok(gratis && typeof gratis === 'object', 'el embudo publica `totales.fuentes_gratis`');
const declaradas = Number(gratis.total);
const dando = Number(gratis.dando);
assert.equal(declaradas, declaradasWorker,
  `el embudo mide ${declaradas} gratuitas y el worker declara ${declaradasWorker}: el denominador no coincide`);
exigir('gratuitas dando ofertas (denominador: todas las declaradas)', medida({ declaradas, dando }));

// 5) Coherencia con el veredicto del propio embudo: si el motor dice que no cumple, no puede pasar aquí.
if (gratis.cumple_80 === false) assert.fail(`el embudo declara cumple_80=false (${dando}/${declaradas})`);
const pasada = funnel?.totales?.medicion || {};
console.log(`      pasada medida: ${pasada.run_id || '—'} · ${pasada.created_at || '—'} · medidas ${gratis.medidas}/${declaradas} · ceros: ${(gratis.ceros || []).join(', ') || 'ninguno'}`);
