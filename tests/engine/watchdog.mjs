#!/usr/bin/env node
// Vigilante de la recogida (2026-12-10). El cron `schedule` de GitHub no cumple: medido, la recogida
// corrió 1 vez el 12-09 y 1 vez el 12-10 en vez de cada 6 h. La garantía pasó al Worker (Cloudflare Cron
// Triggers) y este vigilante es la alarma diaria: si la última pasada medida tiene más de 8 h, el job
// termina en ROJO con su cifra. Lo que se fija aquí:
//   1. una pasada reciente no alarma y no pide nada,
//   2. una pasada de 7 h pide una al al motor, pero todavía no es rojo (margen de 2 h),
//   3. una de 9 h es ROJO, con la cifra en el mensaje,
//   4. sin `created_at` no se inventa una edad: falla con su causa.
// Sin red: el CLI corre contra un fixture. Uso: node --experimental-strip-types tests/engine/watchdog.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { judgePassAge, readFunnel } from '../../scripts/engine-watchdog.mjs';

const ahora = Date.parse('2026-12-10T18:00:00Z');
const conEdad = horas => ({ run_id: 'run-x', created_at: new Date(ahora - horas * 3600000).toISOString() });

// 1) Reciente: al día, sin pedir pasada.
{
  const v = judgePassAge(conEdad(1), { now: ahora });
  assert.equal(v.ok, true, 'una pasada de 1 h está al día');
  assert.equal(v.necesitaPasada, false, 'no se pide nada');
  assert.match(v.motivo, /1,0 h/);
}

// 2) 7 h: pasa el intervalo, se pide una pasada; todavía dentro del margen de 8 h (no alarma).
{
  const v = judgePassAge(conEdad(7), { now: ahora });
  assert.equal(v.necesitaPasada, true, 'con más de 6 h se pide una pasada');
  assert.equal(v.ok, true, '7 h no es una parada: margen de 8 h');
}

// 3) 9 h: la recogida no llega. Tiene que ser rojo y decirlo con la cifra.
{
  const v = judgePassAge(conEdad(9), { now: ahora });
  assert.equal(v.ok, false, '9 h sin pasada es una alarma');
  assert.equal(v.necesitaPasada, true);
  assert.match(v.motivo, /9,0 h/, 'la cifra viaja en el mensaje');
  assert.match(v.motivo, /tope de 8 h/);
}

// 4) Sin dato no hay edad: falla con su causa, no con un 0 inventado.
{
  const v = judgePassAge({ run_id: 'run-x' }, { now: ahora });
  assert.equal(v.ok, false);
  assert.equal(v.horas, null, 'sin created_at la edad es «—», no 0');
  assert.match(v.motivo, /created_at/);
}

// 5) El CLI: verde con una pasada fresca y ROJO (exit 1) con una de 9 h, con `::error::` en la salida.
{
  const dir = mkdtempSync(join(tmpdir(), 'wdc-watchdog-'));
  const fresco = join(dir, 'fresco.json');
  const viejo = join(dir, 'viejo.json');
  writeFileSync(fresco, JSON.stringify({ totales: { medicion: { run_id: 'run-fresco', created_at: new Date().toISOString() } } }));
  writeFileSync(viejo, JSON.stringify({ totales: { medicion: { run_id: 'run-viejo', created_at: new Date(Date.now() - 9 * 3600000).toISOString() } } }));
  const script = fileURLToPath(new URL('../../scripts/engine-watchdog.mjs', import.meta.url));
  const run = file => execFileSync(process.execPath, ['--experimental-strip-types', script, `--fixture=${file}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const ok = run(fresco);
  assert.match(ok, /Vigilante de la recogida: pasada de 0,0 h/);
  let salida = '';
  try { run(viejo); } catch (error) { salida = `${error.stdout ?? ''}${error.stderr ?? ''}`; assert.equal(error.status, 1, 'una pasada de 9 h sale con 1'); }
  assert.match(salida, /::error::/, 'la alarma aparece como error en la ejecución del cron');
  assert.match(salida, /9,0 h/);
}

// 6) Lectura con 503 pasajero: `readFunnel` reintenta y devuelve el embudo; un 4xx no se reintenta.
{
  const realFetch = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async () => { calls += 1; if (calls === 1) return new Response('', { status: 503 }); return Response.json({ totales: { medicion: conEdad(1) } }); };
    const payload = await readFunnel('https://motor.test', { attempts: 3, waitMs: 1, timeoutMs: 1000 });
    assert.equal(calls, 2, 'un 503 pasajero se reintenta una vez');
    assert.equal(payload.totales.medicion.run_id, 'run-x');
    calls = 0;
    globalThis.fetch = async () => { calls += 1; return new Response('', { status: 404 }); };
    await assert.rejects(() => readFunnel('https://motor.test', { attempts: 3, waitMs: 1, timeoutMs: 1000 }), /HTTP 404/);
    assert.equal(calls, 1, 'un 404 no se reintenta');
  } finally { globalThis.fetch = realFetch; }
}

console.log('PASS  vigilante: 1 h al día, 7 h pide pasada sin alarma, 9 h alarma con su cifra, sin created_at no inventa una edad y un 503 pasajero se reintenta');
