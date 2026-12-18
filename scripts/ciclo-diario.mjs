#!/usr/bin/env node
// Ciclo diario SOFIA no interactivo: mide las fuentes gratuitas del motor, aplica el umbral
// estricto del propietario (> 80 % dando ofertas), actualiza `docs/ops/CICLO_DIARIO.md` y
// `docs/ops/REGISTRO_FUENTES.md`, y deja un informe con la cifra exacta.
//
// No depende de Claude ni de una sesión abierta. Lo invoca `.github/workflows/ciclo-diario.yml`
// con `ENGINE_URL` y `COLLECT_TOKEN` (secrets del repo). Si faltan credenciales o el motor no
// responde, falla en claro (código 2) y no inventa datos. Si el umbral no se cumple, actualiza
// igualmente los docs con el fallo y sale con código 1 para que el job quede rojo.
//
// Uso:
//   npm run ciclo-diario                         # motor real; recoge si la pasada tiene > 6 h
//   npm run ciclo-diario -- --collect            # fuerza una recogida gratuita antes de medir
//   npm run ciclo-diario -- --no-collect         # solo lectura de la última pasada
//   npm run ciclo-diario -- --fixture=funnel.json --no-write
//   npm run ciclo-diario -- --out=informe.md
//
// Solo toca el motor gratuito y los dos documentos de operación. No escribe en Supabase, no
// gasta en proveedores de pago y no envía mensajes.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fetchFunnel } from './engine-review.mjs';

export const OBJETIVO_PCT = 80;
export const MAX_EDAD_RECOGIDA_H = 6;
export const MAX_EDAD_PASADA_H = 26;
const UA = 'closer-ciclo-diario/1.0 (+https://github.com/torrealex97-star/career-platform)';
const USO = 'Uso: node scripts/ciclo-diario.mjs [--fixture=funnel.json] [--out=informe.md] [--collect|--no-collect] [--no-write]';

// Línea base documentada del 18-dic (antes de los ajustes de términos/filtros): 27/30 = 90,0 %,
// con tres ceros. Sirve para contar cuántas gratuitas que antes no daban ahora sí dan.
export const LINEA_BASE = {
  run_id: 'run-363d9b37',
  dando: 27,
  total: 30,
  pct: 90.0,
  ceros: ['freelancer-closer', 'remotojob', 'remoteok'],
};

// Fuentes que estaban a 0 en la medición previa a los ajustes del 18-dic y que el ciclo vigila
// para dejar constancia de cuántas pasaron a dar ofertas. `jobicy-marketing` estaba a 0 en
// `run-9ae57db1`; las otras dos, en la línea base `run-363d9b37`.
export const AJUSTES_ANTES_CERO = [
  { code: 'freelancer-closer', antes: 0, antes_run: 'run-363d9b37', nota: 'términos comercial/ventas' },
  { code: 'remotojob', antes: 0, antes_run: 'run-363d9b37', nota: 'búsqueda ?s=ventas|comercial|closer' },
  { code: 'jobicy-marketing', antes: 0, antes_run: 'run-9ae57db1', nota: 'tag=spanish&count=50' },
];

// Acción registrada para un cero conocido. Un cero no se esconde ni se saca del denominador.
export const ACCIONES_CERO = {
  remoteok: 'Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).',
};

const num = v => v === null || v === undefined ? '—' : v;
const fmtPct = v => v === null || v === undefined ? '—' : `${Number(v).toFixed(1).replace('.', ',')} %`;
const stamp = ms => new Date(ms).toISOString().replace('T', ' ').slice(0, 16) + 'Z';
const fecha = ms => new Date(ms).toISOString().slice(0, 10);

function zeroAction(code) {
  return ACCIONES_CERO[code] ?? `Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.`;
}

export function needsCollection(funnel, { now = Date.now(), maxEdadHoras = MAX_EDAD_RECOGIDA_H } = {}) {
  const created = funnel?.totales?.medicion?.created_at;
  if (!created) return true;
  const ageH = (now - Date.parse(created)) / 3600000;
  return !(ageH <= maxEdadHoras);
}

