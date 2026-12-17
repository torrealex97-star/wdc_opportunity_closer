#!/usr/bin/env node
// Vigilante de la recogida del motor (2026-12-10). El cron `schedule` de GitHub no cumple: medido, el
// workflow de recogida corrió 1 vez el 12-09 y 1 vez el 12-10 en vez de cada 6 h, y a horas que no son
// las del cron. Por eso el disparador de verdad pasó al Worker (Cloudflare Cron Triggers, ver
// `sites/engine/wrangler.toml`), y este vigilante es la ALARMA: se ejecuta a diario, mira la edad de la
// última pasada medida y, si tiene más horas que el intervalo, pide una al motor; si sigue vieja, el job
// termina en ROJO con `::error::` y la cifra en el mensaje.
//
// Solo escribe una cosa: `POST /api/collect` (el mismo disparador del cron) cuando la pasada está vieja, y
// solo con `COLLECT_TOKEN` en el entorno. No toca la base, no despliega y no manda mensajes.
//
// Uso:
//   node scripts/engine-watchdog.mjs                     # motor real (ENGINE_URL o el de producción)
//   node scripts/engine-watchdog.mjs --json              # además, el veredicto en JSON
//   node scripts/engine-watchdog.mjs --stale-hours=6 --max-hours=8
//   node scripts/engine-watchdog.mjs --fixture=funnel.json
//
// Sale con 0 si la pasada está dentro del tope; con 1 si sigue vieja (alarma); con 2 si no pudo medir.

const DEFAULT_ENGINE = 'https://closer-engine.women-digital-closers.workers.dev';
const STALE_HOURS = 6;   // el cron del Worker recoge cada 6 h: a partir de aquí se pide una pasada
const MAX_HOURS = 8;     // margen de 2 h para la ejecución en sí; más viejo es una parada, y alarma
const UA = 'closer-watchdog/1.0 (+https://github.com/torrealex97-star/career-platform)';

// Puro: decide con el dato que publica el embudo. `null` no es 0: sin `created_at` no se puede decir que
// la pasada sea vieja ni fresca, así que cuenta como fallo con su causa (regla de la casa).
export function judgePassAge(medicion, { now = Date.now(), staleHours = STALE_HOURS, maxHours = MAX_HOURS } = {}) {
  const created = medicion?.created_at ?? null;
  if (!created) {
    return { ok: false, horas: null, necesitaPasada: true, motivo: 'la pasada no declara created_at: no se puede decir de cuándo es' };
  }
  const ts = Date.parse(created);
  if (!Number.isFinite(ts)) {
    return { ok: false, horas: null, necesitaPasada: true, motivo: `created_at no es una fecha: ${String(created).slice(0, 60)}` };
  }
  const horas = Math.max(0, (now - ts) / 3600000);
  const necesitaPasada = horas > staleHours;
  const ok = horas <= maxHours;
  const motivo = ok
    ? `pasada de ${horas.toFixed(1).replace('.', ',')} h (tope ${maxHours} h)`
    : `pasada de ${horas.toFixed(1).replace('.', ',')} h: supera el tope de ${maxHours} h${necesitaPasada ? ' — se pidió una pasada y no llegó a tiempo' : ''}`;
  return { ok, horas, necesitaPasada, motivo, run_id: medicion?.run_id ?? null, created_at: created };
}

