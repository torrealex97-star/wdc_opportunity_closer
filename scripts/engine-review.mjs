#!/usr/bin/env node
// Revisión diaria del motor: una lectura de `GET /api/funnel` (sin caché) y un dictamen sobre el
// objetivo del propietario («más del 80 % de las gratuitas dando ofertas, siempre»).
//
// Solo lectura: una petición GET. No recoge, no escribe en la base, no despliega y no manda mensajes.
// La frescura de la pasada la garantiza `engine-watchdog.mjs` una hora antes (06:07 UTC): aquí solo se
// juzga lo que hay. Lo que el motor no declara NO se rellena con 0: sale «—» con su causa y el dictamen
// falla.
//
// Uso:
//   node scripts/engine-review.mjs                          # motor real (ENGINE_URL o el de producción)
//   node scripts/engine-review.mjs --fixture=funnel.json     # mismo dictamen sobre un JSON guardado
//   node scripts/engine-review.mjs --out=revision.md         # además, a un fichero
//
// Sale con 0 solo si TODAS las comprobaciones pasan; con 2 si no pudo medir. Con `GITHUB_STEP_SUMMARY`
// definido, el informe va también al resumen de la ejecución (donde se lee sin abrir la consola).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DEFAULT_ENGINE = 'https://closer-engine.women-digital-closers.workers.dev';
const OBJETIVO_PCT = 80;          // el dueño exige MÁS de 80, no 80,0
const MAX_EDAD_PASADA_H = 26;     // el cron recoge cada 6 h: una medición de más de un día es una parada
const UA = 'closer-review/1.0 (+https://github.com/torrealex97-star/career-platform)';
const USO = 'Uso: node scripts/engine-review.mjs [--fixture=funnel.json] [--out=revision.md]';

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
  const completa = gratis.completa === true && sinMedir.length === 0;
  add('cobertura', completa,
    completa
      ? `${num(gratis.medidas)}/${num(gratis.total)} medidas (${pct(gratis.cobertura_pct)})`
      : `cobertura INCOMPLETA: sin medir ${sinMedir.length} de ${num(gratis?.total)} — ${sinMedir.map(e => `${e.code} (${e.causa ?? 'sin causa'})`).join('; ') || `cobertura ${pct(gratis?.cobertura_pct)}`}. Sin cobertura completa NO se calcula la tasa: la acción es medir esas fuentes`);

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

// D1 devuelve «overloaded» a ratos (medido el 2026-12-10 tres veces en una hora, también al CI; el
// 2026-12-17 la revisión diaria salió en rojo con HTTP 503 a la primera) y el motor sirve entonces su
// última copia con `stale: true`. Ninguna de las dos cosas es una medida, pero tampoco es motivo para
// dictaminar sin volver a intentarlo: se reintenta la lectura —el dato es el mismo, no se relaja nada—
// y si sigue vieja o fallando el dictamen falla como siempre. Un 4xx no se reintenta: no mejora esperando.
const TRANSIENT_HTTP = new Set([408, 425, 429, 500, 502, 503, 504]);
const sleep = ms => new Promise(done => setTimeout(done, ms));

export async function fetchFunnel(engineUrl, { attempts = 3, waitMs = 10000, timeoutMs = 60000 } = {}) {
  const base = `${engineUrl.replace(/\/$/, '')}/api/funnel`;
  let last = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(`${base}?cb=${Date.now()}`, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const error = new Error(`GET /api/funnel → HTTP ${res.status}`);
        error.transient = TRANSIENT_HTTP.has(res.status);
        throw error;
      }
      const payload = await res.json();
      last = payload;
      if (!payload?.stale) {
        if (attempt > 1) console.log(`lectura fresca en el intento ${attempt} (antes: copia vieja o error transitorio)`);
        return payload;
      }
      if (attempt < attempts) {
        console.log(`copia vieja en el intento ${attempt} (${String(payload.stale_cause ?? '').slice(0, 120)}): se reintenta en ${waitMs / 1000} s`);
        await sleep(waitMs);
      }
    } catch (error) {
      const httpError = /^GET \/api\/funnel → HTTP \d{3}$/.test(String(error?.message ?? ''));
      const transient = error?.transient === true || !httpError;
      if (!transient) throw error;
      if (attempt >= attempts) {
        if (last) {
          console.log(`lectura falló en el intento ${attempt} (${String(error?.message ?? error).slice(0, 120)}): se dictamina la copia vieja`);
          return last;
        }
        throw error;
      }
      console.log(`lectura falló en el intento ${attempt} (${String(error?.message ?? error).slice(0, 120)}): se reintenta en ${waitMs / 1000} s`);
      await sleep(waitMs);
    }
  }
  return last;
}

function parseArgs(argv) {
  const args = { fixture: null, out: null };
  for (const arg of argv) {
    if (arg.startsWith('--fixture=')) args.fixture = arg.slice('--fixture='.length);
    else if (arg.startsWith('--out=')) args.out = arg.slice('--out='.length);
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`opción desconocida: ${arg}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(USO);
    return 0;
  }
  const payload = args.fixture
    ? JSON.parse(readFileSync(args.fixture, 'utf8'))
    : await fetchFunnel(process.env.ENGINE_URL || DEFAULT_ENGINE);

  const verdict = reviewFunnel(payload);
  console.log(verdict.informe);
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
