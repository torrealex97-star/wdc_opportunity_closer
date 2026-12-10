#!/usr/bin/env node
// La revisión que el agente hace cada día, escrita en un solo sitio: pide `GET /api/funnel` del motor
// (sin caché), comprueba el objetivo del propietario («más del 80 % de las gratuitas dando ofertas,
// siempre») y deja el dictamen en el resumen de la ejecución del cron, no escondido en un JSON.
//
// Solo lectura: una petición GET. No recoge, no escribe en la base, no despliega y no manda mensajes.
// Lo que el motor no declara NO se rellena con 0: sale «—» con su causa y el dictamen falla.
//
// Uso:
//   node scripts/engine-review.mjs                          # motor real (ENGINE_URL o el de producción)
//   node scripts/engine-review.mjs --fixture=funnel.json     # mismo dictamen sobre un JSON guardado
//   node scripts/engine-review.mjs --json                    # añade el dictamen en JSON
//   node scripts/engine-review.mjs --out=revision.md         # además, a un fichero
//
// Sale con 0 solo si TODAS las comprobaciones pasan. Con `GITHUB_STEP_SUMMARY` definido, el informe va
// también al resumen de la ejecución (donde se lee sin abrir la consola).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DEFAULT_ENGINE = 'https://closer-engine.women-digital-closers.workers.dev';
const OBJETIVO_PCT = 80;          // el dueño exige MÁS de 80, no 80,0
const MAX_EDAD_PASADA_H = 26;     // el cron recoge cada 6 h: una medición de más de un día es una parada
const UA = 'closer-review/1.0 (+https://github.com/torrealex97-star/career-platform)';

export function reviewFunnel(payload, { now = Date.now(), objetivo = OBJETIVO_PCT, maxEdadHoras = MAX_EDAD_PASADA_H } = {}) {
  const checks = [];
  const gratis = payload?.totales?.fuentes_gratis ?? null;
  const medicion = payload?.totales?.medicion ?? null;
  const ventana = gratis?.ventana_7d ?? null;
  const add = (id, ok, detalle) => checks.push({ id, ok, detalle });
  const num = v => v === null || v === undefined ? '—' : v;
  const pct = v => v === null || v === undefined ? '—' : `${Number(v).toFixed(1).replace('.', ',')} %`;

  // 1) El motor respondió con un dato de hoy, no con una copia: `stale` trae la causa del fallo de lectura.
  add('stale', !payload?.stale,
    payload?.stale ? `la copia está vieja: ${payload.stale_cause ?? 'sin causa declarada'}` : 'el embudo se leyó ahora');

  // 2) Sin declaración de gratuitas no hay dictamen: un hueco no es un cero.
  if (!gratis) {
    add('gratuitas', false, 'el embudo no trae `totales.fuentes_gratis`');
    return { ok: false, checks, informe: buildReport({ payload, checks, objetivo }) };
  }

  // 3) La pasada existe y es reciente. El cron recoge cada 6 h; 26 h sin medir es una parada, no una racha.
  if (!medicion?.created_at) {
    add('pasada', false, 'la pasada no declara `created_at`: no se puede decir de cuándo es la cifra');
  } else {
    const edadH = (now - Date.parse(medicion.created_at)) / 3600000;
    add('pasada', edadH <= maxEdadHoras,
      `pasada ${medicion.run_id ?? '—'} de ${medicion.created_at} (hace ${edadH.toFixed(1).replace('.', ',')} h; tope ${maxEdadHoras} h)`);
  }

  // 4) Cobertura completa: la tasa solo vale sobre el catálogo entero. Lo que faltó, con su causa.
  const sinMedir = gratis.sin_medir ?? [];
  add('cobertura', gratis.completa === true && sinMedir.length === 0,
    gratis.completa === true && sinMedir.length === 0
      ? `${num(gratis.medidas)}/${num(gratis.total)} medidas (${pct(gratis.cobertura_pct)})`
      : `sin medir ${sinMedir.length}: ${sinMedir.map(e => `${e.code} (${e.causa ?? 'sin causa'})`).join('; ') || `cobertura ${pct(gratis.cobertura_pct)}`}`);

  // 5) La cifra del dueño, estricta: «más de un 80 %».
  const cumplePct = typeof gratis.pct === 'number' && gratis.pct > objetivo;
  // Sin cobertura completa NO hay tasa: 28/30 con una fuente sin medir no es «no cumple», es «sin dato».
  // Decirlo al revés acusaría al motor de un fallo que no se midió.
  const sinTasa = typeof gratis.pct !== 'number';
  add('umbral', cumplePct,
    cumplePct
      ? `${num(gratis.dando)}/${num(gratis.total)} gratuitas dando ofertas = ${pct(gratis.pct)} > ${objetivo} %`
      : sinTasa
        ? `sin tasa todavía: ${num(gratis.dando)}/${num(gratis.total)} gratuitas dando y ${sinMedir.length} sin medir — la tasa exige el catálogo entero`
        : `${num(gratis.dando)}/${num(gratis.total)} gratuitas dando ofertas = ${pct(gratis.pct)} y NO supera el ${objetivo} % — a cero: ${(gratis.ceros ?? []).join(', ') || 'sin declarar'}`);

  // 6) El «siempre»: la ventana de 7 días sobre las mismas declaradas.
  const cumpleVentana = typeof ventana?.pct === 'number' && ventana.pct > objetivo;
  add('ventana_7d', cumpleVentana,
    cumpleVentana
      ? `${num(ventana.dando)}/${num(ventana.total)} en 7 días = ${pct(ventana.pct)} > ${objetivo} %`
      : `${num(ventana?.dando)}/${num(ventana?.total)} en 7 días = ${pct(ventana?.pct)} y NO supera el ${objetivo} %${(ventana?.ceros ?? []).length ? ` — a cero: ${ventana.ceros.join(', ')}` : ''}`);

  const ok = checks.every(c => c.ok);
  return { ok, checks, informe: buildReport({ payload, checks, objetivo }) };
}

