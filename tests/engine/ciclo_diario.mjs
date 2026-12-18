#!/usr/bin/env node
// El ciclo diario no interactivo (`scripts/ciclo-diario.mjs`) tiene que decir la verdad y cambiar
// el estado del cron: cifra exacta, umbral estricto > 80 %, cobertura completa, caso por debajo
// del 80 % en rojo, fallo claro si falta ENGINE_URL, recogida autenticada y docs idempotentes.
//
// Sin red: los embudos son fixtures y la recogida usa un fetch simulado. Uso:
//   node --experimental-strip-types tests/engine/ciclo_diario.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  AJUSTES_ANTES_CERO, LINEA_BASE, collectFree, evaluateCycle, needsCollection,
  renderCicloBlock, renderRegistroSection, renderReport, updateDocsFiles,
} from '../../scripts/ciclo-diario.mjs';

const TEMP = mkdtempSync(join(tmpdir(), 'ciclo-diario-'));
const AHORA = Date.UTC(2026, 11, 18, 17, 30, 0);
const haceHoras = h => new Date(AHORA - h * 3600000).toISOString();
const CLI = 'scripts/ciclo-diario.mjs';

const SANAS = [
  { code: 'freelancer-closer', cualificadas: 4, revisadas: 4, run_status: 'completed' },
  { code: 'remotojob', cualificadas: 9, revisadas: 14, run_status: 'completed' },
  { code: 'jobicy-marketing', cualificadas: 4, revisadas: 9, run_status: 'completed' },
  { code: 'remoteok', cualificadas: 0, revisadas: 99, run_status: 'completed' },
  ...Array.from({ length: 26 }, (_, i) => ({ code: `fuente-${i + 1}`, cualificadas: (i % 5) + 1, revisadas: 10, run_status: 'completed' })),
];

function fuentes({ dando = 20, total = 30, ceros = ['a', 'b', 'c'] } = {}) {
  return Array.from({ length: total }, (_, i) => {
    const code = ceros[i] ?? (i < dando ? `dando-${i + 1}` : `cero-${i + 1}`);
    return { code, cualificadas: i < dando ? 1 : 0, revisadas: 10, run_status: 'completed' };
  });
}

function embudo({ dando = 29, total = 30, pct = 96.7, completa = true, sinMedir = [], ceros = ['remoteok'], edadH = 1, stale = null, ventanaPct = 100, sources = SANAS, base = AHORA } = {}) {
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
    sources,
  };
}

function cli(args, env = process.env) {
  return spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', cwd: process.cwd(), env });
}

