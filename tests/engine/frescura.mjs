// Dos fragilidades medidas el 2026-12-08, fijadas aquí:
//
// 1) `/api/funnel` guardaba la medición 60 s en la caché de borde con una clave SIN la query, así que el
//    `?cb=` del chequeo de CI no servía de nada: tras un deploy el chequeo podía leer el cuerpo anterior
//    (pasó de verdad: sirvió el run de 11:06Z, sin `ventana_7d`, cuando el worker nuevo ya estaba arriba).
//    `wantsFreshFunnel` es el bypass: `?cb=`, `?fresh` o `Cache-Control: no-cache`.
// 2) `workable-es` y `workable-latam` pegan al MISMO dominio y cayeron las dos con HTTP 429 en su primer
//    término (12:33Z). El hueco por dominio no bastaba: hace falta un cerrojo compartido que cierre el
//    dominio para la fuente siguiente cuando una recibe 429.
//
// Sin red: funciones puras de `__test`.
// Uso: node --experimental-strip-types tests/engine/frescura.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-frescura-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const t = (await import(pathToFileURL(stage).href)).__test;

// 1) Bypass de la caché del embudo.
const funnel = q => new Request(`https://closer-engine.example/api/funnel${q}`);
assert.equal(typeof t.wantsFreshFunnel, 'function', 'el bypass de caché se declara y se exporta');
assert.equal(t.wantsFreshFunnel(funnel('?cb=1736000000000')), true, '`cb` salta la caché (lo usa el chequeo de CI)');
assert.equal(t.wantsFreshFunnel(funnel('?fresh')), true, '`fresh` también');
assert.equal(t.wantsFreshFunnel(new Request('https://closer-engine.example/api/funnel', { headers: { 'Cache-Control': 'no-cache' } })), true,
  'y una petición que pide no-cache');
assert.equal(t.wantsFreshFunnel(funnel('')), false, 'una lectura normal sigue usando la caché de 60 s');
assert.equal(t.wantsFreshFunnel(null), false, 'sin petición no hay bypass: no puede romper la caché por accidente');

// 2) Cerrojo compartido de Workable.
assert.equal(typeof t.workableCool, 'function', 'el cerrojo de Workable se declara');
t.resetWorkableCooldown();
assert.equal(t.workableCooldownLeft(), 0, 'arranca abierto');
t.workableCool(new Error('HTTP 429 Too Many Requests'));
assert.ok(t.workableCooldownLeft() > 10000, `un 429 cierra el dominio para la fuente siguiente (quedan ${t.workableCooldownLeft()} ms)`);
t.resetWorkableCooldown();
t.workableCool(new Error('HTTP 500 Internal Server Error'));
assert.equal(t.workableCooldownLeft(), 0, 'un 500 no es límite por IP: no cierra el dominio');

console.log('PASS  frescura: `cb` salta la caché del embudo y un 429 de Workable cierra el dominio a la fuente siguiente');