function buildReport({ payload, checks, objetivo }) {
  const gratis = payload?.totales?.fuentes_gratis ?? null;
  const medicion = payload?.totales?.medicion ?? null;
  const ventana = gratis?.ventana_7d ?? null;
  const lines = [];
  const marca = ok => ok ? '✅' : '❌';
  const num = v => v === null || v === undefined ? '—' : v;
  const pct = v => v === null || v === undefined ? '—' : `${Number(v).toFixed(1).replace('.', ',')} %`;
  const hoy = new Date().toISOString().replace('T', ' ').slice(0, 16) + 'Z';

  lines.push(`## Revisión del motor — ${hoy}`, '');
  lines.push(`Objetivo del propietario: **más del ${objetivo} %** de las fuentes gratuitas dando al menos una oferta cualificada.`, '');
  lines.push(`- Pasada: \`${medicion?.run_id ?? '—'}\` · ${medicion?.created_at ?? '—'} · ${num(medicion?.medidas)}/${num(medicion?.total)} medidas · completa: ${medicion?.completa === true ? 'sí' : 'no'}`);
  lines.push(`- Gratuitas dando: **${num(gratis?.dando)}/${num(gratis?.total)} = ${pct(gratis?.pct)}**`);
  lines.push(`- Fuentes a cero: ${(gratis?.ceros ?? []).join(', ') || 'ninguna'}`);
  lines.push(`- Ventana de 7 días: ${num(ventana?.dando)}/${num(ventana?.total)} = ${pct(ventana?.pct)}`);
  lines.push('');
  for (const c of checks) lines.push(`- ${marca(c.ok)} **${c.id}**: ${c.detalle}`);
  lines.push('');

  // Ranking de la pasada: lo que dio, de más a menos; los ceros al final, nombrados. Sin ceros inventados.
  const rows = (payload?.sources ?? []).filter(s => s?.code)
    .map(s => ({ code: s.code, n: typeof s.cualificadas === 'number' ? s.cualificadas : null }))
    .sort((a, b) => (b.n ?? -1) - (a.n ?? -1));
  if (rows.length) {
    lines.push('| Fuente | Cualificadas |', '|---|---|');
    for (const r of rows) lines.push(`| ${r.code} | ${r.n === null ? '—' : r.n} |`);
    lines.push('');
  }
  lines.push(`Dictamen: **${checks.every(c => c.ok) ? 'cumple' : 'NO cumple'}**. Si no cumple, este cron termina en rojo y el corto plazo es un diagnóstico por fuente, no bajar el listón.`, '');
  return lines.join('\n');
}

// D1 devuelve «overloaded» a ratos (medido el 2026-12-10 tres veces en una hora, también al CI) y el
// motor sirve entonces su última copia con `stale: true`. Una copia vieja NO es una medida, pero tampoco
// es motivo para dictaminar en rojo sin volver a intentarlo: se reintenta la lectura —el dato es el mismo,
// no se relaja nada— y si sigue vieja el dictamen falla como siempre.
async function fetchFunnel(engineUrl, { attempts = 3, waitMs = 10000 } = {}) {
  const url = `${engineUrl.replace(/\/$/, '')}/api/funnel?cb=${Date.now()}`;
  let last = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const res = await fetch(url.replace(/cb=\d+/, `cb=${Date.now()}`), { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`GET /api/funnel → HTTP ${res.status}`);
    const payload = await res.json();
    last = payload;
    if (!payload?.stale) {
      if (attempt > 1) console.log(`lectura fresca en el intento ${attempt} (antes: copia vieja)`);
      return payload;
    }
    if (attempt < attempts) {
      console.log(`copia vieja en el intento ${attempt} (${String(payload.stale_cause ?? '').slice(0, 120)}): se reintenta en ${waitMs / 1000} s`);
      await new Promise(done => setTimeout(done, waitMs));
    }
  }
  return last;
}