export function evaluateCycle(funnel, { now = Date.now(), objetivo = OBJETIVO_PCT } = {}) {
  const gratis = funnel?.totales?.fuentes_gratis ?? null;
  const medicion = funnel?.totales?.medicion ?? null;
  const ventana = gratis?.ventana_7d ?? null;
  const checks = [];
  const add = (id, ok, detalle) => checks.push({ id, ok, detalle });

  add('stale', !funnel?.stale,
    funnel?.stale ? `la copia está vieja: ${funnel.stale_cause ?? 'sin causa declarada'}` : 'el embudo se leyó ahora');

  if (!gratis) {
    add('gratuitas', false, 'el embudo no trae `totales.fuentes_gratis`');
    return {
      ok: false, checks, gratis: null, medicion, ventana: null, sources: [],
      recoveredBaseline: [], recoveredAjustes: [], zeros: [], sinMedir: [], collect: null,
    };
  }

  if (!medicion?.created_at) {
    add('pasada', false, 'la pasada no declara `created_at`: no se puede decir de cuándo es la cifra');
  } else {
    const edadH = (now - Date.parse(medicion.created_at)) / 3600000;
    add('pasada', edadH <= MAX_EDAD_PASADA_H,
      `pasada ${medicion.run_id ?? '—'} de ${medicion.created_at} (hace ${edadH.toFixed(1).replace('.', ',')} h; tope ${MAX_EDAD_PASADA_H} h)`);
  }

  const sinMedir = Array.isArray(gratis.sin_medir) ? gratis.sin_medir : [];
  const completa = gratis.completa === true && sinMedir.length === 0;
  add('cobertura', completa,
    completa
      ? `${num(gratis.medidas)}/${num(gratis.total)} medidas (${fmtPct(gratis.cobertura_pct)})`
      : `cobertura INCOMPLETA: sin medir ${sinMedir.length} de ${num(gratis.total)} — ${sinMedir.map(e => `${e.code} (${e.causa ?? 'sin causa'})`).join('; ') || `cobertura ${fmtPct(gratis.cobertura_pct)}`}. Sin cobertura completa NO se calcula la tasa: la acción es medir esas fuentes`);

  const sinTasa = typeof gratis.pct !== 'number';
  const cumplePct = !sinTasa && gratis.pct > objetivo;
  add('umbral', cumplePct,
    cumplePct
      ? `${num(gratis.dando)}/${num(gratis.total)} gratuitas dando ofertas = ${fmtPct(gratis.pct)} > ${objetivo} %`
      : sinTasa
        ? `sin tasa todavía: ${num(gratis.dando)}/${num(gratis.total)} gratuitas dando y ${sinMedir.length} sin medir — la tasa exige el catálogo entero`
        : `${num(gratis.dando)}/${num(gratis.total)} gratuitas dando ofertas = ${fmtPct(gratis.pct)} y NO supera el ${objetivo} % — a cero: ${(gratis.ceros ?? []).join(', ') || 'sin declarar'}`);

  const cumpleVentana = typeof ventana?.pct === 'number' && ventana.pct > objetivo;
  add('ventana_7d', cumpleVentana,
    cumpleVentana
      ? `${num(ventana.dando)}/${num(ventana.total)} en 7 días = ${fmtPct(ventana.pct)} > ${objetivo} %`
      : `${num(ventana?.dando)}/${num(ventana?.total)} en 7 días = ${fmtPct(ventana?.pct)} y NO supera el ${objetivo} %${(ventana?.ceros ?? []).length ? ` — a cero: ${ventana.ceros.join(', ')}` : ''}`);

  const sources = (Array.isArray(funnel?.sources) ? funnel.sources : [])
    .filter(s => s?.code)
    .map(s => ({
      code: s.code,
      name: s.name ?? null,
      cualificadas: typeof s.cualificadas === 'number' ? s.cualificadas : null,
      revisadas: typeof s.revisadas === 'number' ? s.revisadas : null,
      run_status: s.run_status ?? null,
    }))
    .sort((a, b) => (b.cualificadas ?? -1) - (a.cualificadas ?? -1) || a.code.localeCompare(b.code));
  const byCode = new Map(sources.map(s => [s.code, s]));

  const recoveredBaseline = LINEA_BASE.ceros
    .filter(code => (byCode.get(code)?.cualificadas ?? 0) > 0)
    .map(code => ({ code, antes: 0, ahora: byCode.get(code).cualificadas }));
  const recoveredAjustes = AJUSTES_ANTES_CERO
    .map(a => ({ ...a, ahora: byCode.get(a.code)?.cualificadas ?? null }))
    .filter(a => (a.ahora ?? 0) > 0);

  const zeros = (Array.isArray(gratis.ceros) ? gratis.ceros : []).map(code => ({ code, accion: zeroAction(code) }));
  const sinMedirDetalle = sinMedir.map(e => ({
    code: e.code,
    causa: e.causa ?? 'sin causa declarada',
    accion: 'Reintentar la fuente en la siguiente pasada y, si sigue sin medir, diagnosticar acceso/consulta; no se cuenta como cero ni se omite del denominador.',
  }));

  const ok = checks.every(c => c.ok);
  return {
    ok, checks, gratis, medicion, ventana, sources,
    recoveredBaseline, recoveredAjustes, zeros, sinMedir: sinMedirDetalle, collect: null,
  };
}

