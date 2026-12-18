#!/usr/bin/env node
// La revisión diaria del motor (`scripts/engine-review.mjs`) decide con el embudo real y tiene que decir
// la verdad en los casos que importan: sana, por debajo del umbral, copia vieja, pasada corta, pasada
// vieja, embudo sin gratuitas y lectura con un 503 pasajero. Además, el CLI tiene que salir en rojo: un
// dictamen que no cambia el estado del cron es un adorno.
//
// Sin red: los embudos son fixtures. Uso:
//   node tests/engine/revision.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { reviewFunnel, fetchFunnel } from '../../scripts/engine-review.mjs';

const TEMP = mkdtempSync(join(tmpdir(), 'revision-'));
const AHORA = Date.UTC(2026, 11, 10, 20, 0, 0);
const haceHoras = h => new Date(AHORA - h * 3600000).toISOString();

function embudo({ dando = 28, total = 30, pct = 93.3, completa = true, sinMedir = [], ceros = ['freelancer-closer', 'jobicy-marketing'], edadH = 1, stale = null, ventanaPct = 100, base = AHORA } = {}) {
  return {
    engine: 'closer-ia-ops-engine',
    generated_at: haceHoras(0),
    stale: stale ? true : undefined,
    stale_cause: stale ?? undefined,
    totales: {
      fuentes_gratis: {
        total, medidas: completa ? total : total - sinMedir.length, dando, pct,
        cumple_80: typeof pct === 'number' ? pct > 80 : null,
        cobertura_pct: completa ? 100 : Math.round((100 * (total - sinMedir.length)) / total),
        completa, sin_medir: sinMedir, ceros,
        ventana_7d: { total, dando: total, pct: ventanaPct, cumple: ventanaPct > 80, ceros: [] },
      },
      medicion: {
        run_id: 'run-fixture', created_at: new Date(base - edadH * 3600000).toISOString(), fase: 'done',
        medidas: completa ? total : total - sinMedir.length, total,
        cobertura_pct: completa ? 100 : Math.round((100 * (total - sinMedir.length)) / total),
        completa, sin_medir: sinMedir,
      },
    },
    sources: Array.from({ length: total }, (_, i) => ({ code: `fuente-${i + 1}`, cualificadas: i < dando ? i + 1 : 0 })),
  };
}

const check = (verdict, id) => verdict.checks.find(c => c.id === id);

// 1) Pasada sana: cumple, y lo dice con sus números, los ceros y la tabla.
{
  const v = reviewFunnel(embudo(), { now: AHORA });
  assert.equal(v.ok, true, 'una pasada sana tiene que cumplir');
  assert.ok(check(v, 'umbral').detalle.includes('28/30'), 'el umbral nombra dando/total');
  assert.ok(check(v, 'umbral').detalle.includes('93,3 %'), 'el porcentaje se publica con coma decimal');
  assert.ok(v.informe.includes('Fuentes a cero: freelancer-closer, jobicy-marketing'), 'los ceros salen nombrados, no escondidos');
  assert.ok(v.informe.includes('| fuente-1 | 1 |') && v.informe.includes('| fuente-30 | 0 |'), 'la tabla publica la cifra real de cada fuente');
  console.log('PASS  pasada sana: cumple el 80 % y publica ceros y tabla');
}

// 2) 20 de 30 (66,7 %) y la ventana de 7 días al 76,7 %: NO cumple, y el detalle lleva la cifra y los ceros.
{
  const v = reviewFunnel(embudo({ dando: 20, pct: 66.7, ceros: ['a', 'b', 'c'], ventanaPct: 76.7 }), { now: AHORA });
  assert.equal(v.ok, false, '66,7 % no puede cumplir');
  assert.equal(check(v, 'umbral').ok, false);
  assert.ok(check(v, 'umbral').detalle.includes('NO supera el 80 %'), 'lo dice con palabras, no solo con un booleano');
  assert.ok(check(v, 'umbral').detalle.includes('20/30'), 'y con la cuenta');
  assert.ok(check(v, 'umbral').detalle.includes('a, b, c'), 'y con las fuentes a cero');
  assert.equal(check(v, 'ventana_7d').ok, false, 'una ventana de 7 días al 76,7 % tampoco cumple');
  assert.ok(v.informe.includes('Dictamen: **NO cumple**'));
  console.log('PASS  66,7 %: NO cumple, con 20/30, las tres a cero y la ventana en rojo');
}

// 3) Copia vieja del embudo: falla con la causa del motor, no con un cero inventado.
{
  const v = reviewFunnel(embudo({ stale: 'D1 DB is overloaded. Too many resources consumed within a 10 second window.' }), { now: AHORA });
  assert.equal(v.ok, false);
  assert.equal(check(v, 'stale').ok, false);
  assert.ok(check(v, 'stale').detalle.includes('D1 DB is overloaded'), 'la causa del motor viaja al dictamen');
  console.log('PASS  copia vieja: falla y cita la causa (D1 sobrecargado)');
}