function parseArgs(argv) {
  const args = { fixture: null, json: false, out: null, ensureFresh: 0, engine: process.env.ENGINE_URL || DEFAULT_ENGINE };
  for (const arg of argv) {
    if (arg.startsWith('--fixture=')) args.fixture = arg.slice('--fixture='.length);
    else if (arg.startsWith('--engine=')) args.engine = arg.slice('--engine='.length);
    else if (arg.startsWith('--out=')) args.out = arg.slice('--out='.length);
    else if (arg === '--ensure-fresh') args.ensureFresh = 6;
    else if (arg.startsWith('--ensure-fresh=')) args.ensureFresh = Number(arg.slice('--ensure-fresh='.length)) || 6;
    else if (arg === '--json') args.json = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`opción desconocida: ${arg}`);
  }
  return args;
}

// El cron de recogida de GitHub descarta `schedule` a menudo (medido el 2026-12-10: una pasada programada
// el 12-09 y otra el 12-10 en vez de cada 6 h), y una revisión sobre una pasada vieja vuelve a dejar el
// «siempre» sin medir. Con `--ensure-fresh`, si la última pasada tiene más horas que el tope se pide una
// al propio motor (`POST /api/collect`, el mismo disparador del cron) y se vuelve a leer el embudo. Es la
// único escritura que puede causar este script, y solo con `COLLECT_TOKEN` en el entorno.
async function ensureFreshPass({ hours, engineUrl }) {
  const token = process.env.COLLECT_TOKEN;
  if (!token) { console.log(`::warning::sin COLLECT_TOKEN no se puede pedir una pasada fresca (>${hours} h)`); return false; }
  const first = await fetchFunnel(engineUrl);
  const created = first?.totales?.medicion?.created_at;
  const edadH = created ? (Date.now() - Date.parse(created)) / 3600000 : Infinity;
  if (edadH <= hours) { console.log(`pasada de ${edadH.toFixed(1).replace('.', ',')} h: fresca, no se pide otra`); return false; }
  console.log(`pasada de ${Number.isFinite(edadH) ? edadH.toFixed(1).replace('.', ',') : '—'} h (tope ${hours} h): se pide una al motor`);
  const res = await fetch(`${engineUrl.replace(/\/$/, '')}/api/collect`, {
    method: 'POST', headers: { 'X-Collect-Token': token, 'User-Agent': UA }, signal: AbortSignal.timeout(780000),
  });
  const body = await res.text();
  console.log(`POST /api/collect → HTTP ${res.status}${res.ok ? '' : `: ${body.slice(0, 200)}`}`);
  if (res.ok) {
    try {
      const out = JSON.parse(body);
      const f = out?.fuentes;
      console.log(`pasada ${out?.run_id ?? '—'}: ${f ? `${f.dando}/${f.medidas} gratuitas dando (${f.pct} %)` : 'sin veredicto de fuentes'}`);
    } catch { /* el veredicto del run no es obligatorio aquí: la revisión lo vuelve a leer del embudo */ }
  }
  return res.ok;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Uso: node scripts/engine-review.mjs [--fixture=funnel.json] [--engine=URL] [--out=revision.md] [--ensure-fresh[=horas]] [--json]');
    return 0;
  }
  let payload;
  if (args.fixture) payload = JSON.parse(readFileSync(args.fixture, 'utf8'));
  else {
    if (args.ensureFresh) await ensureFreshPass({ hours: args.ensureFresh, engineUrl: args.engine });
    payload = await fetchFunnel(args.engine);
  }

  const verdict = reviewFunnel(payload);
  console.log(verdict.informe);
  if (args.json) console.log(JSON.stringify({ ok: verdict.ok, checks: verdict.checks }, null, 2));
  if (args.out) writeFileSync(args.out, verdict.informe + '\n');
  const summary = process.env.GITHUB_STEP_SUMMARY;
  if (summary) writeFileSync(summary, verdict.informe + '\n', { flag: 'a' });
  return verdict.ok ? 0 : 1;
}

// Solo corre el CLI si se ejecuta este fichero (los tests importan `reviewFunnel` directamente).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(code => process.exit(code)).catch(err => {
    console.error(`::error::la revisión no pudo medir: ${err.message}`);
    process.exit(2);
  });
}
