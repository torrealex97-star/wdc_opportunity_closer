// El umbral del propietario, comprobado de verdad: «más de un 80 % de las fuentes gratuitas dando
// ofertas, SIEMPRE». «Siempre» es la ventana de 7 días que manda la regla del repo («una fuente cuenta si
// dio al menos una oferta cualificada en los últimos 7 días»), no la última pasada: una pasada buena de
// hace una hora y otra mala de ayer no pueden turnarse para tapar el problema.
//
// Qué mide, y con qué denominador:
//   · `declaradas` = `FREE_SOURCES.length` del propio worker (hoy 31). Es el denominador que pide el
//     propietario: una fuente caída, sin dato o sin pasada en la ventana NO se omite: cuenta como no
//     cumplida y se nombra en `sin_dato`.
//   · `dando` = gratuitas con al menos una pasada `completed` y `cualificadas > 0` dentro de la ventana.
//   · `pct` = dando / declaradas. El borde es estricto: **80,0 % no cumple**, hay que superarlo.
//
// Tres modos:
//   · por defecto, dato REAL: lee `/api/funnel` del motor desplegado (público, sin clave).
//   · `--fixture=<fichero.json>`: mismo cálculo sobre un embudo guardado (sirve para demostrar el rojo).
//   · el bloque sintético de abajo prueba la función pura de la ventana sin red.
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
const DIAS = 7;
const FUNNEL = process.env.WDC_FUNNEL_URL || process.env.ENGINE_URL
  || (workerSource.match(/const ENGINE_URL_DEFAULT = '([^']+)'/) || [])[1]
  || 'https://closer-engine.women-digital-closers.workers.dev';

// La cuenta del chequeo, en un solo sitio: la usan los bloques sintéticos y el dato real.
function medida({ declaradas, dando }) {
  const pct = declaradas ? Math.round((1000 * dando) / declaradas) / 10 : null;
  return { declaradas, dando, pct, cumple: pct !== null && pct > OBJETIVO };
}

function exigir(etiqueta, dato) {
  assert.ok(dato.declaradas > 0, `${etiqueta}: no hay fuentes gratuitas declaradas`);
  assert.ok(
    dato.cumple,
    `${etiqueta}: ${dato.dando} de ${dato.declaradas} gratuitas dando ofertas en ${DIAS} días (${dato.pct} %) — NO supera el ${OBJETIVO} %`,
  );
  console.log(`PASS  ${etiqueta}: ${dato.dando}/${dato.declaradas} = ${dato.pct} % > ${OBJETIVO} %`);
}

// 1) El catálogo gratuito se declara en el worker: sin eso, el denominador sería inventado.
assert.ok(Array.isArray(t.FREE_SOURCES) && t.FREE_SOURCES.length > 0, 'el worker declara sus fuentes gratuitas');
const N = t.FREE_SOURCES.length;
assert.equal(t.FREE_WINDOW_DAYS, DIAS, 'la ventana del motor es la que dice la regla del repo');
console.log(`      catálogo gratuito declarado: ${N} fuentes · ventana: ${DIAS} días`);

// 2) El borde, con la misma función. Si el umbral se aflojara a `>=`, el caso de 80,0 % se pone rojo.
assert.equal(medida({ declaradas: 30, dando: 30 }).cumple, true, '30/30 = 100 % cumple');
assert.equal(medida({ declaradas: 30, dando: 25 }).cumple, true, '25/30 = 83,3 % cumple');
assert.equal(medida({ declaradas: 30, dando: 24 }).cumple, false, '24/30 = 80,0 % NO cumple: el borde es estricto');
assert.equal(medida({ declaradas: 30, dando: 20 }).cumple, false, '20/30 = 66,7 % no cumple');
assert.equal(medida({ declaradas: 30, dando: 28 }).pct, 93.3, 'el porcentaje se redondea a un decimal');
console.log('PASS  bordes del umbral: 100 %, 83,3 % y 93,3 % pasan; 80,0 % exacto y 66,7 % fallan');

