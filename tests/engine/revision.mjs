#!/usr/bin/env node
// La revisión diaria del motor (`scripts/engine-review.mjs`) tiene que decir la verdad en los casos que
// importan: sana, por debajo del umbral, copia vieja, pasada corta y pasada vieja. Además, el CLI tiene
// que salir en rojo: un dictamen que no cambia el estado del cron es un adorno.
//
// Sin red: los embudos son fixtures. Uso:
//   node tests/engine/revision.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { reviewFunnel } from '../../scripts/engine-review.mjs';

const AHORA = Date.UTC(2026, 11, 10, 20, 0, 0);

function embudo({ dando = 28, sinMedir = [], ceros = ['freelancer-closer', 'jobicy-marketing'], edadH = 1, stale = null, ventanaPct = 100, ahora = AHORA } = {}) {
  const haceHoras = h => new Date(ahora - h * 3600000).toISOString();
  const total = 30;
  const medidas = total - sinMedir.length;
  const completa = sinMedir.length === 0;
  const pct = completa ? (100 * dando) / total : null;
  return {
    stale: stale ? true : undefined,
    stale_cause: stale ?? undefined,
    totales: {
      fuentes_gratis: {
        total, medidas, dando, pct, completa, sin_medir: sinMedir, ceros,
        ventana_7d: { total, dando: total, pct: ventanaPct, ceros: [] },
      },
      medicion: { run_id: 'run-fixture', created_at: haceHoras(edadH), medidas, total, completa, sin_medir: sinMedir },
    },
    sources: Array.from({ length: total }, (_, i) => ({ code: `fuente-${i + 1}`, cualificadas: i < dando ? i + 1 : 0 })),
  };
}

const check = (v, id) => v.checks.find(c => c.id === id);

// 1) Pasada sana: cumple, y publica sus números, los ceros y la tabla.
{
  const v = reviewFunnel(embudo(), { now: AHORA });
  assert.equal(v.ok, true, 'una pasada sana tiene que cumplir');
  assert.ok(check(v, 'umbral').detalle.includes('28/30') && check(v, 'umbral').detalle.includes('93,3 %'),
    'el umbral nombra dando/total y el porcentaje con coma decimal');
  assert.ok(v.informe.includes('freelancer-closer, jobicy-marketing'), 'los ceros salen nombrados en el informe');
  assert.ok(v.informe.includes('| fuente-1 | 1 |') && v.informe.includes('| fuente-30 | 0 |'), 'la tabla publica la cifra de cada fuente');
  console.log('PASS  pasada sana: cumple el 80 % y publica ceros y tabla');
}

// 2) 20 de 30 (66,7 %) y la ventana de 7 días también baja: NO cumple, y el detalle lleva la cifra y los ceros.
{
  const v = reviewFunnel(embudo({ dando: 20, ceros: ['a', 'b', 'c'], ventanaPct: 76.7 }), { now: AHORA });
  assert.equal(v.ok, false, '66,7 % no puede cumplir');
  assert.ok(check(v, 'umbral').detalle.includes('NO supera el 80 %') && check(v, 'umbral').detalle.includes('20/30')
    && check(v, 'umbral').detalle.includes('a, b, c'), 'el umbral lo dice con palabras, la cuenta y los ceros');
  assert.equal(check(v, 'ventana_7d').ok, false, 'una ventana de 7 días al 76,7 % tampoco cumple');
  assert.ok(v.informe.includes('Dictamen: **NO cumple**'));
  console.log('PASS  66,7 %: NO cumple, con 20/30, las tres a cero y la ventana en rojo');
}

// 3) Copia vieja del embudo: falla con la causa del motor, no con un cero inventado.
{
  const v = reviewFunnel(embudo({ stale: 'D1 DB is overloaded. Too many resources consumed within a 10 second window.' }), { now: AHORA });
  assert.equal(v.ok, false);
  assert.ok(check(v, 'stale').detalle.includes('D1 DB is overloaded'), 'la causa del motor viaja al dictamen');
  console.log('PASS  copia vieja: falla y cita la causa (D1 sobrecargado)');
}

