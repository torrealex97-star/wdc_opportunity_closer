// Centro de mando: coste por oferta aprobada y reparto gratuitas/de pago. Un hueco no es un cero.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/commandcenter.mjs
import assert from 'node:assert/strict';
const { costPerApproved, paidFreeSplit } = await import('../../apps/web/lib/commandCenter.ts');

let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };

await step('coste por aprobada: se divide, redondea a céntimos y sin aprobadas, sin coste o sin dato es null (nunca 0 ni infinito)', () => {
  assert.equal(costPerApproved({ approved: 4, cost_usd: 2 }), 0.5);
  assert.equal(costPerApproved({ approved: 3, cost_usd: 1 }), 0.33);
  assert.equal(costPerApproved({ approved: 0, cost_usd: 2 }), null, 'sin aprobadas no se divide por cero');
  assert.equal(costPerApproved({ approved: null, cost_usd: 2 }), null);
  assert.equal(costPerApproved({ approved: 5, cost_usd: null }), null, 'sin coste registrado no hay coste por aprobada');
  assert.equal(costPerApproved({ approved: 5, cost_usd: 0 }), null, 'coste 0 no es un coste por aprobada');
});

await step('reparto: fuentes con coste > 0 son de pago, el resto gratuitas, con coste legible', () => {
  const rows = [{ source: 'apify-linkedin', seen: 100, approved: 10, cost_usd: 3 }, { source: 'jooble', seen: 900, approved: 90, cost_usd: null }, { source: 'infojobs', seen: 50, approved: 0, cost_usd: null }];
  const s = paidFreeSplit(rows, true);
  assert.deepEqual({ ...s }, { paid_approved: 10, free_approved: 90, paid_share: 10, unknown: 0 });
});

await step('sin coste legible no se reparte: no se inventa un porcentaje', () => {
  const s = paidFreeSplit([{ source: 'a', seen: 10, approved: 5, cost_usd: null }, { source: 'b', seen: 10, approved: 5, cost_usd: 2 }], false);
  assert.equal(s.paid_share, null); assert.equal(s.free_approved, 0); assert.equal(s.unknown, 5); assert.equal(s.paid_approved, 5);
});

await step('una fuente sin recuento de aprobadas (null) cuenta como «sin poder repartir», no como 0', () => {
  const s = paidFreeSplit([{ source: 'a', seen: null, approved: null, cost_usd: null }, { source: 'b', seen: 10, approved: 10, cost_usd: null }], true);
  assert.equal(s.unknown, 1); assert.equal(s.free_approved, 10); assert.equal(s.paid_share, 0);
});

await step('sin ninguna aprobada el porcentaje es null, no 0 %', () => {
  assert.equal(paidFreeSplit([{ source: 'a', seen: 5, approved: 0, cost_usd: null }], true).paid_share, null);
  assert.equal(paidFreeSplit([], true).paid_share, null);
});

const { computeQualifiedCost, marketOf } = await import('../../apps/web/lib/commandCenter.ts');