function recoveredText(result) {
  const ajustes = result.recoveredAjustes.map(a => `${a.code} ${a.antes}→${a.ahora}`).join(', ');
  const base = result.recoveredBaseline.map(a => a.code).join(', ');
  return {
    ajustes: `**${result.recoveredAjustes.length}**${ajustes ? ` (${ajustes})` : ''}`,
    base: `**${result.recoveredBaseline.length}**${base ? ` (${base})` : ''}`,
  };
}

function failureText(result) {
  const failed = result.checks.filter(c => !c.ok).map(c => `${c.id}: ${c.detalle}`);
  return failed.length ? failed.join(' | ') : 'sin causa declarada';
}

export function renderReport(result, { now = Date.now(), objetivo = OBJETIVO_PCT } = {}) {
  const { gratis, medicion, ventana, checks, ok, zeros, sinMedir, sources, collect } = result;
  const rec = recoveredText(result);
  const lines = [];
  const marca = v => v ? '✅' : '❌';
  lines.push(`## Ciclo diario SOFIA — ${stamp(now)}`, '');
  lines.push(`Objetivo del propietario: **más del ${objetivo} %** de las fuentes gratuitas activas dando al menos una oferta cualificada.`, '');
  lines.push(`- **% de fuentes gratuitas dando ofertas: ${fmtPct(gratis?.pct)} (${num(gratis?.dando)}/${num(gratis?.total)})**`);
  lines.push(`- Cobertura: ${num(gratis?.medidas)}/${num(gratis?.total)} medidas (${fmtPct(gratis?.cobertura_pct)}) · completa: ${gratis?.completa === true ? 'sí' : 'no'}`);
  lines.push(`- Pasada: \`${medicion?.run_id ?? '—'}\` · ${medicion?.created_at ?? '—'} · fase: ${medicion?.fase ?? '—'}`);
  lines.push(`- Ventana de 7 días: ${num(ventana?.dando)}/${num(ventana?.total)} = ${fmtPct(ventana?.pct)}`);
  lines.push(`- Recogida: ${collect?.ran ? `lanzada (${collect.run_id ?? 'sin run_id'})` : `no lanzada (${collect?.reason ?? 'sin dato'})`}`);
  lines.push(`- Gratuitas que antes no daban y ahora sí: ${rec.ajustes}`);
  lines.push(`- Frente a la línea base \`${LINEA_BASE.run_id}\` (${LINEA_BASE.dando}/${LINEA_BASE.total}): ${rec.base} recuperadas`);
  lines.push(`- Fuentes a cero: ${zeros.length ? zeros.map(z => z.code).join(', ') : 'ninguna'}`);
  for (const z of zeros) lines.push(`  - \`${z.code}\`: ${z.accion}`);
  lines.push(`- Sin medir: ${sinMedir.length ? sinMedir.map(s => `${s.code} (${s.causa})`).join('; ') : 'ninguna'}`);
  for (const s of sinMedir) lines.push(`  - \`${s.code}\`: ${s.accion}`);
  lines.push('');
  for (const c of checks) lines.push(`- ${marca(c.ok)} **${c.id}**: ${c.detalle}`);
  lines.push('');
  if (sources.length) {
    lines.push('| Fuente | Cualificadas | Revisadas | Estado |', '|---|---|---|---|');
    for (const s of sources) lines.push(`| ${s.code} | ${num(s.cualificadas)} | ${num(s.revisadas)} | ${s.run_status ?? '—'} |`);
    lines.push('');
  }
  lines.push(`Dictamen: **${ok ? 'cumple' : 'NO cumple'}**.`, '');
  if (!ok) {
    lines.push(`**FALLO:** el ciclo diario NO cumple el umbral del ${objetivo} % o no puede medir con garantías: ${failureText(result)}.`, '');
    lines.push('**Acción:** el workflow queda en rojo y el siguiente ciclo debe diagnosticar las fuentes a cero o sin medir; no se baja el listón ni se retiran fuentes del denominador.', '');
  }
  return lines.join('\n');
}

