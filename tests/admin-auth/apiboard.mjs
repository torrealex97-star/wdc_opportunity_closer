// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apiboard.mjs
import assert from 'node:assert/strict';
const { apiRows, pace } = await import('../../apps/web/lib/apiBoard.ts');
let n = 0; const step = (name, fn) => { fn(); n += 1; console.log('PASS ', name); };
const now = new Date('2026-12-11T00:00:00Z'); // 10 días gastados, 21 por delante
const cap = (spent_usd, cap_usd = 5) => ({ spent_usd, cap_usd, cap_source: 'defecto', cap_updated_by: null, cap_updated_at: null });
const conn = (provider, over = {}) => ({ provider, name: provider, configured: true, last4: '1234', updated_by: null, updated_at: null, last_test_at: null, last_test_ok: true, last_test_detail: null, ...over });
const spend = { month_from: '', table_ok: true, spent_readable: true, keys_readable: true, global: { cap_usd: 30, spent_usd: 3 }, apify: { ...cap(1, 15), configured: true, note: null },
  providers: [['serpapi', 3], ['tavily', 0], ['jsearch', 5], ['zenrows', null]].map(([provider, spent]) => ({ ...cap(spent), provider, name: provider, configured: true, requests: 1, partial: false, usd_per_request: 0.01, note: '' })) };
step('ritmo: 3 US$ en 10 días son 9,30 al mes y el tope de 5 cae antes de fin de mes', () => {
  const p = pace(3, 5, now); assert.equal(Math.round(p.forecast * 100), 930); assert.equal(p.ends.slice(0, 10), '2026-12-17');
  assert.equal(pace(1, 5, now).ends, null, '3,10 al mes no llega a 5');
});
step('ritmo: sin leer no es cero, y el primer día no se dispara por unas horas', () => {
  const p = pace(null, 5, now); assert.equal(p.forecast, null); assert.equal(p.ends, null); assert.equal(p.empty, false);
  assert.ok(pace(0.1, 5, new Date('2026-12-01T01:00:00Z')).forecast < 3.3);
  assert.equal(pace(0, 5, now).ends, null); assert.equal(pace(5, 5, now).empty, true); assert.equal(pace(5, 5, now).ends, null);
});
step('lo que pide atención va primero, con su motivo; lo que no tiene clave, al final', () => {
  const rows = apiRows([conn('groq'), conn('jooble', { configured: false, last4: null, last_test_ok: null }), conn('serpapi'), conn('adzuna', { last_test_ok: false }), conn('jsearch'), conn('zenrows'), conn('tavily')], spend, now);
  const alert = Object.fromEntries(rows.map(r => [r.provider, r.alert]));
  assert.deepEqual(alert, { jsearch: 'Tope agotado', serpapi: 'Se queda sin tope', adzuna: 'La clave falla', zenrows: 'Gasto sin leer', tavily: null, groq: null, jooble: null });
  assert.deepEqual(rows.slice(0, 4).map(r => Boolean(r.alert)), [true, true, true, true]); assert.equal(rows.at(-1).provider, 'jooble');
});
step('Apify cuenta como conectada si su clave viene del servidor; sin gasto leído siguen viéndose las claves', () => {
  const off = conn('apify', { configured: false, last4: null, last_test_ok: null });
  const [apify] = apiRows([off], spend, now); assert.equal(apify.configured, true); assert.equal(apify.key, 'sin_probar'); assert.equal(apify.money.cap_usd, 15);
  assert.equal(apiRows([conn('serpapi')], null, now)[0].money, null);
});
console.log(`${n}/4 OK`);