await step('coste por cualificada: definición del embudo, gasto registrado completo (Apify + notas) y comparación con el periodo anterior', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const ago = d => new Date(now.getTime() - d * 864e5).toISOString();
  const offer = o => ({ source: 'google-jobs', role: 'closer', market: 'ES', market_basis: 'ubicacion_espana', editorial_status: 'approved', reviewed_at: ago(1), ...o });
  const offers = [
    offer({}), // actual: closer ES aprobada
    offer({ source: 'apify-upwork', role: 'setter', market: 'US_LATINO', market_basis: null, editorial_status: 'published', reviewed_at: ago(2) }),
    offer({ source: 'google-jobs', role: 'sdr', market: 'LATAM', market_basis: 'ubicacion_latam', reviewed_at: ago(3) }),
    offer({ source: 'google-jobs', role: 'cold_caller', market: 'LATAM', market_basis: 'sin_senal', reviewed_at: ago(4) }),
    offer({ source: 'google-jobs', role: 'account_executive', reviewed_at: ago(1) }), // perfil extra: no cuenta
    offer({ source: 'google-jobs', role: 'closer', editorial_status: 'needs_review', reviewed_at: ago(1) }),
    offer({ source: 'google-jobs', role: 'closer', editorial_status: 'withdrawn', reviewed_at: ago(1) }),
    offer({ source: 'google-jobs', role: 'closer', reviewed_at: ago(8) }), // periodo anterior
    offer({ source: 'apify-upwork', role: 'closer', market: 'US_LATINO', market_basis: null, reviewed_at: ago(13) }), // periodo anterior
    offer({ source: 'google-jobs', role: 'closer', reviewed_at: ago(20) }), // fuera de ambos
  ];
  const actors = [{ id: 'a-up', source: 'apify-upwork' }, { id: 'a-google', source: 'google-jobs' }];
  const runs = [
    { actor_id: 'a-up', cost_usd: 2, started_at: ago(1) }, // actual
    { actor_id: 'a-google', cost_usd: 1, started_at: ago(2) }, // actual
    { actor_id: 'a-up', cost_usd: 0.5, started_at: ago(10) }, // anterior
    { actor_id: 'desconocido', cost_usd: 0.25, started_at: ago(1) }, // actual, sin fuente conocida
    { actor_id: 'a-up', cost_usd: 99, started_at: ago(30) }, // fuera de las dos ventanas
  ];
  const notes = [
    { source: 'google-jobs', note: 'ruta google · proveedor=brightdata · 2 petición(es) · coste_usd=0.400000', created_at: ago(1) }, // actual
    { source: 'google-jobs', note: 'respaldo SerpApi · 2 búsqueda(s), 0.100 USD', created_at: ago(2) }, // actual, formato antiguo
    { source: 'rapidapi-jsearch', note: 'ruta jsearch · proveedor=rapidapi · 1 petición(es) · coste_usd=0.250000', created_at: ago(10) }, // anterior
    { source: 'rapidapi-jsearch', note: 'nota sin importe', created_at: ago(1) }, // se ignora
    { source: 'google-jobs', note: 'ruta google · coste_usd=0.500000', created_at: ago(30) }, // fuera
  ];
  const r = computeQualifiedCost({ offers, actors, runs, notes, now, days: 7 });
  assert.equal(r.qualified, 4, 'solo aprobadas/publicadas de closer, setter, cold caller y SDR en la ventana');
  assert.equal(r.previous.qualified, 2);
  assert.equal(r.spend_usd, 3.75, 'Apify 3,25 + notas 0,50');
  assert.equal(r.previous.spend_usd, 0.75);
  assert.equal(r.cost_per_qualified, 0.9375);
  assert.equal(r.previous.cost_per_qualified, 0.375);
  assert.equal(r.change_usd, 0.5625);
  assert.equal(r.change_pct, 150);
  assert.equal(r.unattributed_spend_usd, 0.25);
  const src = s => r.by_source.find(x => x.source === s);
  assert.deepEqual(src('apify-upwork'), { source: 'apify-upwork', qualified: 1, spend_usd: 2, cost_per_qualified: 2 });
  assert.deepEqual(src('google-jobs'), { source: 'google-jobs', qualified: 3, spend_usd: 1.5, cost_per_qualified: 0.5 });
  const mkt = m => r.by_market.find(x => x.market === m);
  assert.equal(mkt('ES').qualified, 1); assert.equal(mkt('ES').spend_usd, 0.5); assert.equal(mkt('ES').cost_per_qualified, 0.5);
  assert.equal(mkt('LATAM').cost_per_qualified, 0.5);
  assert.equal(mkt('LATAM_DEFECTO').qualified, 1); assert.equal(mkt('LATAM_DEFECTO').cost_per_qualified, 0.5, 'LATAM por defecto va aparte');
  assert.equal(mkt('US_LATINO').spend_usd, 2); assert.equal(mkt('US_LATINO').cost_per_qualified, 2);
  assert.equal(r.unallocated_spend_usd, 0.25, 'la ejecución sin actor no se reparte entre mercados');
  assert.equal(marketOf({ market: 'LATAM', market_basis: 'sin_senal' }), 'LATAM_DEFECTO');
});