export function renderCicloBlock(result, { now = Date.now(), objetivo = OBJETIVO_PCT } = {}) {
  const { gratis, medicion, ventana, ok, zeros, sinMedir, sources, collect } = result;
  const rec = recoveredText(result);
  const lines = [];
  lines.push(`## ${fecha(now)} · ciclo diario automático (${medicion?.run_id ?? 'sin pasada'})`, '');
  lines.push('- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).');
  lines.push(`- **% de fuentes gratuitas dando ofertas: ${fmtPct(gratis?.pct)} (${num(gratis?.dando)}/${num(gratis?.total)})** · N=${num(gratis?.total)} activas · ${num(gratis?.medidas)}/${num(gratis?.total)} medidas · \`cumple: ${gratis?.cumple_80 === true}\` · ventana 7 días ${num(ventana?.dando)}/${num(ventana?.total)} = ${fmtPct(ventana?.pct)}.`);
  lines.push(`- **Pasada:** \`${medicion?.run_id ?? '—'}\` · ${medicion?.created_at ?? '—'} · completa: ${gratis?.completa === true ? 'sí' : 'no'} · recogida: ${collect?.ran ? `lanzada (${collect.run_id ?? 'sin run_id'})` : `no lanzada (${collect?.reason ?? 'sin dato'})`}.`);
  lines.push(`- **Gratuitas que antes no daban y ahora sí:** ${rec.ajustes}. Frente a la línea base \`${LINEA_BASE.run_id}\` (${LINEA_BASE.dando}/${LINEA_BASE.total}): ${rec.base} recuperadas.`);
  lines.push(`- **Fuentes a cero:** ${zeros.length ? zeros.map(z => `\`${z.code}\``).join(', ') : 'ninguna'}.`);
  for (const z of zeros) lines.push(`  - \`${z.code}\`: ${z.accion}`);
  lines.push(`- **Sin medir:** ${sinMedir.length ? sinMedir.map(s => `\`${s.code}\` (${s.causa})`).join('; ') : 'ninguna'}.`);
  lines.push(`- **Dictamen:** ${ok ? 'cumple' : '**NO cumple**'}.`);
  if (!ok) lines.push(`- **FALLO:** ${failureText(result)}. Acción: job en rojo y diagnóstico de las fuentes a cero/sin medir en el siguiente ciclo; no se baja el listón ni se retiran fuentes del denominador.`);
  if (sources.length) {
    lines.push('', '| Fuente | Cualificadas | Revisadas |', '|---|---|---|');
    for (const s of sources) lines.push(`| ${s.code} | ${num(s.cualificadas)} | ${num(s.revisadas)} |`);
  }
  return lines.join('\n');
}

export function renderRegistroSection(result, { now = Date.now(), objetivo = OBJETIVO_PCT } = {}) {
  const { gratis, medicion, ventana, ok, zeros } = result;
  const rec = recoveredText(result);
  const lines = [];
  lines.push(`## Última medición automática del motor gratuito (${fecha(now)})`, '');
  lines.push(`Medido por \`npm run ciclo-diario\` (*verified* contra el motor real, pasada \`${medicion?.run_id ?? '—'}\`, ${medicion?.created_at ?? '—'}): **N=${num(gratis?.total)} fuentes gratuitas activas, ${num(gratis?.medidas)}/${num(gratis?.total)} medidas (cobertura ${fmtPct(gratis?.cobertura_pct)}), ${num(gratis?.dando)} con al menos una oferta cualificada = ${fmtPct(gratis?.pct)}** (umbral estricto > ${objetivo} %, \`cumple: ${ok}\`). Ventana de 7 días: ${num(ventana?.dando)}/${num(ventana?.total)} = ${fmtPct(ventana?.pct)}.`);
  lines.push('');
  lines.push(`- **Gratuitas que antes no daban y ahora sí:** ${rec.ajustes}. Frente a la línea base \`${LINEA_BASE.run_id}\` (${LINEA_BASE.dando}/${LINEA_BASE.total}): ${rec.base} recuperadas.`);
  lines.push(`- **Fuentes a cero:** ${zeros.length ? zeros.map(z => `\`${z.code}\``).join(', ') : 'ninguna'}.`);
  for (const z of zeros) lines.push(`  - \`${z.code}\`: ${z.accion}`);
  if (!ok) lines.push(`- **FALLO:** ${failureText(result)}. El workflow queda en rojo; no se baja el listón ni se retiran fuentes del denominador.`);
  return lines.join('\n');
}

