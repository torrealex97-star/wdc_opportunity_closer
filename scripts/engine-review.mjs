#!/usr/bin/env node
// Revisión diaria del motor: una lectura de `GET /api/funnel` (sin caché) y un dictamen sobre el
// objetivo del propietario («más del 80 % de las gratuitas dando ofertas, siempre»).
//
// Solo lectura: no recoge, no escribe en la base, no despliega y no manda mensajes. La frescura de la
// pasada la garantiza `engine-watchdog.mjs` una hora antes (06:07 UTC): aquí solo se juzga lo que hay.
// Lo que el motor no declara NO se rellena con 0: sale «—» con su causa y el dictamen falla.
//
// Uso:
//   node scripts/engine-review.mjs                      # motor real (ENGINE_URL o el de producción)
//   node scripts/engine-review.mjs --fixture=funnel.json # mismo dictamen sobre un JSON guardado
//   node scripts/engine-review.mjs --out=revision.md     # además, a un fichero
//
// Sale con 0 solo si TODAS las comprobaciones pasan; con 2 si no pudo leer el embudo. Con
// `GITHUB_STEP_SUMMARY` definido, el informe va también al resumen de la ejecución del cron.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const DEFAULT_ENGINE = 'https://closer-engine.women-digital-closers.workers.dev';
const OBJETIVO_PCT = 80;          // el dueño exige MÁS de 80, no 80,0
const MAX_EDAD_PASADA_H = 26;     // el cron recoge cada 6 h: una medición de más de un día es una parada
const UA = 'closer-review/1.0 (+https://github.com/torrealex97-star/career-platform)';
const USO = 'Uso: node scripts/engine-review.mjs [--fixture=funnel.json] [--out=revision.md]';

const num = v => v === null || v === undefined ? '—' : v;
const pct = v => v === null || v === undefined ? '—' : `${Number(v).toFixed(1).replace('.', ',')} %`;

export function reviewFunnel(payload, { now = Date.now(), objetivo = OBJETIVO_PCT, maxEdadHoras = MAX_EDAD_PASADA_H } = {}) {
  const gratis = payload?.totales?.fuentes_gratis ?? null;
  const medicion = payload?.totales?.medicion ?? null;
  const ventana = gratis?.ventana_7d ?? null;
  const sinMedir = gratis?.sin_medir ?? [];
  const checks = [];
  const add = (id, ok, detalle) => checks.push({ id, ok, detalle });

  // 1) El motor respondió con un dato de hoy, no con una copia: `stale` trae la causa del fallo de lectura.
  add('stale', !payload?.stale,
    payload?.stale ? `la copia está vieja: ${payload.stale_cause ?? 'sin causa declarada'}` : 'el embudo se leyó ahora');

  // 2) La pasada existe y es reciente: sin fecha no se puede decir de cuándo es la cifra.
  const created = medicion?.created_at;
  if (!created) {
    add('pasada', false, 'la pasada no declara `created_at`: no se puede decir de cuándo es la cifra');
  } else {
    const edadH = (now - Date.parse(created)) / 3600000;
    add('pasada', edadH <= maxEdadHoras,
      `pasada ${medicion.run_id ?? '—'} de ${created} (hace ${edadH.toFixed(1).replace('.', ',')} h; tope ${maxEdadHoras} h)`);
  }

  // 3) Cobertura completa: la tasa solo vale sobre el catálogo entero. Lo que faltó, con su causa.
  const completa = gratis?.completa === true && sinMedir.length === 0;
  add('cobertura', completa, completa
    ? `${num(gratis.medidas)}/${num(gratis.total)} medidas`
    : `cobertura INCOMPLETA: sin medir ${sinMedir.length} de ${num(gratis?.total)} — ${sinMedir.map(e => `${e.code} (${e.causa ?? 'sin causa'})`).join('; ') || `cobertura ${pct(gratis?.cobertura_pct)}`}. Sin cobertura completa NO se calcula la tasa: la acción es medir esas fuentes`);

  // 4) La cifra del dueño, estricta: «más de un 80 %». Sin cobertura completa NO hay tasa: 28/30 con
  // una fuente sin medir no es «no cumple», es «sin dato». Decirlo al revés acusaría al motor de un
  // fallo que no se midió.
  const cumplePct = typeof gratis?.pct === 'number' && gratis.pct > objetivo;
  add('umbral', cumplePct,
    !gratis ? 'el embudo no trae `totales.fuentes_gratis`'
      : cumplePct ? `${num(gratis.dando)}/${num(gratis.total)} gratuitas dando ofertas = ${pct(gratis.pct)} > ${objetivo} %`
        : typeof gratis.pct !== 'number'
          ? `sin tasa todavía: ${num(gratis.dando)}/${num(gratis.total)} gratuitas dando y ${sinMedir.length} sin medir — la tasa exige el catálogo entero`
          : `${num(gratis.dando)}/${num(gratis.total)} gratuitas dando ofertas = ${pct(gratis.pct)} y NO supera el ${objetivo} % — a cero: ${(gratis.ceros ?? []).join(', ') || 'sin declarar'}`);

  // 5) El «siempre»: la ventana de 7 días sobre las mismas declaradas.
  const cumpleVentana = typeof ventana?.pct === 'number' && ventana.pct > objetivo;
  const ceros7 = (ventana?.ceros ?? []).join(', ');
  add('ventana_7d', cumpleVentana,
    `${num(ventana?.dando)}/${num(ventana?.total)} en 7 días = ${pct(ventana?.pct)} ${cumpleVentana ? '>' : 'y NO supera el'} ${objetivo} %`
    + (!cumpleVentana && ceros7 ? ` — a cero: ${ceros7}` : ''));

  return { ok: checks.every(c => c.ok), checks, informe: buildReport({ gratis, medicion, ventana, sources: payload?.sources, checks, objetivo }) };
}

