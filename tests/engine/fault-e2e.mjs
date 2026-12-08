// Prueba de EXTREMO A EXTREMO del mecanismo que garantiza la cobertura de la pasada, con fallos
// INYECTADOS contra el motor de verdad: `wrangler dev` levanta `sites/engine/worker.js` en workerd (el
// MISMO fichero que se despliega y que atiende al cron), se le pega un `POST /api/collect` con el token
// y se lee lo que devuelve el run y el embudo.
//
//   node --experimental-strip-types tests/engine/fault-e2e.mjs --case=recover
//     Una fuente responde 429 la primera vez (`INJECT_429_SOURCES`). La segunda vuelta la mide en la
//     misma pasada: el run cierra 30/30 y publica su tasa. El guardián con ese embudo pasa.
//
//   node --experimental-strip-types tests/engine/fault-e2e.mjs --case=persistent
//     Una fuente responde 429 SIEMPRE (`INJECT_FAIL_SOURCES`). La segunda vuelta lo intenta y no lo
//     recupera: la pasada queda declarada incompleta, SIN tasa (`pct`/`cumple_80` en null) con la
//     fuente y su causa, y `tests/engine/umbral_gratis.mjs` se pone rojo nombrando las dos cosas.
//
// Necesita red (las fuentes son reales) y `wrangler`; D1 es local y desechable (`--persist-to` en un
// directorio temporal), así que no toca la base de producción. La inyección solo existe si el entorno
// la declara: en producción no está y el motor se comporta igual que siempre.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGINE = fileURLToPath(new URL('../../sites/engine', import.meta.url));
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CASE = (process.argv.find(a => a.startsWith('--case=')) || '--case=recover').slice('--case='.length);
assert.ok(['recover', 'persistent'].includes(CASE), `caso desconocido: ${CASE} (recover | persistent)`);

const PORT = Number(process.env.E2E_PORT || (CASE === 'recover' ? 8791 : 8792));
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = 'e2e-collect-token';
// `getonbrd` y no himalayas/Workable: esas dos tienen 429 reales por IP y ensuciarían la prueba (el
// fallo inyectado es el único que tiene que verse); Get on Board responde 200 de forma estable.
const INJECTED = 'getonbrd';
const persist = mkdtempSync(join(tmpdir(), `wdc-e2e-${CASE}-`));
const logPath = join(persist, 'wrangler.log');
const fixturePath = join(persist, 'funnel.json');

const sleep = ms => new Promise(r => setTimeout(r, ms));

function startEngine() {
  const vars = [
    `--var`, `COLLECT_TOKEN:${TOKEN}`,
    `--var`, `SUBREQUEST_LIMIT:1000`,
    `--var`, `MAX_SUBREQUESTS:1000`,
    ...(CASE === 'recover' ? ['--var', `INJECT_429_SOURCES:${INJECTED}`, '--var', 'INJECT_429_ATTEMPTS:1'] : []),
    ...(CASE === 'persistent' ? ['--var', `INJECT_FAIL_SOURCES:${INJECTED}`] : []),
  ];
  const child = spawn('npx', ['wrangler', 'dev', '--ip', '127.0.0.1', '--port', String(PORT),
    '--persist-to', persist, '--show-interactive-dev-session=false', ...vars],
  { cwd: ENGINE, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  const keep = chunk => {
    log += String(chunk);
    if (log.length > 400000) log = log.slice(-200000);
  };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  writeFileSync(logPath, '');
  return { child, dump: () => { writeFileSync(logPath, log); return log; } };
}

async function stopEngine(server) {
  try { process.kill(-server.child.pid, 'SIGTERM'); } catch { /* ya murió */ }
  await sleep(1500);
  try { process.kill(-server.child.pid, 'SIGKILL'); } catch { /* ya murió */ }
}

async function waitReady(server, ms = 120000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const response = await fetch(`${BASE}/`, { signal: AbortSignal.timeout(5000) });
      if (response.ok) return;
    } catch { /* todavía arrancando */ }
    await sleep(1000);
  }
  throw new Error(`el motor local no respondió en ${BASE}.\n--- wrangler ---\n${server.dump().slice(-4000)}`);
}

const collect = async () => {
  const response = await fetch(`${BASE}/api/collect`, {
    method: 'POST', headers: { 'X-Collect-Token': TOKEN }, signal: AbortSignal.timeout(14 * 60 * 1000),
  });
  const body = await response.json().catch(() => ({}));
  assert.equal(response.status, 200, `POST /api/collect devolvió ${response.status}: ${JSON.stringify(body).slice(0, 400)}`);
  return body;
};

const funnelOf = async () => {
  const response = await fetch(`${BASE}/api/funnel?cb=${Date.now()}`, { signal: AbortSignal.timeout(120000) });
  assert.equal(response.status, 200, `GET /api/funnel devolvió ${response.status}`);
  const funnel = await response.json();
  writeFileSync(fixturePath, JSON.stringify(funnel));
  return funnel;
};