function upsertSection(content, headingPrefix, section, insertBeforePrefix = null) {
  const start = content.indexOf(headingPrefix);
  if (start !== -1) {
    const next = content.indexOf('\n## ', start + headingPrefix.length);
    const end = next === -1 ? content.length : next + 1;
    return content.slice(0, start) + section.trimEnd() + (next === -1 ? '\n' : '\n\n') + content.slice(end);
  }
  let at = insertBeforePrefix ? content.indexOf(insertBeforePrefix) : -1;
  if (at === -1) at = content.indexOf('\n## ');
  if (at === -1) return content.trimEnd() + '\n\n' + section.trimEnd() + '\n';
  if (content[at] === '\n') at += 1;
  return content.slice(0, at) + section.trimEnd() + '\n\n' + content.slice(at);
}

export function updateDocsFiles({ cicloPath, registroPath, result, now = Date.now(), objetivo = OBJETIVO_PCT }) {
  const cicloBefore = readFileSync(cicloPath, 'utf8');
  const registroBefore = readFileSync(registroPath, 'utf8');
  const cicloAfter = upsertSection(
    cicloBefore,
    `## ${fecha(now)} · ciclo diario automático`,
    renderCicloBlock(result, { now, objetivo }),
  );
  const registroAfter = upsertSection(
    registroBefore,
    '## Última medición automática del motor gratuito',
    renderRegistroSection(result, { now, objetivo }),
    '## Motor gratuito: términos y filtros medidos',
  );
  const cicloChanged = cicloAfter !== cicloBefore;
  const registroChanged = registroAfter !== registroBefore;
  if (cicloChanged) writeFileSync(cicloPath, cicloAfter);
  if (registroChanged) writeFileSync(registroPath, registroAfter);
  return { cicloChanged, registroChanged };
}