// 3) La ventana, con pasadas sintéticas (sin red): ausencia = no cumplida, nunca omitida.
{
  const ahora = Date.now();
  const run = (diasAtras, cualificadasPorCodigo) => ({
    id: `run-${diasAtras}d`, created_at: new Date(ahora - diasAtras * 86400000).toISOString(),
    sources: JSON.stringify(Object.entries(cualificadasPorCodigo).map(([code, cual]) => ({
      code, status: cual === null ? 'failed' : 'completed', cualificadas: cual,
    }))),
  });
  const todos = Object.fromEntries(t.FREE_SOURCES.map(s => [s.code, 2]));
  const primeros = k => Object.fromEntries(t.FREE_SOURCES.slice(0, k).map(s => [s.code, 1]));

  const lleno = t.freeWindowTally([run(1, todos)]);
  assert.equal(lleno.total, N); assert.equal(lleno.dando, N); assert.equal(lleno.pct, 100);
  assert.equal(lleno.cumple, true); assert.deepEqual(lleno.sin_dato, []);

  const bordeArriba = Math.floor(0.8 * N) + 1;
  const arriba = t.freeWindowTally([run(1, primeros(bordeArriba))]);
  assert.equal(arriba.dando, bordeArriba);
  assert.ok(arriba.pct > 80, `${bordeArriba}/${N} = ${arriba.pct} % supera el 80 %`);
  assert.equal(arriba.cumple, true);
  assert.equal(arriba.sin_dato.length, N - bordeArriba, 'las que no aparecen se nombran en `sin_dato`');

  // Mismo número de dadoras, pero las que faltan NO entran en el denominador si se omitieran: aquí se
  // comprueba que SÍ entran, porque el porcentaje es el mismo que con ceros explícitos.
  const conCeros = t.freeWindowTally([run(1, Object.fromEntries(t.FREE_SOURCES.map((s, i) => [s.code, i < bordeArriba ? 1 : 0])))]);
  assert.equal(conCeros.dando, arriba.dando);
  assert.equal(conCeros.pct, arriba.pct, 'una fuente sin dato pesa igual que un cero');
  assert.equal(conCeros.ceros.length, N - bordeArriba);

  const abajo = t.freeWindowTally([run(1, primeros(bordeArriba - 1))]);
  assert.ok(abajo.pct <= 80, `${bordeArriba - 1}/${N} = ${abajo.pct} % no supera el 80 %`);
  assert.equal(abajo.cumple, false);
  assert.match(String(abajo.warning), /7 días|Ventana/i, 'el aviso dice que es la ventana, no la última pasada');

  // Una pasada de hace 8 días no cuenta para la ventana de 7.
  const vieja = t.freeWindowTally([run(8, todos)]);
  assert.equal(vieja.dando, 0, 'lo de fuera de la ventana no cuenta');
  assert.equal(vieja.sin_dato.length, N);
  assert.equal(vieja.cumple, false);

  // Y una fuente que dio hace 3 días sigue contando aunque su última pasada sea 0.
  const mixta = t.freeWindowTally([run(3, primeros(1)), run(0, {})]);
  assert.equal(mixta.dando, 1, 'la ventana mira 7 días, no la última pasada');
  assert.equal(mixta.cumple, false, `1/${N} no llega al 80 %`);

  // Una caída (`failed`) no cuenta como que dio, aunque traiga `cualificadas: 0`.
  const caida = t.freeWindowTally([run(1, { [t.FREE_SOURCES[0].code]: null })]);
  assert.equal(caida.dando, 0);
  console.log(`PASS  ventana de ${DIAS} días: ausencia = no cumplida, caída ≠ que dio, y lo de fuera no cuenta`);
}

// 4) El dato REAL (o el fixture que se le pase), sobre la ventana.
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
      // 30 s: con D1 sobrecargada el embudo puede tardar más de 20 s (2026-12-17 abortó el
      // timeout de 20 s en `engine-collect`); el reintento sigue cubierto por las 3 vueltas.
      const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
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
const ventana = gratis.ventana_7d;
assert.ok(ventana && typeof ventana === 'object', 'el embudo publica `fuentes_gratis.ventana_7d` (el «siempre» de la regla)');
assert.equal(Number(ventana.ventana_dias), DIAS, 'la ventana del embudo son 7 días');
assert.equal(Number(ventana.total), N, `la ventana mide ${ventana.total} declaradas y el worker declara ${N}`);
assert.equal(Number(gratis.total), N, 'y la pasada usa el mismo denominador declarado');