function buildReport({ gratis, medicion, ventana, sources = [], checks, objetivo }) {
  const cumple = checks.every(c => c.ok);
  const lines = [
    `## Revisión del motor — ${new Date().toISOString().replace('T', ' ').slice(0, 16)}Z`,
    '',
    `Objetivo del propietario: **más del ${objetivo} %** de las fuentes gratuitas dando al menos una oferta cualificada.`,
    '',
    ...checks.map(c => `- ${c.ok ? '✅' : '❌'} **${c.id}**: ${c.detalle}`),
    '',
    `Gratuitas dando **${num(gratis?.dando)}/${num(gratis?.total)} = ${pct(gratis?.pct)}** · pasada \`${medicion?.run_id ?? '—'}\` · ventana de 7 días ${num(ventana?.dando)}/${num(ventana?.total)} = ${pct(ventana?.pct)}.`,
    `Fuentes a cero: ${(gratis?.ceros ?? []).join(', ') || 'ninguna'}.`,
    '',
  ];

  // Ranking de la pasada: lo que dio, de más a menos; los ceros al final, nombrados. Sin ceros inventados.
  const rows = (Array.isArray(sources) ? sources : []).filter(s => s?.code)
    .map(s => ({ code: s.code, n: typeof s.cualificadas === 'number' ? s.cualificadas : null }))
    .sort((a, b) => (b.n ?? -1) - (a.n ?? -1));
  if (rows.length) {
    lines.push('| Fuente | Cualificadas |', '|---|---|', ...rows.map(r => `| ${r.code} | ${r.n ?? '—'} |`), '');
  }

  lines.push(`Dictamen: **${cumple ? 'cumple' : 'NO cumple'}**. Si no cumple, este cron termina en rojo y el corto plazo es un diagnóstico por fuente, no bajar el listón.`, '');
  return lines.join('\n');
}

// D1 devuelve «overloaded» a ratos (medido el 2026-12-10 tres veces en una hora, también al CI) y el
// motor sirve entonces su última copia con `stale: true`. Una copia vieja NO es una medida: se reintenta
// la lectura —el dato es el mismo, no se relaja nada— y si sigue vieja el dictamen falla como siempre.
async function readFunnel(engine, { attempts = 3, waitMs = 10000 } = {}) {
  const url = `${engine.replace(/\/$/, '')}/api/funnel`;
  let last = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const res = await fetch(`${url}?cb=${Date.now()}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!res.ok) throw new Error(`GET /api/funnel → HTTP ${res.status}`);
    last = await res.json();
    if (!last?.stale) {
      if (attempt > 1) console.log(`lectura fresca en el intento ${attempt} (antes: copia vieja)`);
      return last;
    }
    console.log(`copia vieja en el intento ${attempt} (${String(last.stale_cause ?? '').slice(0, 120)})${attempt < attempts ? `: se reintenta en ${waitMs / 1000} s` : ''}`);
    if (attempt < attempts) await new Promise(done => setTimeout(done, waitMs));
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
  if (args.help) { console.log(USO); return 0; }

  const payload = args.fixture
    ? JSON.parse(readFileSync(args.fixture, 'utf8'))
    : await readFunnel(process.env.ENGINE_URL || DEFAULT_ENGINE);
  const verdict = reviewFunnel(payload);

  console.log(verdict.informe);
  if (args.out) writeFileSync(args.out, verdict.informe + '\n');
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, verdict.informe + '\n', { flag: 'a' });
  return verdict.ok ? 0 : 1;
}

// Solo corre el CLI si se ejecuta este fichero (los tests importan `reviewFunnel` directamente).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then(code => process.exit(code)).catch(err => {
    console.error(`::error::la revisión no pudo medir: ${err.message}`);
    process.exit(2);
  });
}
