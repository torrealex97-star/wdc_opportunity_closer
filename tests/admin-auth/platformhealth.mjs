// Salud técnica del panel: lee el estado real del motor sin inventar métricas y declara los huecos.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/platformhealth.mjs
import assert from 'node:assert/strict';
import { latestRunHealth, summarizeFreeSources, summarizeSubrequests, summarizeWriteAllowance, RUN_FRESH_HOURS } from '../../apps/web/lib/platformHealth.ts';

const results = [];
const step = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

step('fuentes gratuitas: cifra real, umbral estricto y ventana de 7 días', () => {
  const s = summarizeFreeSources({ total: 30, medidas: 30, dando: 29, pct: 96.7, cumple_80: true, cobertura_pct: 100, completa: true, ceros: ['remoteok'], sin_medir: [], ventana_7d: { pct: 100, dando: 30, total: 30 } });
  assert.equal(s.pct, 96.7); assert.equal(s.dando, 29); assert.equal(s.cumple, true);
  assert.equal(s.sinMedir, 0); assert.equal(s.windowPct, 100);
  const no = summarizeFreeSources({ total: 30, medidas: 30, dando: 24, pct: 80, cumple_80: false });
  assert.equal(no.cumple, false, '80,0 % no supera el umbral');
});
step('cobertura incompleta: pct null se respeta, no se calcula ni se pinta 0', () => {
  const s = summarizeFreeSources({ total: 30, medidas: 27, dando: 26, pct: null, cumple_80: null, completa: false, cobertura_pct: 90, sin_medir: [{ code: 'a', causa: 'HTTP 429' }, { code: 'b' }], alerta: 'Cobertura insuficiente: 27 de 30' });
  assert.equal(s.pct, null); assert.equal(s.cumple, null); assert.equal(s.sinMedir, 2); assert.equal(s.alerta, 'Cobertura insuficiente: 27 de 30');
  assert.equal(summarizeFreeSources(null), null);
  assert.equal(summarizeFreeSources({ pct: 'mucho', total: -3, dando: NaN }).pct, null);
});
step('escrituras D1: techo mensual desde la config; con freno diario no se confunde el máximo', () => {
  const ok = summarizeWriteAllowance({ available: true, ok: true, reason: null, month: '2026-12', month_writes: 205672, day_writes: 1200, day_max: 25000, max: 425000, config: { month: 500000, day: 30000, ratio: 0.85 } });
  assert.equal(ok.monthMax, 425000); assert.equal(ok.monthUsed, 205672); assert.equal(ok.ok, true);
  const day = summarizeWriteAllowance({ available: true, ok: false, reason: 'day', month_writes: 205672, day_writes: 25000, max: 25000, day_max: 25000, config: { month: 500000, day: 30000, ratio: 0.85 } });
  assert.equal(day.monthMax, 425000, 'cuando bloquea el día, max no es el techo del mes');
  const unknown = summarizeWriteAllowance({ available: false, month_writes: null, ok: true });
  assert.equal(unknown.monthUsed, null); assert.equal(unknown.monthMax, null);
  assert.equal(summarizeWriteAllowance(null), null);
});
step('peticiones: presupuesto y aplazadas; sin datos no hay ceros', () => {
  const s = summarizeSubrequests({ ceiling: 1000, max: 1000, reserve: 34, budget: 966, fetch_cost: 196, free_sources: 30, paid_sources: 10, deferred: ['x', 2] });
  assert.equal(s.budget, 966); assert.deepEqual(s.deferred, ['x']);
  const empty = summarizeSubrequests({ budget: 'raro' });
  assert.equal(empty.budget, null); assert.equal(empty.deferred, null);
  assert.equal(summarizeSubrequests(undefined), null);
});
step('última pasada: fresca, desactualizada y frescura desconocida', () => {
  const now = Date.parse('2026-12-19T14:00:00Z');
  const recent = latestRunHealth({ day: '2026-12-19', status: 'completed', completed_at: '2026-12-19T12:31:00Z' }, now);
  assert.equal(recent.stale, false); assert.equal(recent.status, 'completed');
  const old = latestRunHealth({ day: '2026-12-17', status: 'completed', completed_at: '2026-12-17T12:00:00Z' }, now);
  assert.equal(old.stale, true);
  assert.equal(latestRunHealth({ status: 'running' }, now).stale, null, 'sin fecha no se afirma frescura');
  assert.equal(RUN_FRESH_HOURS, 26);
});

let failed = 0;
for (const [state, ...rest] of results) { console.log(`${state === 'PASS' ? 'PASS' : 'FAIL'}  ${rest[0]}${rest[1] ? `\n      ${rest[1]}` : ''}`); if (state === 'FAIL') failed++; }
console.log(`\n${results.length - failed}/${results.length} bloques OK`);
if (failed) process.exit(1);
