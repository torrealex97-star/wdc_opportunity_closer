// Fuentes GRATUITAS del motor: cuáles son, cuántas dan y cómo se mide el 80 %.
//
// El objetivo del propietario es «más de un 80 % de las fuentes gratis dando ofertas, siempre». Hasta
// hoy «gratis» era una convención del comentario de `SOURCES`: nadie lo declaraba y nadie podía contar
// el subconjunto. Lo que fija esta prueba:
//   · una fuente es gratuita si NO declara `paid: true` (hoy las 30 lo son: APIs, RSS y ATS públicos);
//   · el subconjunto se puede pedir a `sourcesForScope('free')` y es lo que ejecuta `?scope=free`;
//   · el porcentaje se mide sobre el CATÁLOGO gratuito declarado, no sobre las filas que llegaron:
//     una pasada de fondo que mide 2 fuentes no puede publicar «100 %»;
//   · el borde es estricto (80,0 % exacto NO cumple) y sin cobertura no hay veredicto, igual que el
//     guardián general;
//   · las tres fuentes retiradas (arbeitnow, ProductHackers y openradar) siguen documentadas: no se
//     borran en silencio, y su causa quedó medida contra la fuente real.
// Sin red ni Cloudflare: función pura sobre `__test`.
// Uso: node --experimental-strip-types tests/engine/gratis.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-gratis-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const source = readFileSync(workerPath, 'utf8');
const t = (await import(pathToFileURL(stage).href)).__test;

// 1) La regla canónica: `paid: true` es lo único que saca a una fuente del subconjunto gratuito.
assert.equal(typeof t.isFreeSource, 'function', 'la regla de «gratuita» se declara y se exporta');
assert.equal(t.isFreeSource({ code: 'x' }), true, 'sin `paid` es gratuita');
assert.equal(t.isFreeSource({ code: 'x', paid: false }), true);
assert.equal(t.isFreeSource({ code: 'x', paid: true }), false, 'solo `paid: true` la excluye');
assert.ok(Array.isArray(t.FREE_SOURCES), 'el catálogo gratuito es una lista');
assert.ok(Array.isArray(t.PAID_SOURCES), 'y el de pago también, aunque hoy esté vacío');
assert.equal(t.PAID_SOURCES.length, 0, 'hoy ninguna fuente del motor es de pago: no hay actores de Apify aquí');
assert.equal(t.FREE_SOURCES.length, t.SOURCES.length, 'todas las fuentes del catálogo son gratuitas');
// 30 tras retirar las dos que no podían dar (2026-12-07) + Jobgether, que vuelve el 2026-12-08 con
// búsqueda por término español (su feed sin `keyword` era el que daba cero) − openradar, retirada ese
// mismo día con causa medida (54 fichas y 0 cualificadas en 4 pasadas seguidas).
assert.equal(t.FREE_SOURCES.length, 30, 'catálogo gratuito declarado hoy');
const N = t.FREE_SOURCES.length;

// 2) El punto de entrada: `?scope=free` ejecuta el subconjunto, sin tocar el defecto.
assert.deepEqual(t.sourcesForScope('free').map(s => s.code), t.FREE_SOURCES.map(s => s.code), 'scope=free es exactamente el catálogo gratuito');
assert.equal(t.sourcesForScope().length, t.SOURCES.length, 'sin scope se ejecuta todo (el cron no cambia)');
assert.equal(t.sourcesForScope('otra-cosa').length, t.SOURCES.length, 'un scope desconocido no recorta nada');

// 3) Las retiradas: fuera del catálogo y con la causa escrita al lado.
for (const gone of ['arbeitnow', 'ats-teamtailor-producthackers', 'openradar']) {
  assert.ok(!t.SOURCES.some(s => s.code === gone), `${gone} ya no se ejecuta`);
  assert.match(source, new RegExp(`Retirad[^\\n]{0,200}${gone}|${gone}[^\\n]{0,200}Retirad`, 'i'),
    `${gone} conserva su nota de retirada: no se borra en silencio`);
}

// 4) El porcentaje sobre el catálogo declarado: todas dando → 100 %.
const completas = (n, cual) => t.FREE_SOURCES.slice(0, n).map(s => ({ code: s.code, status: 'completed', cualificadas: cual }));
{
  const v = t.freeSourcesTally(completas(N, 2));
  assert.equal(v.total, N, 'el total es el catálogo gratuito, no las filas que llegaron');
  assert.equal(v.medidas, N);
  assert.equal(v.dando, N);
  assert.equal(v.pct, 100);
  assert.equal(v.cumple, true);
  assert.deepEqual(v.ceros, [], 'sin ceros');
}

// 5) El borde: el primer entero de «más del 80 %» cumple y el de justo debajo, no. Con las declaradas de
//    hoy (30) eso es 25/30 = 83,3 % (cumple) frente a 24/30 = 80,0 % (no cumple).
{
  const arriba = Math.floor(0.8 * N) + 1;
  const uno = [...completas(arriba, 1), ...t.FREE_SOURCES.slice(arriba).map(s => ({ code: s.code, status: 'completed', cualificadas: 0 }))];
  const v = t.freeSourcesTally(uno);
  assert.equal(v.dando, arriba);
  assert.equal(v.pct, Math.round((1000 * arriba) / N) / 10);
  assert.ok(v.pct > 80, `${arriba}/${N} = ${v.pct} % supera el 80 %`);
  assert.equal(v.cumple, true);
  assert.deepEqual(v.ceros, t.FREE_SOURCES.slice(arriba).map(s => s.code), 'cada cero se nombra para poder diagnosticarlo');
  const borde = t.freeSourcesTally([...completas(arriba - 1, 1), ...t.FREE_SOURCES.slice(arriba - 1).map(s => ({ code: s.code, status: 'completed', cualificadas: 0 }))]);
  assert.equal(borde.dando, arriba - 1);
  assert.ok(borde.pct <= 80, `${arriba - 1}/${N} = ${borde.pct} % no supera el 80 %`);
  assert.equal(borde.cumple, false, 'un punto por debajo del borde no es «más de un 80 %»');
  assert.equal(borde.ceros.length, N - arriba + 1);
}

// 6) Una pasada de fondo (2 de las declaradas) no puede declarar cumplimiento: la cobertura manda.
{
  const v = t.freeSourcesTally(completas(2, 3));
  assert.equal(v.medidas, 2);
  assert.equal(v.total, N);
  assert.equal(v.cobertura, Math.round((1000 * 2) / N) / 10);
  assert.equal(v.pct, 100);
  assert.equal(v.cumple, null, 'sin cobertura no hay veredicto del 80 %');
  assert.match(v.warning, /cobertura/i);
}

// 7) Una fuente que no terminó no es un cero: no entra en `ceros` ni mueve el porcentaje.
{
  const v = t.freeSourcesTally([...completas(20, 1), { code: t.FREE_SOURCES[20].code, status: 'failed', cualificadas: 0 }]);
  assert.equal(v.medidas, 20);
  assert.equal(v.dando, 20);
  assert.deepEqual(v.ceros, [], 'una caída no se diagnostica como «cero»');
  assert.equal(v.cumple, null, `20 de ${N} medidas: cobertura corta, sin veredicto`);
}

console.log('gratis.mjs: OK');
