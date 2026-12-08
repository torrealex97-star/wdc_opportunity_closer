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
//   · las dos fuentes retiradas hoy (arbeitnow y ProductHackers) siguen documentadas: no se borran en
//     silencio, y su causa quedó medida contra la fuente real.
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
assert.equal(t.FREE_SOURCES.length, t.SOURCES.length, 'las 30 fuentes del catálogo son gratuitas');
assert.equal(t.FREE_SOURCES.length, 30, 'catálogo tras retirar las dos que no podían dar (2026-12-07)');

// 2) El punto de entrada: `?scope=free` ejecuta el subconjunto, sin tocar el defecto.
assert.deepEqual(t.sourcesForScope('free').map(s => s.code), t.FREE_SOURCES.map(s => s.code), 'scope=free es exactamente el catálogo gratuito');
assert.equal(t.sourcesForScope().length, t.SOURCES.length, 'sin scope se ejecuta todo (el cron no cambia)');
assert.equal(t.sourcesForScope('otra-cosa').length, t.SOURCES.length, 'un scope desconocido no recorta nada');

// 3) Las retiradas de hoy: fuera del catálogo y con la causa escrita al lado.
for (const gone of ['arbeitnow', 'ats-teamtailor-producthackers']) {
  assert.ok(!t.SOURCES.some(s => s.code === gone), `${gone} ya no se ejecuta`);
  assert.match(source, new RegExp(`Retirad[^\\n]{0,200}${gone}|${gone}[^\\n]{0,200}Retirad`, 'i'),
    `${gone} conserva su nota de retirada: no se borra en silencio`);
}

// 4) El porcentaje sobre el catálogo declarado: 30 gratuitas, todas dando → 100 %.
const completas = (n, cual) => t.FREE_SOURCES.slice(0, n).map(s => ({ code: s.code, status: 'completed', cualificadas: cual }));
{
  const v = t.freeSourcesTally(completas(30, 2));
  assert.equal(v.total, 30, 'el total es el catálogo gratuito, no las filas que llegaron');
  assert.equal(v.medidas, 30);
  assert.equal(v.dando, 30);
  assert.equal(v.pct, 100);
  assert.equal(v.cumple, true);
  assert.deepEqual(v.ceros, [], 'sin ceros');
}

// 5) 29 de 30 = 96,7 % cumple; 24 de 30 = 80,0 % exacto NO (el requisito es «más de un 80 %»).
{
  const uno = [...completas(29, 1), { code: t.FREE_SOURCES[29].code, status: 'completed', cualificadas: 0 }];
  const v = t.freeSourcesTally(uno);
  assert.equal(v.pct, 96.7);
  assert.equal(v.cumple, true);
  assert.deepEqual(v.ceros, [t.FREE_SOURCES[29].code], 'el cero se nombra para poder diagnosticarlo');
  const borde = t.freeSourcesTally([...completas(24, 1), ...t.FREE_SOURCES.slice(24).map(s => ({ code: s.code, status: 'completed', cualificadas: 0 }))]);
  assert.equal(borde.pct, 80);
  assert.equal(borde.cumple, false, '80,0 % no es «más de un 80 %»');
  assert.equal(borde.ceros.length, 6);
}

// 6) Una pasada de fondo (2 de 30) no puede declarar cumplimiento: la cobertura manda.
{
  const v = t.freeSourcesTally(completas(2, 3));
  assert.equal(v.medidas, 2);
  assert.equal(v.total, 30);
  assert.equal(v.cobertura, 6.7);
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
  assert.equal(v.cumple, null, '20 de 30 medidas = 66,7 % de cobertura');
}

console.log('gratis.mjs: OK');