// 1) Pasada sana: cifra exacta, recuperadas y acción del cero.
{
  const v = evaluateCycle(embudo(), { now: AHORA });
  assert.equal(v.ok, true);
  assert.equal(v.gratis.pct, 96.7);
  assert.equal(v.recoveredAjustes.length, 3, 'tres fuentes pasaron de 0 a >0 en los ajustes del 18-dic');
  assert.equal(v.recoveredBaseline.length, 2, 'frente a la línea base 27/30 se recuperaron dos');
  assert.deepEqual(v.recoveredAjustes.map(a => a.code), AJUSTES_ANTES_CERO.map(a => a.code));
  assert.equal(v.zeros.length, 1); assert.equal(v.zeros[0].code, 'remoteok');
  assert.match(v.zeros[0].accion, /NO_DEMAND/);
  const report = renderReport(v, { now: AHORA });
  assert.match(report, /% de fuentes gratuitas dando ofertas: 96,7 % \(29\/30\)/);
  assert.match(report, /Gratuitas que antes no daban y ahora sí: \*\*3\*\*/);
  assert.match(report, new RegExp(`Frente a la línea base \`${LINEA_BASE.run_id}\` \\(27/30\\): \\*\\*2\\*\\*`));
  assert.match(report, /Dictamen: \*\*cumple\*\*/);
  assert.match(renderCicloBlock(v, { now: AHORA }), /## 2026-12-18 · ciclo diario automático/);
  assert.match(renderRegistroSection(v, { now: AHORA }), /29 con al menos una oferta cualificada = 96,7 %/);
  console.log('PASS  pasada sana: 29/30 = 96,7 %, tres recuperadas, dos frente a la base y remoteok con su acción');
}

// 2) Por debajo del 80 %: falla, lo escribe y el CLI sale en 1.
{
  const sources = fuentes({ dando: 20, total: 30, ceros: ['a', 'b', 'c'] });
  const v = evaluateCycle(embudo({ dando: 20, pct: 66.7, ceros: ['a', 'b', 'c'], sources }), { now: AHORA });
  assert.equal(v.ok, false);
  const umbral = v.checks.find(c => c.id === 'umbral');
  assert.equal(umbral.ok, false);
  assert.match(umbral.detalle, /20\/30/);
  assert.match(umbral.detalle, /NO supera el 80 %/);
  const report = renderReport(v, { now: AHORA });
  assert.match(report, /NO cumple/);
  assert.match(report, /\*\*FALLO:\*\*/);
  assert.match(report, /66,7 %/);
  const file = join(TEMP, 'bajo.json');
  writeFileSync(file, JSON.stringify(embudo({ base: Date.now(), dando: 20, pct: 66.7, ceros: ['a', 'b', 'c'], sources })));
  const out = cli([`--fixture=${file}`, '--no-write']);
  assert.equal(out.status, 1, 'el CLI sale en 1 cuando no se cumple el umbral');
  assert.match(out.stdout, /NO cumple/);
  assert.match(out.stderr, /::error::Ciclo diario NO cumple/);
  console.log('PASS  66,7 %: NO cumple, el informe lleva FALLO y el CLI sale en 1');
}

// 3) Cobertura incompleta: sin tasa inventada, fallo accionable y CLI en 1.
{
  const sinMedir = [{ code: 'x', causa: 'HTTP 429' }];
  const v = evaluateCycle(embudo({ dando: 27, pct: null, completa: false, sinMedir, ceros: [] }), { now: AHORA });
  assert.equal(v.ok, false);
  const cov = v.checks.find(c => c.id === 'cobertura');
  assert.equal(cov.ok, false);
  assert.match(cov.detalle, /INCOMPLETA/);
  assert.match(cov.detalle, /x \(HTTP 429\)/);
  const umbral = v.checks.find(c => c.id === 'umbral');
  assert.equal(umbral.ok, false);
  assert.match(umbral.detalle, /sin tasa todavía/);
  const file = join(TEMP, 'corta.json');
  writeFileSync(file, JSON.stringify(embudo({ base: Date.now(), dando: 27, pct: null, completa: false, sinMedir, ceros: [] })));
  assert.equal(cli([`--fixture=${file}`, '--no-write']).status, 1);
  console.log('PASS  cobertura incompleta: sin tasa, fuente sin medir nombrada y CLI en 1');
}

// 4) Copia vieja: falla con la causa, no con un cero inventado.
{
  const v = evaluateCycle(embudo({ stale: 'D1 DB is overloaded.' }), { now: AHORA });
  assert.equal(v.ok, false);
  assert.match(v.checks.find(c => c.id === 'stale').detalle, /D1 DB is overloaded/);
  assert.match(renderReport(v, { now: AHORA }), /NO cumple/);
  console.log('PASS  copia vieja: falla y cita la causa del motor');
}

// 5) Falta ENGINE_URL: falla en claro (código 2), sin escribir docs ni inventar datos.
{
  const env = { ...process.env, ENGINE_URL: '', COLLECT_TOKEN: '' };
  const out = cli(['--no-write'], env);
  assert.equal(out.status, 2);
  assert.match(out.stderr, /Falta ENGINE_URL/);
  console.log('PASS  falta ENGINE_URL: error claro y código 2');
}

// 6) Decisión de recogida: una pasada fresca se reutiliza; una vieja o ausente se recoge.
{
  assert.equal(needsCollection(embudo({ edadH: 1 }), { now: AHORA }), false);
  assert.equal(needsCollection(embudo({ edadH: 7 }), { now: AHORA }), true);
  assert.equal(needsCollection({ totales: { medicion: null } }, { now: AHORA }), true);
  console.log('PASS  recogida: fresca se reutiliza; vieja o sin pasada se recoge');
}

// 7) La recogida usa POST autenticado y declara el fallo HTTP.
{
  let seen = null;
  const body = await collectFree('https://engine.test', 'token-de-prueba', {
    fetchImpl: async (url, options) => {
      seen = { url, options };
      return new Response(JSON.stringify({ run_id: 'run-mock' }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  assert.equal(body.run_id, 'run-mock');
  assert.match(seen.url, /\/api\/collect\?scope=free$/);
  assert.equal(seen.options.method, 'POST');
  assert.equal(seen.options.headers['X-Collect-Token'], 'token-de-prueba');
  await assert.rejects(
    collectFree('https://engine.test', 'token-de-prueba', { fetchImpl: async () => new Response('caído', { status: 503 }) }),
    /HTTP 503/,
  );
  console.log('PASS  recogida: POST /api/collect?scope=free con X-Collect-Token y HTTP 503 declarado');
}

// 8) Docs: se insertan, se reemplazan en la misma fecha y conservan el histórico.
{
  const cicloPath = join(TEMP, 'CICLO_DIARIO.md');
  const registroPath = join(TEMP, 'REGISTRO_FUENTES.md');
  writeFileSync(cicloPath, '# Registro del ciclo diario\n\nIntro.\n\n## 2026-12-17 · ciclo anterior\n\nTexto previo.\n');
  writeFileSync(registroPath, '# Registro de fuentes\n\nIntro.\n\n## Motor gratuito: términos y filtros medidos (2026-12-18)\n\nTabla previa.\n');
  const v = evaluateCycle(embudo(), { now: AHORA });
  const first = updateDocsFiles({ cicloPath, registroPath, result: v, now: AHORA });
  assert.deepEqual(first, { cicloChanged: true, registroChanged: true });
  const second = updateDocsFiles({ cicloPath, registroPath, result: v, now: AHORA });
  assert.deepEqual(second, { cicloChanged: false, registroChanged: false });
  const ciclo = readFileSync(cicloPath, 'utf8');
  const registro = readFileSync(registroPath, 'utf8');
  assert.equal((ciclo.match(/## 2026-12-18 · ciclo diario automático/g) ?? []).length, 1);
  assert.ok(ciclo.includes('## 2026-12-17 · ciclo anterior'), 'no borra el bloque anterior');
  assert.ok(ciclo.indexOf('## 2026-12-18') < ciclo.indexOf('## 2026-12-17'), 'el nuevo va arriba');
  assert.equal((registro.match(/## Última medición automática del motor gratuito/g) ?? []).length, 1);
  assert.ok(registro.includes('## Motor gratuito: términos y filtros medidos'), 'conserva la tabla histórica');
  assert.ok(registro.includes('29 con al menos una oferta cualificada = 96,7 %'));
  console.log('PASS  docs: bloque nuevo arriba, reemplazo idempotente y histórico intacto');
}

// 9) El caso de fallo también deja constancia en los docs.
{
  const cicloPath = join(TEMP, 'CICLO_FALLO.md');
  const registroPath = join(TEMP, 'REGISTRO_FALLO.md');
  writeFileSync(cicloPath, '# Registro del ciclo diario\n\nIntro.\n\n## 2026-12-17 · anterior\n\nTexto.\n');
  writeFileSync(registroPath, '# Registro de fuentes\n\nIntro.\n\n## Motor gratuito: términos y filtros medidos\n\nTabla.\n');
  const v = evaluateCycle(embudo({ dando: 20, pct: 66.7, ceros: ['a', 'b', 'c'], sources: fuentes({ dando: 20, total: 30, ceros: ['a', 'b', 'c'] }) }), { now: AHORA });
  updateDocsFiles({ cicloPath, registroPath, result: v, now: AHORA });
  assert.match(readFileSync(cicloPath, 'utf8'), /\*\*FALLO:\*\*/);
  assert.match(readFileSync(registroPath, 'utf8'), /\*\*FALLO:\*\*/);
  assert.match(readFileSync(cicloPath, 'utf8'), /NO cumple/);
  console.log('PASS  fallo <80 %: queda escrito en CICLO_DIARIO y REGISTRO_FUENTES');
}

rmSync(TEMP, { recursive: true, force: true });
console.log('\n9/9 bloques OK');