// El motor puede responder 503 mientras D1 está sobrecargada (medido el 2026-12-17: el vigilante salió
// en rojo a la primera con `GET /api/funnel → HTTP 503`). Se reintenta solo lo transitorio
// (5xx/408/429 y fallos de red o de reloj); un 4xx falla sin repetir porque no mejora esperando.
export async function readFunnel(engine, { attempts = 3, waitMs = 10000, timeoutMs = 60000 } = {}) {
  const TRANSIENT_HTTP = new Set([408, 425, 429, 500, 502, 503, 504]);
  const url = `${engine.replace(/\/$/, '')}/api/funnel`;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(`${url}?cb=${Date.now()}`, {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const error = new Error(`GET /api/funnel → HTTP ${res.status}`);
        error.transient = TRANSIENT_HTTP.has(res.status);
        throw error;
      }
      return await res.json();
    } catch (error) {
      const httpError = /^GET \/api\/funnel → HTTP \d{3}$/.test(String(error?.message ?? ''));
      const transient = error?.transient === true || !httpError;
      if (!transient || attempt >= attempts) throw error;
      console.log(`lectura falló en el intento ${attempt} (${String(error?.message ?? error).slice(0, 120)}): se reintenta en ${waitMs / 1000} s`);
      await new Promise(done => setTimeout(done, waitMs));
    }
  }
  throw new Error('lectura del embudo sin intentos');
}

async function askForPass(engine) {
  const token = process.env.COLLECT_TOKEN;
  if (!token) { console.log('::warning::sin COLLECT_TOKEN no se puede pedir la pasada al motor'); return false; }
  console.log('la pasada está vieja: se pide una al motor (POST /api/collect)');
  const res = await fetch(`${engine.replace(/\/$/, '')}/api/collect`, {
    method: 'POST', headers: { 'X-Collect-Token': token, 'User-Agent': UA }, signal: AbortSignal.timeout(780000),
  });
  let out = null;
  try { out = await res.json(); } catch { /* el cuerpo no hace falta para decidir */ }
  console.log(`POST /api/collect → HTTP ${res.status}${out?.run_id ? ` · ${out.run_id}` : ''}${out?.skipped ? ' · ya había una pasada en curso o reciente' : ''}`);
  return res.ok;
}

function parseArgs(argv) {
  const args = { engine: process.env.ENGINE_URL || DEFAULT_ENGINE, fixture: null, json: false, staleHours: STALE_HOURS, maxHours: MAX_HOURS };
  for (const arg of argv) {
    if (arg.startsWith('--engine=')) args.engine = arg.slice('--engine='.length);
    else if (arg.startsWith('--fixture=')) args.fixture = arg.slice('--fixture='.length);
    else if (arg.startsWith('--stale-hours=')) args.staleHours = Number(arg.slice('--stale-hours='.length)) || STALE_HOURS;
    else if (arg.startsWith('--max-hours=')) args.maxHours = Number(arg.slice('--max-hours='.length)) || MAX_HOURS;
    else if (arg === '--json') args.json = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`opción desconocida: ${arg}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('Uso: node scripts/engine-watchdog.mjs [--engine=URL] [--fixture=JSON] [--stale-hours=6] [--max-hours=8] [--json]');
    return 0;
  }
  const opts = { staleHours: args.staleHours, maxHours: args.maxHours };
  let payload;
  if (args.fixture) payload = JSON.parse(await (await import('node:fs/promises')).readFile(args.fixture, 'utf8'));
  else payload = await readFunnel(args.engine);

  let verdict = judgePassAge(payload?.totales?.medicion, opts);
  if (verdict.necesitaPasada && !args.fixture) {
    await askForPass(args.engine);
    payload = await readFunnel(args.engine);
    verdict = judgePassAge(payload?.totales?.medicion, opts);
  }
  const line = `Vigilante de la recogida: ${verdict.motivo}${verdict.run_id ? ` · ${verdict.run_id}` : ''}`;
  console.log(line);
  if (args.json) console.log(JSON.stringify(verdict, null, 2));
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFileSync } = await import('node:fs');
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## ${line}\n\n${verdict.ok ? 'La recogida está al día.' : '**Alarma**: la recogida no llega y la cifra del 80 % no se sostiene sin pasada.'}\n`);
  }
  if (!verdict.ok) console.log(`::error::${line}`);
  return verdict.ok ? 0 : 1;
}

if (import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1] ?? '').href) {
  main().then(code => process.exit(code)).catch(err => {
    console.error(`::error::el vigilante no pudo medir: ${err.message}`);
    process.exit(2);
  });
}
