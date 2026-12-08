// Guardián del umbral: «más de un 80 % de las fuentes gratis dando ofertas», comprobado en CADA pasada.
//
// El objetivo del propietario (2026-12-07) es que no baje nunca. Sin esto, la cifra vive en `/api/funnel`
// y una regresión (una fuente que deja de entregar, un gate que se estrecha) solo se ve si alguien mira.
// `sourcesThreshold` la evalúa en el propio run: si queda en el 80 % o por debajo, el run registra
// `fuentes_bajo_umbral` y la respuesta lleva el aviso.
//
// Lo que fija esta prueba:
//   · el borde es ESTRICTO: 80,0 % NO cumple (el requisito es «más de un 80 %»);
//   · **la tasa solo se publica con el catálogo ENTERO medido** (2026-12-08): con 27 de 30, el `96,3 %`
//     se calculaba sobre 27 y se leía como el del catálogo. Ahora `pct` y `cumple` van en `null`,
//     `completa` en `false` y `sin_medir` nombra cada fuente que faltó CON SU CAUSA;
//   · solo cuentan las fuentes que TERMINARON (una caída o un aplazamiento no se convierte en cero);
//   · sin fuentes medidas no hay veredicto (`null`), no un falso rojo;
//   · el aviso lleva los números y las fuentes, no una frase vacía.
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
assert.equal(t.FUENTES_COBERTURA_MIN_PCT, 100, 'la tasa se publica solo con el catálogo entero medido');

// Códigos deterministas: el aviso se compara palabra a palabra y un `Math.random()` colaba números
// (un `96` de un código hacía pensar que la pasada corta publicaba una tasa).
let nFila = 0;
const fila = (cualificadas, status = 'completed', extra = {}) => ({ code: `s${++nFila}`, status, cualificadas, ...extra });
const muchas = (n, cual = 1) => Array.from({ length: n }, () => fila(cual));
const caidas = n => Array.from({ length: n }, () => fila(0, 'failed', { causa: 'HTTP 429' }));
const aplazadas = n => Array.from({ length: n }, () => fila(0, 'deferred', { causa: 'no cupo en el presupuesto' }));

// 1) Sin fuentes medidas no hay veredicto: ni cumple ni incumple.
{
  const v = t.sourcesThreshold([]);
  assert.equal(v.pct, null);
  assert.equal(v.cumple, null, 'sin medición no se declara incumplimiento');
  assert.equal(v.completa, false);
  assert.equal(v.warning, null);
}