const server = startEngine();
try {
  await waitReady(server);
  const startedAt = Date.now();
  const run = await collect();
  const durationMs = Date.now() - startedAt;
  const funnel = await funnelOf();

  const medidas = run.fuentes?.medidas;
  const total = run.fuentes?.total;
  const estado = run.sources.find(s => s.code === INJECTED);
  const segunda = run.segunda_vuelta ?? {};
  const gratis = funnel.totales?.fuentes_gratis ?? {};
  const medicion = funnel.totales?.medicion ?? {};

  console.log(`      caso: ${CASE} · inyectada: ${INJECTED}`);
  console.log(`      pasada: ${total} fuentes · ${medidas} medidas · ${run.fuentes?.dando} dando · tasa: ${run.fuentes?.pct} % · ${Math.round(durationMs / 1000)} s`);
  console.log(`      segunda vuelta: intentadas [${(segunda.intentadas || []).join(', ')}] · recuperadas [${(segunda.recuperadas || []).join(', ')}] · sin tiempo [${(segunda.sin_tiempo || []).join(', ')}]`);
  console.log(`      embudo: medicion ${medicion.medidas}/${medicion.total} · completa ${medicion.completa} · gratis pct ${gratis.pct} · cumple_80 ${gratis.cumple_80}`);

  if (CASE === 'recover') {
    assert.equal(total, 30, 'la pasada siembra las 30 gratuitas declaradas');
    assert.ok((segunda.intentadas || []).includes(INJECTED), 'el 429 inyectado entra en la segunda vuelta');
    assert.ok((segunda.recuperadas || []).includes(INJECTED), 'y se recupera en la MISMA pasada');
    assert.equal(estado?.status, 'completed', `${INJECTED} acaba medida`);
    assert.equal(medidas, total, 'la pasada cierra 30/30 medidas');
    assert.equal(medicion.completa, true, 'el embudo declara la pasada completa');
    assert.equal(Number(medicion.medidas), 30);
    assert.deepEqual(medicion.sin_medir, [], 'no queda ninguna fuente sin medir');
    assert.notEqual(gratis.pct, null, 'con el catálogo entero medido SÍ se publica la tasa');
    // El guardián no puede ponerse rojo por cobertura en este caso; si sale rojo es por la ventana de
    // 7 días de ESTA base local vacía (no hay historial), y eso se declara en vez de fingir un verde.
    let guardia = 'verde';
    try {
      execFileSync(process.execPath, ['tests/engine/umbral_gratis.mjs', `--fixture=${fixturePath}`], { cwd: ROOT, stdio: 'pipe' });
    } catch (error) {
      const salida = `${error.stdout ?? ''}${error.stderr ?? ''}`;
      assert.doesNotMatch(salida, /Cobertura insuficiente|cobertura tiene que ser del 100/,
        `con 30/30 medidas el guardián no puede fallar por cobertura:\n${salida.slice(-1200)}`);
      guardia = 'rojo por la ventana de 7 días de una base local recién creada (sin historial), no por cobertura';
    }
    console.log(`      guardián con este embudo: ${guardia}`);
    console.log('PASS  e2e/recover: el 429 inyectado se recupera en la segunda vuelta y la pasada cierra 30/30 con tasa publicada');
  } else {
    assert.ok((segunda.intentadas || []).includes(INJECTED), 'el fallo persistente se intenta en la segunda vuelta');
    assert.ok(!(segunda.recuperadas || []).includes(INJECTED), 'y NO se recupera');
    assert.equal(estado?.status, 'failed', `${INJECTED} queda caída`);
    assert.match(String(estado?.warning), /429/, 'con su causa (429) escrita');
    assert.equal(run.fuentes?.completa, false, 'la pasada se declara incompleta');
    assert.equal(run.fuentes?.pct, null, 'el run no publica tasa');
    assert.equal(run.fuentes?.cumple, null, 'ni veredicto del 80 %');
    assert.equal(gratis.pct, null, 'el embudo TAMPOCO publica tasa sobre menos de 30');
    assert.equal(gratis.cumple_80, null);
    assert.equal(medicion.completa, false, 'el embudo declara la pasada incompleta');
    const faltan = (medicion.sin_medir || []).map(e => e.code);
    assert.ok(faltan.includes(INJECTED), 'el embudo nombra la fuente que faltó');
    assert.match(String((medicion.sin_medir || []).find(e => e.code === INJECTED)?.causa ?? ''), /429/, 'con su causa');
    // Y el guardián de CI, con ese embudo, tiene que ponerse ROJO nombrando fuente y causa.
    let rojo = null;
    try {
      execFileSync(process.execPath, ['tests/engine/umbral_gratis.mjs', `--fixture=${fixturePath}`], { cwd: ROOT, stdio: 'pipe' });
    } catch (error) {
      rojo = `${error.stdout ?? ''}${error.stderr ?? ''}`;
    }
    assert.ok(rojo !== null, 'el guardián NO puede salir verde con una pasada incompleta');
    assert.match(rojo, new RegExp(INJECTED), 'el rojo nombra la fuente que faltó');
    assert.match(rojo, /429/, 'y su causa');
    assert.match(rojo, /midió 2\d de 30/, 'con la cobertura real de la pasada');
    console.log(`      guardián con este embudo: ROJO — ${(rojo.match(/la pasada .*?sin medir:.*/s) || [rojo.trim().split('\n').pop()])[0].slice(0, 400)}`);
    console.log('PASS  e2e/persistent: el fallo que sobrevive al reintento deja la pasada incompleta, sin tasa, y el guardián falla nombrando fuente y causa');
  }
  console.log(`      fixture + log: ${persist}`);
} finally {
  await stopEngine(server);
}