// 5) La COBERTURA de la pasada, AL 100 %, y ANTES que la ventana: el propietario no pidió solo que el
//    porcentaje pase del 80 %, pidió que cada pasada mida TODAS las gratuitas declaradas. La pasada de
//    las 13:57Z midió 27 de 30 (himalayas-closer y las dos de Workable cayeron con HTTP 429) y publicó
//    su porcentaje sobre 27; con la segunda vuelta del motor la cobertura tiene que ser 30/30. Va
//    primero porque sin pasada válida la cifra de la ventana no describe nada, y porque el rojo tiene
//    que nombrar la fuente y su causa.
const pasada = funnel?.totales?.medicion || {};
assert.ok(pasada?.run_id, 'el embudo publica qué pasada sostiene la cifra (`totales.medicion`)');
assert.equal(Number(pasada.total), N, `la pasada medida declara ${pasada.total} fuentes y el worker ${N}`);
// Lo que faltó, con su causa: es lo que tiene que nombrar el rojo.
const faltan = Array.isArray(pasada.sin_medir) ? pasada.sin_medir : [];
const faltanTexto = faltan.map(e => `${e.code} (${String(e.causa ?? 'sin causa').slice(0, 140)})`).join('; ');
if (pasada.completa !== true) {
  // Un motor anterior a la cobertura del 100 % no publica la marca: sin ella no se puede afirmar nada.
  if (pasada.completa === undefined) {
    assert.fail(`el embudo no declara \`medicion.completa\` (motor anterior a la cobertura del 100 %): la pasada ${pasada.run_id ?? '—'} mide ${pasada.medidas ?? '—'}/${pasada.total ?? '—'}`);
  }
  // Primero, lo que el propietario prohibió: publicar una tasa sobre menos del catálogo entero.
  if (gratis.pct !== null || gratis.cumple_80 !== null) {
    assert.fail(`la pasada ${pasada.run_id} publica una tasa (${gratis.pct} %, cumple_80=${gratis.cumple_80}) sobre ${pasada.medidas} de ${pasada.total} gratuitas medidas: con cobertura incompleta la tasa va en null`);
  }
  assert.fail(`la pasada ${pasada.run_id} midió ${pasada.medidas} de ${pasada.total} gratuitas y NO publica tasa: la cobertura tiene que ser del 100 % — sin medir: ${faltanTexto || 'sin causa declarada'}`);
}
assert.equal(Number(pasada.medidas), N,
  `la pasada medida cubrió ${pasada.medidas} de ${pasada.total} gratuitas: la cobertura tiene que ser del 100 % (una fuente que cae se reintenta en la misma pasada) — sin medir: ${faltanTexto || 'ninguna'}`);
assert.deepEqual(faltan, [], 'una pasada completa no deja fuentes sin medir');

// 5a-bis) Una pasada VIEJA no cuenta como «dando ofertas» (2026-12-10). Si la última pasada medida tiene más
//     de 26 h, la cifra describe ayer: el chequeo falla con la edad y la pasada, no con un porcentaje
//     heredado. `WDC_MAX_AGE_HOURS` permite bajar el tope en una prueba; por defecto, 26 h.
{
  const MAX_EDAD_H = Number(process.env.WDC_MAX_AGE_HOURS) || 26;
  const created = Date.parse(String(pasada.created_at ?? ''));
  const edadH = Number.isFinite(created) ? (Date.now() - created) / 3600000 : null;
  assert.ok(edadH !== null, `la pasada ${pasada.run_id ?? '—'} no declara \`created_at\` válido: no se puede decir de cuándo es la cifra`);
  if (edadH > MAX_EDAD_H) {
    assert.fail(`la última pasada ${pasada.run_id} tiene ${edadH.toFixed(1).replace('.', ',')} h (tope ${MAX_EDAD_H} h): una cifra vieja no cuenta como «dando ofertas» — a cero en esa pasada: ${(gratis.ceros || []).join(', ') || 'sin declarar'}`);
  }
  console.log(`PASS  frescura de la cifra: pasada de ${edadH.toFixed(1).replace('.', ',')} h (tope ${MAX_EDAD_H} h)`);
}