await step('coste por cualificada: un hueco no es un cero, sin cualificadas no se divide y las fuentes sin cualificadas cuentan en el total', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const ago = d => new Date(now.getTime() - d * 864e5).toISOString();
  const offers = [{ source: 'a', role: 'closer', market: 'ES', market_basis: 'ubicacion_espana', editorial_status: 'approved', reviewed_at: ago(1) }];
  const actors = [{ id: 'x', source: 'a' }, { id: 'y', source: 'b' }];
  const runs = [{ actor_id: 'x', cost_usd: 4, started_at: ago(1) }, { actor_id: 'y', cost_usd: 2, started_at: ago(1) }, { actor_id: 'x', cost_usd: null, started_at: ago(1) }];
  const notes = [];
  const r = computeQualifiedCost({ offers, actors, runs, notes, now, days: 7 });
  assert.equal(r.qualified, 1); assert.equal(r.spend_usd, 6, 'incluye la fuente sin cualificadas');
  assert.equal(r.cost_per_qualified, 6); assert.equal(r.partial, true, 'una ejecución sin importe se declara');
  const b = r.by_source.find(x => x.source === 'b');
  assert.equal(b.qualified, 0); assert.equal(b.spend_usd, 2); assert.equal(b.cost_per_qualified, null, 'sin cualificadas no se divide por cero');
  assert.equal(r.by_market[0].cost_per_qualified, 4, 'el mercado solo recibe el gasto repartible');
  assert.equal(r.unallocated_spend_usd, 2);
  const hole = computeQualifiedCost({ offers, actors, runs: null, notes, now, days: 7 });
  assert.equal(hole.qualified, 1); assert.equal(hole.spend_usd, null); assert.equal(hole.cost_per_qualified, null);
  assert.equal(hole.previous.spend_usd, null); assert.equal(hole.change_usd, null); assert.equal(hole.change_pct, null);
  assert.match(hole.spend_error, /gasto registrado/);
  assert.equal(hole.by_market[0].spend_usd, null); assert.equal(hole.by_source[0].spend_usd, null);
  const zero = computeQualifiedCost({ offers: [], actors, runs, notes, now, days: 7 });
  assert.equal(zero.qualified, 0); assert.equal(zero.cost_per_qualified, null);
  assert.deepEqual(zero.by_market, []);
  assert.deepEqual(zero.by_source.map(x => x.source).sort(), ['a', 'b'], 'sin cualificadas, las fuentes que gastan siguen en el desglose');
});

await step('coste por cualificada: Bright Data de Google Jobs se atribuye a google-jobs y el encargo asíncrono se queda en su fuente', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const ago = d => new Date(now.getTime() - d * 864e5).toISOString();
  const offers = [{ source: 'google-jobs', role: 'closer', market: 'ES', market_basis: 'ubicacion_espana', editorial_status: 'approved', reviewed_at: ago(1) }];
  const notes = [
    { source: 'brightdata-google', via: 'cron', note: 'ruta cascada · proveedor=brightdata · 2 petición(es) · coste_usd=0.400000 · google-jobs', created_at: ago(1) },
    { source: 'brightdata-google', via: 'async', note: 'ruta cascada · proveedor=brightdata · 1 petición(es) · coste_usd=0.100000 · google-jobs asíncrono', created_at: ago(1) },
  ];
  const r = computeQualifiedCost({ offers, actors: [], runs: [], notes, now, days: 7 });
  assert.equal(r.spend_usd, 0.5, 'todo el gasto registrado cuenta en el total');
  assert.deepEqual(r.by_source.find(x => x.source === 'google-jobs'), { source: 'google-jobs', qualified: 1, spend_usd: 0.4, cost_per_qualified: 0.4 }, 'el gasto síncrono de Bright Data se suma a las ofertas de google-jobs');
  assert.deepEqual(r.by_source.find(x => x.source === 'brightdata-google'), { source: 'brightdata-google', qualified: 0, spend_usd: 0.1, cost_per_qualified: null }, 'el encargo asíncrono se queda en brightdata-google');
  assert.equal(r.by_market[0].spend_usd, 0.4); assert.equal(r.by_market[0].cost_per_qualified, 0.4, 'el gasto síncrono sí entra en el reparto por mercado');
  assert.equal(r.unallocated_spend_usd, 0.1);
});

await step('coste por cualificada: mercado sin gasto atribuido queda en «—» (no 0) y la fuente gratuita no se confunde con coste 0', () => {
  const now = new Date('2026-12-17T12:00:00Z');
  const ago = d => new Date(now.getTime() - d * 864e5).toISOString();
  const offer = o => ({ role: 'closer', market: 'ES', market_basis: 'ubicacion_espana', editorial_status: 'approved', reviewed_at: ago(1), ...o });
  const offers = [offer({ source: 'gratis' }), offer({ source: 'apify-upwork', market: 'LATAM', market_basis: 'ubicacion_latam' })];
  const actors = [{ id: 'a', source: 'apify-upwork' }];
  const runs = [{ actor_id: 'a', cost_usd: 3, started_at: ago(1) }];
  const r = computeQualifiedCost({ offers, actors, runs, notes: [], now, days: 7 });
  assert.deepEqual(r.by_market.find(x => x.market === 'ES'), { market: 'ES', qualified: 1, spend_usd: 0, cost_per_qualified: null }, 'sin gasto atribuido el coste es «—», no 0');
  assert.deepEqual(r.by_market.find(x => x.market === 'LATAM'), { market: 'LATAM', qualified: 1, spend_usd: 3, cost_per_qualified: 3 });
  assert.deepEqual(r.by_source.find(x => x.source === 'gratis'), { source: 'gratis', qualified: 1, spend_usd: null, cost_per_qualified: null });
});

console.log(`\n${passed}/${passed + failed} pasos OK`);
if (failed) process.exit(1);