// 4) Pasada corta: la cobertura insuficiente es un FALLO accionable, no un dato neutral. Sin tasa, con
//    las fuentes sin medir y su causa, el dictamen en rojo y el CLI saliendo en 1.
{
  const sinMedir = [{ code: 'x', causa: 'HTTP 429' }, { code: 'y', causa: 'HTTP 429' }, { code: 'z', causa: 'timeout' }];
  const v = reviewFunnel(embudo({ dando: 27, sinMedir, ceros: [] }), { now: AHORA });
  assert.equal(v.ok, false, 'una pasada corta no puede cumplir');
  const cov = check(v, 'cobertura');
  assert.equal(cov.ok, false, 'la cobertura incompleta es una comprobación en rojo');
  assert.ok(cov.detalle.includes('INCOMPLETA') && cov.detalle.includes('NO se calcula la tasa') && cov.detalle.includes('medir esas fuentes'),
    'la cobertura dice que falta, que sin ella no hay tasa y qué acción toca');
  assert.ok(cov.detalle.includes('x (HTTP 429)') && cov.detalle.includes('z (timeout)'), 'cada fuente sin medir lleva su causa');
  assert.ok(check(v, 'umbral').detalle.includes('sin tasa todavía'), 'sin dato no hay tasa: no se acusa al motor de no superar lo que no se midió');
  assert.ok(v.informe.includes('Dictamen: **NO cumple**'), 'el informe lo dicta en rojo');
  const dir = mkdtempSync(join(tmpdir(), 'revision-corta-'));
  const file = join(dir, 'funnel.json');
  writeFileSync(file, JSON.stringify(embudo({ ahora: Date.now(), dando: 27, sinMedir, ceros: [] })));
  const cli = spawnSync(process.execPath, ['scripts/engine-review.mjs', `--fixture=${file}`], { encoding: 'utf8' });
  rmSync(dir, { recursive: true, force: true });
  assert.equal(cli.status, 1, 'el CLI sale en 1 cuando la cobertura no permite calcular la tasa');
  assert.match(cli.stdout, /cobertura INCOMPLETA/, 'y el motivo del rojo es la cobertura');
  console.log('PASS  pasada 27/30: cobertura INCOMPLETA, sin tasa, dictamen en rojo y CLI en 1');
}

// 5) Pasada de 40 h (el cron recoge cada 6 h): falla por vieja, aunque sus cifras sean buenas.
{
  const v = reviewFunnel(embudo({ edadH: 40 }), { now: AHORA });
  assert.equal(v.ok, false);
  assert.ok(check(v, 'pasada').detalle.includes('40,0 h'), 'la edad se publica');
  console.log('PASS  pasada de 40 h: falla por vieja, aunque sus cifras sean buenas');
}

// 6) El CLI sale en rojo: el dictamen cambia el estado del cron, no se queda en un log.
{
  const dir = mkdtempSync(join(tmpdir(), 'revision-'));
  // El CLI juzga con el reloj real: la pasada del fixture tiene que ser de ahora, no de la fecha fija.
  const ahora = Date.now();
  const run = data => {
    const file = join(dir, 'funnel.json');
    writeFileSync(file, JSON.stringify(data));
    return spawnSync(process.execPath, ['scripts/engine-review.mjs', `--fixture=${file}`], { encoding: 'utf8' });
  };
  const ok = run(embudo({ ahora }));
  assert.equal(ok.status, 0, `una pasada sana tiene que salir 0 (salió ${ok.status}: ${ok.stderr})`);
  const mal = run(embudo({ ahora, dando: 20 }));
  assert.equal(mal.status, 1, `una pasada del 66,7 % tiene que salir 1 (salió ${mal.status})`);
  assert.ok(mal.stdout.includes('NO supera el 80 %'), 'el CLI imprime el motivo del rojo');
  rmSync(dir, { recursive: true, force: true });
  console.log('PASS  CLI: 0 con una pasada sana, 1 con el 66,7 %');
}

console.log('\n6 bloques OK');