// 4) Pasada corta (27/30): la cobertura insuficiente es un FALLO accionable, no un dato neutral. Sin tasa,
//    con las fuentes sin medir y su causa, el dictamen en rojo y el CLI saliendo en 1.
{
  const sinMedir = [{ code: 'x', causa: 'HTTP 429' }, { code: 'y', causa: 'HTTP 429' }, { code: 'z', causa: 'timeout' }];
  const v = reviewFunnel(embudo({ dando: 27, pct: null, completa: false, sinMedir, ceros: [] }), { now: AHORA });
  assert.equal(v.ok, false, 'una pasada corta no puede cumplir');
  const cov = check(v, 'cobertura');
  assert.equal(cov.ok, false, 'la cobertura incompleta es una comprobación en rojo');
  assert.ok(cov.detalle.includes('INCOMPLETA') && cov.detalle.includes('NO se calcula la tasa') && cov.detalle.includes('medir esas fuentes'),
    'la cobertura dice que falta, que sin ella no hay tasa y qué acción toca');
  assert.ok(cov.detalle.includes('x (HTTP 429)') && cov.detalle.includes('z (timeout)'), 'cada fuente sin medir lleva su causa');
  assert.ok(check(v, 'umbral').detalle.includes('sin tasa todavía'), 'sin dato no hay tasa: no se acusa al motor de no superar lo que no se midió');
  assert.ok(!check(v, 'umbral').detalle.includes('NO supera el 80'), 'una pasada corta no se disfraza de umbral incumplido');
  assert.ok(v.informe.includes('Dictamen: **NO cumple**'), 'el informe lo dicta en rojo');
  const file = join(TEMP, 'corta.json');
  writeFileSync(file, JSON.stringify(embudo({ base: Date.now(), dando: 27, pct: null, completa: false, sinMedir, ceros: [] })));
  const cli = spawnSync(process.execPath, ['scripts/engine-review.mjs', `--fixture=${file}`], { encoding: 'utf8' });
  assert.equal(cli.status, 1, 'el CLI sale en 1 cuando la cobertura no permite calcular la tasa');
  assert.match(cli.stdout, /cobertura INCOMPLETA/, 'y el motivo del rojo es la cobertura');
  console.log('PASS  pasada 27/30: cobertura INCOMPLETA, sin tasa, dictamen en rojo y CLI en 1');
}

// 5) Pasada demasiado vieja: el cron recoge cada 6 h, 40 h sin medir es una parada.
{
  const v = reviewFunnel(embudo({ edadH: 40 }), { now: AHORA });
  assert.equal(v.ok, false);
  assert.equal(check(v, 'pasada').ok, false);
  assert.ok(check(v, 'pasada').detalle.includes('40,0 h'), 'la edad se publica');
  console.log('PASS  pasada de 40 h: falla por vieja, aunque sus cifras sean buenas');
}

// 6) Embudo sin la declaración de gratuitas: un hueco no es un cero y no hay dictamen verde.
{
  const v = reviewFunnel({ stale: false, totales: { medicion: { created_at: new Date(AHORA).toISOString() } } }, { now: AHORA });
  assert.equal(v.ok, false);
  assert.equal(check(v, 'gratuitas').ok, false);
  assert.ok(check(v, 'gratuitas').detalle.includes('fuentes_gratis'), 'la comprobación dice qué falta');
  console.log('PASS  sin fuentes_gratis: falla y nombra el hueco');
}

// 7) El CLI sale en rojo: el dictamen cambia el estado del cron, no se queda en un log. La pasada sana
// usa la hora actual: el CLI dictamina con `Date.now()` y una fecha fija caducaría.
{
  const sano = join(TEMP, 'sano.json');
  const bajo = join(TEMP, 'bajo.json');
  writeFileSync(sano, JSON.stringify(embudo({ base: Date.now() })));
  writeFileSync(bajo, JSON.stringify(embudo({ dando: 20, pct: 66.7, base: Date.now() })));
  const run = file => spawnSync(process.execPath, ['scripts/engine-review.mjs', `--fixture=${file}`], { encoding: 'utf8' });
  const ok = run(sano);
  assert.equal(ok.status, 0, `una pasada sana tiene que salir 0 (salió ${ok.status}: ${ok.stderr})`);
  const mal = run(bajo);
  assert.equal(mal.status, 1, `una pasada del 66,7 % tiene que salir 1 (salió ${mal.status})`);
  assert.ok(mal.stdout.includes('NO supera el 80 %'), 'el CLI imprime el motivo del rojo');
  console.log('PASS  CLI: 0 con una pasada sana, 1 con el 66,7 %');
}

// 8) Lectura del motor con un 503 pasajero: se reintenta y devuelve el embudo bueno; un 4xx no se
//    reintenta y un 503 persistente sale con su causa. Sin red: `fetch` se sustituye por un doble.
{
  const realFetch = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async () => { calls += 1; if (calls === 1) return new Response('', { status: 503 }); return Response.json(embudo({ base: Date.now() })); };
    const payload = await fetchFunnel('https://motor.test', { attempts: 3, waitMs: 1, timeoutMs: 1000 });
    assert.equal(calls, 2, 'un 503 pasajero se reintenta una vez');
    assert.ok(payload.totales?.fuentes_gratis, 'devuelve el embudo bueno');
    calls = 0;
    globalThis.fetch = async () => { calls += 1; return new Response('', { status: 404 }); };
    await assert.rejects(() => fetchFunnel('https://motor.test', { attempts: 3, waitMs: 1, timeoutMs: 1000 }), /HTTP 404/);
    assert.equal(calls, 1, 'un 404 no se reintenta');
    calls = 0;
    globalThis.fetch = async () => { calls += 1; return new Response('', { status: 503 }); };
    await assert.rejects(() => fetchFunnel('https://motor.test', { attempts: 3, waitMs: 1, timeoutMs: 1000 }), /HTTP 503/);
    assert.equal(calls, 3, 'un 503 persistente se intenta 3 veces y falla');
    console.log('PASS  lectura del motor: 503 pasajero se reintenta, 404 no y 503 persistente falla');
  } finally { globalThis.fetch = realFetch; }
}

rmSync(TEMP, { recursive: true, force: true });
console.log('\n8 bloques OK');
