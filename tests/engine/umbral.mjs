// Guardián del umbral: «más de un 80 % de las fuentes gratis dando ofertas», comprobado en CADA pasada.
//
// El objetivo del propietario (2026-12-07) es que no baje nunca. Sin esto, la cifra vive en `/api/funnel`
// y una regresión (una fuente que deja de entregar, un gate que se estrecha) solo se ve si alguien mira.
// `sourcesThreshold` la evalúa en el propio run: si queda en el 80 % o por debajo, el run registra
// `fuentes_bajo_umbral` y la respuesta lleva el aviso.
//
// Lo que fija esta prueba:
//   · el borde es ESTRICTO: 80,0 % NO cumple (el requisito es «más de un 80 %»);
//   · solo cuentan las fuentes que TERMINARON (una caída o un aplazamiento no mueve el porcentaje);
//   · sin fuentes medidas no hay veredicto (`null`), no un falso rojo;
//   · el aviso lleva los números, no una frase vacía.
// Sin red ni Cloudflare: función pura.
// Uso: node --experimental-strip-types tests/engine/umbral.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = new URL('../../', import.meta.url);
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-umbral-')), 'worker.mjs');
copyFileSync(fileURLToPath(new URL('sites/engine/worker.js', root)), stage);
const t = (await import(pathToFileURL(stage).href)).__test;

assert.equal(typeof t.sourcesThreshold, 'function', 'el guardián existe y se exporta');
assert.equal(t.FUENTES_OBJETIVO_PCT, 80, 'el objetivo es el 80 % del propietario');

const fila = (cualificadas, status = 'completed') => ({ code: `s${Math.random()}`, status, cualificadas });
const muchas = (n, cual = 1) => Array.from({ length: n }, () => fila(cual));

// 1) Sin fuentes medidas no hay veredicto: ni cumple ni incumple.
{
  const v = t.sourcesThreshold([]);
  assert.equal(v.pct, null);
  assert.equal(v.cumple, null, 'sin medición no se declara incumplimiento');
  assert.equal(v.warning, null);
}

// 2) 26 de 31 = 83,9 % → cumple (la cifra real del 2026-12-07).
{
  const v = t.sourcesThreshold([...muchas(26), ...muchas(5, 0)]);
  assert.equal(v.dando, 26);
  assert.equal(v.medidas, 31);
  assert.equal(v.pct, 83.9);
  assert.equal(v.cumple, true);
  assert.equal(v.warning, null);
}

// 3) El borde: 24 de 30 = 80,0 % exacto NO cumple; 25 de 30 = 83,3 % sí.
{
  const borde = t.sourcesThreshold([...muchas(24), ...muchas(6, 0)]);
  assert.equal(borde.pct, 80);
  assert.equal(borde.cumple, false, '80,0 % no es «más de un 80 %»');
  assert.match(borde.warning, /24\/30/, 'el aviso dice los números');
  const arriba = t.sourcesThreshold([...muchas(25), ...muchas(5, 0)]);
  assert.equal(arriba.pct, 83.3);
  assert.equal(arriba.cumple, true);
}

// 4) Por debajo: 20 de 30 avisa y no cumple.
{
  const v = t.sourcesThreshold([...muchas(20), ...muchas(10, 0)]);
  assert.equal(v.cumple, false);
  assert.match(v.warning, /20\/30 \(66\.7 %\)/);
}

// 5) Las que no terminaron no cuentan: 25 dando + 6 fallidas de 31 totales → sigue 100 % de las medidas.
{
  const v = t.sourcesThreshold([...muchas(25), ...Array.from({ length: 6 }, () => fila(0, 'failed'))]);
  assert.equal(v.medidas, 25, 'solo cuentan las terminadas');
  assert.equal(v.dando, 25);
  assert.equal(v.pct, 100);
  assert.equal(v.cumple, true);
}

// 6) Aplazadas tampoco; y una fuente sin cifra (`null`) no se lee como cero.
{
  const v = t.sourcesThreshold([...muchas(10), ...Array.from({ length: 5 }, () => fila(0, 'deferred')), { code: 'x', status: 'completed', cualificadas: null }]);
  assert.equal(v.medidas, 11);
  assert.equal(v.dando, 10, 'cualificadas null no cuenta como entrega');
  assert.equal(v.pct, 90.9);
  assert.equal(v.cumple, true);
}

console.log('umbral: 6 bloques OK');