// 5b) La ÚLTIMA PASADA, aunque la ventana de 7 días esté sana (2026-12-08). La ventana dice «alguna vez
//     en 7 días»; una pasada que mide el catálogo entero y deja 20 de 30 (66,7 %) tiene que ponerse roja
//     AQUÍ, en el job, sin abrir el JSON. Antes de esto la ventana del 100 % tapaba la pasada mala.
if (gratis.completa === true) {
  const pctPasada = Number(gratis.pct);
  if (!(pctPasada > OBJETIVO)) {
    const ceros = (gratis.ceros || []).join(', ') || 'sin declarar';
    assert.fail(`la última pasada ${pasada.run_id} da ${gratis.dando}/${gratis.total} gratuitas (${gratis.pct} %) y NO supera el ${OBJETIVO} % — a cero: ${ceros}`);
  }
  console.log(`PASS  última pasada completa: ${gratis.dando}/${gratis.total} = ${gratis.pct} % > ${OBJETIVO} %`);
}

// 6) La ventana de 7 días (la regla del repo) y su coherencia: si el motor dice que no cumple, aquí no
//    puede pasar; y lo que no tiene dato se dice.
exigir('gratuitas dando ofertas en 7 días (denominador: todas las declaradas)', medida({
  declaradas: Number(ventana.total), dando: Number(ventana.dando),
}));
if (ventana.cumple === false) assert.fail(`la ventana declara cumple=false (${ventana.dando}/${ventana.total})`);
const sinDato = ventana.sin_dato || [];
console.log(`      ventana: ${ventana.desde} → ahora · ceros: ${(ventana.ceros || []).join(', ') || 'ninguno'} · sin dato: ${sinDato.join(', ') || 'ninguno'}`);
// 7) La comprobación se prueba también en ROJO, con la misma herramienta: se toma el embudo real, se baja a
//    23/30 (76,7 %) con siete fuentes a cero y se corre este mismo fichero contra el fixture. Tiene que
//    salir con 1 y el mensaje tiene que traer el porcentaje y los nombres. Sin red nueva: el fixture sale
//    del dato vivo que ya se leyó.
{
  const { execFileSync } = await import('node:child_process');
  const { mkdtempSync: mkTemp, writeFileSync } = await import('node:fs');
  const ceros = t.FREE_SOURCES.slice(0, 7).map(s => s.code);
  const fixture = {
    ...funnel,
    totales: { ...funnel.totales, fuentes_gratis: { ...gratis, dando: 23, pct: 76.7, cumple_80: false, ceros } },
  };
  const dir = mkTemp(join(tmpdir(), 'wdc-umbral-rojo-'));
  const path = join(dir, 'funnel-23.json');
  writeFileSync(path, JSON.stringify(fixture));
  const self = fileURLToPath(new URL('./umbral_gratis.mjs', import.meta.url));
  let salida = '';
  let status = 0;
  try {
    execFileSync(process.execPath, ['--experimental-strip-types', self, `--fixture=${path}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    status = error.status;
    salida = `${error.stdout ?? ''}${error.stderr ?? ''}`;
  }
  assert.equal(status, 1, 'con 23/30 la comprobación tiene que terminar en rojo');
  assert.match(salida, /23\/30 gratuitas \(76\.7 %\) y NO supera el 80 %/, 'el rojo dice la cifra (23/30 = 76,7 %)');
  assert.ok(ceros.every(c => salida.includes(c)), `el rojo nombra las fuentes a cero (${ceros.join(', ')})`);
  console.log(`PASS  rojo simulado: 23/30 = 76,7 % termina con 1 y nombra las ${ceros.length} fuentes a cero`);
}

console.log(`      última pasada: ${pasada.run_id || '—'} · ${pasada.created_at || '—'} · medidas ${gratis.medidas}/${gratis.total} · dando ${gratis.dando}/${gratis.total} (${gratis.pct} %)`);
console.log(`      cobertura de la pasada: ${pasada.medidas}/${pasada.total} (100 % exigido) · tasa publicada: ${gratis.pct === null ? 'ninguna (pasada incompleta)' : `${gratis.pct} %`}`);