export async function collectFree(engineUrl, token, { fetchImpl = fetch, timeoutMs = 780000 } = {}) {
  if (!token) throw new Error('Falta COLLECT_TOKEN: no se puede lanzar la recogida gratuita.');
  const url = `${engineUrl.replace(/\/$/, '')}/api/collect?scope=free`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { 'X-Collect-Token': token, 'User-Agent': UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let body = null;
  try { body = JSON.parse(text); } catch { /* respuesta no JSON */ }
  if (!res.ok) {
    const detail = body?.detail ? `: ${body.detail}` : '';
    throw new Error(`POST /api/collect?scope=free → HTTP ${res.status}${detail}`);
  }
  if (body?.error) throw new Error(`POST /api/collect?scope=free → ${body.error}`);
  return body ?? {};
}

function parseArgs(argv) {
  const args = { fixture: null, out: null, noWrite: false, collect: false, noCollect: false };
  for (const arg of argv) {
    if (arg.startsWith('--fixture=')) args.fixture = arg.slice('--fixture='.length);
    else if (arg.startsWith('--out=')) args.out = arg.slice('--out='.length);
    else if (arg === '--no-write') args.noWrite = true;
    else if (arg === '--collect') args.collect = true;
    else if (arg === '--no-collect') args.noCollect = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`opción desconocida: ${arg}`);
  }
  if (args.collect && args.noCollect) throw new Error('no se pueden usar --collect y --no-collect a la vez');
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USO);
    return 0;
  }
  const now = Date.now();
  let funnel;
  let collect = null;

  if (args.fixture) {
    funnel = JSON.parse(readFileSync(args.fixture, 'utf8'));
    collect = { ran: false, reason: 'fixture (sin red)' };
  } else {
    const engineUrl = process.env.ENGINE_URL;
    if (!engineUrl) throw new Error('Falta ENGINE_URL: el ciclo diario no puede medir sin el motor.');
    const token = process.env.COLLECT_TOKEN || '';
    const runCollect = async () => {
      const body = await collectFree(engineUrl, token);
      return { ran: true, run_id: body?.run_id ?? null };
    };

    if (args.collect) {
      collect = await runCollect();
      funnel = await fetchFunnel(engineUrl);
    } else if (args.noCollect) {
      funnel = await fetchFunnel(engineUrl);
      collect = { ran: false, reason: '--no-collect (solo lectura)' };
    } else {
      try {
        funnel = await fetchFunnel(engineUrl);
      } catch (error) {
        if (!token) throw error;
        collect = await runCollect();
        funnel = await fetchFunnel(engineUrl);
      }
      if (!collect) {
        if (needsCollection(funnel, { now })) {
          if (!token) throw new Error(`La última pasada tiene más de ${MAX_EDAD_RECOGIDA_H} h y falta COLLECT_TOKEN: no se puede actualizar el estado.`);
          collect = await runCollect();
          funnel = await fetchFunnel(engineUrl);
        } else {
          const created = funnel?.totales?.medicion?.created_at;
          const ageH = created ? ((Date.now() - Date.parse(created)) / 3600000).toFixed(1) : '—';
          collect = { ran: false, reason: `pasada reciente (${ageH} h ≤ ${MAX_EDAD_RECOGIDA_H} h)` };
        }
      }
    }
  }

  const result = evaluateCycle(funnel, { now: Date.now(), objetivo: OBJETIVO_PCT });
  result.collect = collect;
  const report = renderReport(result, { now: Date.now(), objetivo: OBJETIVO_PCT });
  console.log(report);
  if (args.out) writeFileSync(args.out, report + '\n');
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) writeFileSync(summary, report + '\n', { flag: 'a' });

  if (!args.noWrite) {
    const docs = updateDocsFiles({
      cicloPath: 'docs/ops/CICLO_DIARIO.md',
      registroPath: 'docs/ops/REGISTRO_FUENTES.md',
      result, now: Date.now(), objetivo: OBJETIVO_PCT,
    });
    console.log(`Docs actualizados: CICLO_DIARIO=${docs.cicloChanged ? 'sí' : 'sin cambios'}, REGISTRO_FUENTES=${docs.registroChanged ? 'sí' : 'sin cambios'}`);
  }

  if (!result.ok) {
    console.error(`::error::Ciclo diario NO cumple: ${failureText(result)}`);
    return 1;
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(code => process.exit(code)).catch(err => {
    const message = String(err?.message ?? err);
    console.error(`::error::El ciclo diario no pudo ejecutarse: ${message}`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      try { writeFileSync(process.env.GITHUB_STEP_SUMMARY, `## Ciclo diario SOFIA — error\n\n${message}\n`, { flag: 'a' }); } catch { /* sin resumen */ }
    }
    process.exit(2);
  });
}