// 2) Con el catálogo entero medido: 26 de 31 = 83,9 % → cumple (la cifra real del 2026-12-07).
{
  const v = t.sourcesThreshold([...muchas(26), ...muchas(5, 0)]);
  assert.equal(v.dando, 26);
  assert.equal(v.medidas, 31);
  assert.equal(v.completa, true);
  assert.equal(v.pct, 83.9);
  assert.equal(v.cumple, true);
  assert.equal(v.warning, null);
  assert.deepEqual(v.sin_medir, []);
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

// 5) Las que no terminaron no se convierten en cero: 25 dando + 6 caídas de 31 → sin tasa (faltan 6).
{
  const v = t.sourcesThreshold([...muchas(25), ...caidas(6)]);
  assert.equal(v.medidas, 25, 'solo cuentan las terminadas');
  assert.equal(v.dando, 25);
  assert.equal(v.pct, null, 'con 25 de 31 no hay tasa: 6 fuentes no se midieron');
  assert.equal(v.cumple, null);
  assert.equal(v.completa, false);
  assert.equal(v.sin_medir.length, 6, 'cada no medida se nombra');
  assert.ok(v.sin_medir.every(e => e.causa === 'HTTP 429'), 'y lleva su causa');
  assert.match(v.warning, /sin tasa de ofertas/i);
}

// 6) Aplazadas tampoco; y una fuente sin cifra (`null`) no se lee como cero.
{
  const v = t.sourcesThreshold([...muchas(10), ...aplazadas(5), fila(null)]);
  assert.equal(v.medidas, 11);
  assert.equal(v.dando, 10, 'cualificadas null no cuenta como entrega');
  assert.equal(v.pct, null, '11 de 16 medidas: no hay tasa del catálogo');
  assert.equal(v.cumple, null);
  assert.equal(v.sin_medir.filter(e => e.causa === 'no cupo en el presupuesto').length, 5);
}

// 6-bis) Con el catálogo entero, una fuente sin cifra sigue sin contar como entrega y el borde se respeta.
{
  const v = t.sourcesThreshold([...muchas(25), ...muchas(4, 0), fila(null)]);
  assert.equal(v.medidas, 30);
  assert.equal(v.dando, 25);
  assert.equal(v.pct, 83.3);
  assert.equal(v.cobertura, 100);
  assert.equal(v.completa, true);
  assert.equal(v.cumple, true);
}

// 7) COBERTURA: una pasada de fondo mide 2 fuentes y aplaza 29. Antes esto publicaba «100 %» y
// convertía el guardián en decoración (visto en producción el 2026-12-07 a las 22:37Z).
{
  const v = t.sourcesThreshold([...muchas(2), ...aplazadas(29)]);
  assert.equal(v.medidas, 2);
  assert.equal(v.pct, null, 'con 2 de 31 no se publica ni se calcula tasa');
  assert.equal(v.cumple, null, 'con 2 de 31 no se declara cumplimiento');
  assert.equal(v.total, 31, 'el total es el de la pasada, no el de las medidas');
  assert.equal(v.cobertura, 6.5);
  assert.match(v.warning, /2 de 31/);
  assert.match(v.warning, /Cobertura insuficiente/i);
}

// 8) EL CASO DEL 2026-12-08: 25 de 31 medidas (80,6 %) publicaban **96 %** y un veredicto verde. Ahora
//    no hay tasa ni veredicto, y las 6 que faltaron van nombradas con su causa. El candado es la
//    cobertura, no el resultado.
{
  const v = t.sourcesThreshold([...muchas(24), ...muchas(1, 0), ...caidas(6)]);
  assert.equal(v.medidas, 25);
  assert.equal(v.cobertura, 80.6);
  assert.equal(v.dando, 24);
  assert.equal(v.pct, null, 'un 96 % sobre 25 no se publica: la pasada está incompleta');
  assert.equal(v.cumple, null);
  assert.equal(v.completa, false);
  assert.equal(v.sin_medir.length, 6);
  assert.ok(v.sin_medir.every(e => e.code && e.causa === 'HTTP 429'), 'fuente y causa, no un cero');
  assert.doesNotMatch(v.warning, /96/, 'el aviso no filtra la tasa de la pasada corta');
}

// 9) Y con las 30 medidas, la misma proporción sí publica: 29/30 = 96,7 % cumple.
{
  const v = t.sourcesThreshold([...muchas(29), ...muchas(1, 0)]);
  assert.equal(v.pct, 96.7);
  assert.equal(v.cumple, true);
  assert.equal(v.completa, true);
}

// 10) Qué pasada publica el embudo: la última COMPLETA (termine como termine), nunca una de fondo y
//     nunca una anterior tapando a la corta.
{
  const queued = (n) => Array.from({ length: n }, (_, i) => ({ code: 'q' + i, status: 'queued' }));
  const slice = { id: 'fondo', phase: 'done:background', sources: JSON.stringify([...muchas(2), ...aplazadas(29)]) };
  const short = { id: 'corta', phase: 'done', sources: JSON.stringify([...muchas(26), ...caidas(5)]) };
  const full = { id: 'entera', phase: 'done', sources: JSON.stringify([...muchas(26), ...muchas(5, 0)]) };
  // La pasada de fondo se descarta aunque tenga 30 estados: mide 2 y aplaza 28 a propósito.
  assert.equal(t.pickFullPass([slice, full]).id, 'entera', 'una pasada de fondo no sustituye a la completa');
  // Y manda la ÚLTIMA completa aunque esté corta: es lo que impide tapar un 27/30 con el 30/30 anterior.
  assert.equal(t.pickFullPass([slice, short, full]).id, 'corta', 'se declara la última completa, aunque le falten fuentes');
  assert.equal(t.pickFullPass([slice]), null, 'sin pasada completa no hay nada que declarar');
  // Una pasada EN CURSO (30 estados sembrados, 0 medidos) no se publica mientras corre: se sigue viendo
  // la última cerrada. Sin esto, el panel y el guardián de CI leían «incompleta» durante cada pasada.
  const ahora = '2026-12-08T16:03:00.000Z';
  const enCurso = { id: 'en-curso', status: 'running', heartbeat_at: ahora, created_at: ahora, sources: JSON.stringify([...queued(30)]) };
  const opciones = { nowMs: Date.parse(ahora) + 5000, leaseMs: 600000 };
  assert.equal(t.pickFullPass([enCurso, full], opciones).id, 'entera', 'una pasada en curso no sustituye a la última cerrada');
  assert.equal(t.pickFullPass([enCurso], opciones), null, 'si solo hay una en curso, no hay medición que publicar');
  // Colgada (latido viejo) sí se publica, y se declara incompleta con su causa: un run muerto no se esconde.
  const colgada = { ...enCurso, id: 'colgada', heartbeat_at: '2026-12-08T16:00:00.000Z', created_at: '2026-12-08T16:00:00.000Z' };
  assert.equal(t.pickFullPass([colgada], { nowMs: Date.parse(ahora) + 5 * 3600000, leaseMs: 600000 }).id, 'colgada', 'un run colgado se declara, no se ignora');
  assert.equal(t.isBackgroundRun(slice), true, 'la pasada de fondo se marca al cerrar (`done:background`)');
  assert.equal(t.isBackgroundRun(short), false);
}

console.log('umbral: 10 bloques OK');
