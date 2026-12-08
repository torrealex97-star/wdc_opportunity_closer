// Un embudo por DEBAJO del 80 % no puede quedar en silencio: `cumple_80: false` en el JSON **y** el
// guardián de CI en rojo, con los números y las fuentes a cero en el mensaje.
//
// Hasta el 2026-12-08 el guardián (`umbral_gratis.mjs`) solo miraba la COBERTURA de la pasada y la
// ventana de 7 días: una pasada completa con 20 de 30 gratuitas dando (66,7 %) dejaba el job verde,
// porque la ventana seguía diciendo 100 %. La señal vivía solo dentro del JSON del embudo.
//
// Lo que fija esta prueba, con un D1 de mentira (sin red, sin Cloudflare):
//   1) 30 declaradas y solo 20 dando → `pct 66.7`, `cumple_80 false`, `alerta` con los números, y el
//      embudo sigue publicando `total: 30` (el denominador NO se encoge).
//   2) 27 medidas y 3 caídas → `pct null`, `cumple_80 null`, `completa false` y las 3 en `sin_medir`
//      con su causa; el denominador sigue siendo 30.
//   3) El guardián de CI, corrido sobre el embudo del caso 1 como fixture, **termina en rojo** y nombra
//      el déficit: eso es la señal visible fuera del JSON (el job `Engine collect` / `verify`).
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/engine/umbralbajo.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../../', import.meta.url);
const workerPath = fileURLToPath(new URL('sites/engine/worker.js', root));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-umbralbajo-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const worker = (await import(pathToFileURL(stage).href)).default;
const t = await import(pathToFileURL(stage).href).then(m => m.__test);

const N = t.FREE_SOURCES.length;

// D1 de mentira: la última pasada la dicta `sources`; el resto de tablas (catálogo, oportunidades)
// vuelven vacías, que es lo único que el embudo necesita para publicar sus totales por fuente.
function runDb(sources) {
  const row = {
    id: 'run-fixture-80', day: '2026-12-08', status: 'completed', phase: 'done',
    created_at: new Date(Date.now() - 30000).toISOString(),
    completed_at: new Date().toISOString(),
    heartbeat_at: new Date().toISOString(),
    sources: JSON.stringify(sources),
  };
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() { return /FROM collection_runs/.test(sql) ? { results: [row] } : { results: [] }; },
      async first() { return /FROM collection_runs/.test(sql) ? row : null; },
      async run() { return { meta: { changes: 0 } }; },
    };
    return stmt;
  };
  return { prepare: statement, async batch(stmts) { return stmts.map(() => ({ results: [] })); } };
}

const funnelOf = async sources => {
  const response = await worker.fetch(new Request(`https://engine.test/api/funnel?cb=${Date.now()}`), { DB: runDb(sources) }, {});
  assert.equal(response.status, 200, 'el embudo responde 200 con D1 sano');
  return response.json();
};

// 1) Cobertura COMPLETA y aun así por debajo del 80 %: 20 de 30 dan (66,7 %).
const veinte = t.FREE_SOURCES.map((s, i) => ({ code: s.code, status: 'completed', cualificadas: i < 20 ? 3 : 0 }));
{
  const funnel = await funnelOf(veinte);
  const gratis = funnel.totales.fuentes_gratis;
  assert.equal(gratis.total, N, 'el denominador es el catálogo gratuito declarado, no las que dieron');
  assert.equal(gratis.medidas, N);
  assert.equal(gratis.dando, 20);
  assert.equal(gratis.pct, 66.7, '20/30 = 66,7 %');
  assert.equal(gratis.cumple_80, false, 'por debajo del 80 % `cumple_80` es false, no null');
  assert.equal(gratis.completa, true, 'la cobertura sí fue completa: el problema es la tasa');
  assert.deepEqual(gratis.sin_medir, [], 'nada quedó sin medir');
  assert.equal(gratis.ceros.length, N - 20, 'las que no dieron se nombran en `ceros`');
  assert.match(String(gratis.alerta), /no supera el 80/i, 'el aviso dice que no supera el umbral');
  assert.match(String(gratis.alerta), /20\/30/, 'y lleva el numerador y el denominador, no una frase vacía');
  assert.equal(funnel.totales.cumple_80, false, 'el total del embudo también lo publica');

  // 2) La señal FUERA del JSON: el guardián de CI, corrido sobre este mismo embudo, termina en rojo.
  //    Se le da el caso más difícil: la ventana de 7 días SANA (100 %, como en producción, donde cada
  //    fuente dio alguna vez) y solo la ÚLTIMA PASADA por debajo del 80 %. Si el guardián mirase solo
  //    la ventana, este caso pasaría verde y una pasada mala quedaría en silencio.
  const conVentanaSana = {
    ...funnel,
    totales: {
      ...funnel.totales,
      fuentes_gratis: {
        ...funnel.totales.fuentes_gratis,
        ventana_7d: { ...funnel.totales.fuentes_gratis.ventana_7d, dando: N, pct: 100, cumple: true, ceros: [], sin_dato: [] },
      },
    },
  };
  const fixture = join(mkdtempSync(join(tmpdir(), 'wdc-fixture-')), 'funnel-66.json');
  writeFileSync(fixture, JSON.stringify(conVentanaSana));
  const guard = spawnSync(process.execPath, [
    '--experimental-strip-types', '--import', './tests/admin-auth/ts-resolve.mjs',
    'tests/engine/umbral_gratis.mjs', `--fixture=${fixture}`,
  ], { cwd: fileURLToPath(root), encoding: 'utf8' });
  const salida = `${guard.stdout ?? ''}${guard.stderr ?? ''}`;
  assert.notEqual(guard.status, 0,
    `el guardián de CI TIENE que ponerse rojo con un embudo del 66,7 % (salió ${guard.status})\n${salida.slice(-600)}`);
  assert.match(salida, /NO supera el 80|no supera el 80/i, 'y el rojo nombra el umbral incumplido');
  console.log('PASS  66,7 % (20/30): cumple_80=false, aviso con los números y el guardián de CI en rojo');
}

// 3) Cobertura CORTA: la tasa no se publica y las que faltaron salen en `sin_medir` con su causa, sin
//    encoger el denominador (es lo que el propietario prohibió: 96,3 % sobre 27 de 30).
{
  const corta = t.FREE_SOURCES.map((s, i) => (i < N - 3
    ? { code: s.code, status: 'completed', cualificadas: 2 }
    : { code: s.code, status: 'failed', cualificadas: 0, warning: 'ningún término respondió (HTTP 429)' }));
  const funnel = await funnelOf(corta);
  const gratis = funnel.totales.fuentes_gratis;
  assert.equal(gratis.total, N, 'el denominador sigue siendo el catálogo entero');
  assert.equal(gratis.medidas, N - 3);
  assert.equal(gratis.pct, null, 'sin cobertura completa NO hay tasa');
  assert.equal(gratis.cumple_80, null, 'ni veredicto');
  assert.equal(gratis.completa, false);
  assert.equal(gratis.sin_medir.length, 3, 'las tres sin medir se exponen');
  for (const e of gratis.sin_medir) {
    assert.ok(e.code, 'cada una con su código');
    assert.match(String(e.causa), /429/, 'y con su causa');
  }
  assert.equal(funnel.totales.medicion.completa, false, 'la medición que sostiene la cifra se declara incompleta');
  assert.equal(funnel.totales.medicion.sin_medir.length, 3);
  console.log(`PASS  cobertura ${N - 3}/${N}: pct null, sin_medir con las 3 y su causa, denominador intacto`);
}
