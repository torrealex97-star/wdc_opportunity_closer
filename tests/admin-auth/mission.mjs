// Métricas de la misión (panel de administración): válidas, coste, CPOV, duplicados, por fuente y término, anomalías y ajustes.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/mission.mjs
import assert from 'node:assert/strict';
import { computeMission, validity, isRemoteText, gradeOffer } from '../../apps/web/lib/missionMetrics.ts';

const results = [];
const step = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };
const now = new Date('2026-11-29T12:00:00Z');
const ago = d => new Date(now.getTime() - d * 86_400_000).toISOString();
const ES = 'Buscamos closer para el equipo de ventas de la empresa. Trabajo 100% remoto con comisiones y formación para la persona.';
const offer = (o = {}) => ({ source: 'google-jobs', role: 'closer', editorial_status: 'approved', first_seen_at: ago(0.2), posted_at: ago(2), title: 'Closer de ventas remoto', location: 'Remoto', description: ES, ...o });

step('una oferta que cumple los 5 criterios es válida', () => { assert.deepEqual(validity(offer(), now), { valid: true, fails: [] }); });
step('cada criterio que falla se nombra: no remota, en inglés, de 12 días, sin fecha, sin aprobar, otro rol', () => {
  assert.deepEqual(validity(offer({ title: 'Closer', location: 'Madrid', description: ES.replace(/100% remoto/, 'en oficina') }), now).fails, ['remoto']);
  assert.deepEqual(validity(offer({ description: 'We are hiring a remote closer for our sales team in Miami. Great pay.', title: 'Remote Closer' }), now).fails, ['espanol']);
  assert.deepEqual(validity(offer({ posted_at: ago(12) }), now).fails, ['fecha']);
  assert.deepEqual(validity(offer({ posted_at: null }), now).fails, ['sin_fecha'], 'sin fecha NO se da por fresca');
  assert.deepEqual(validity(offer({ editorial_status: 'draft' }), now).fails, ['estado']);
  assert.deepEqual(validity(offer({ role: 'setter' }), now).fails, ['rol']);
});
step('inglés válido si pide español, es bilingüe o es de un país hispanohablante (regla del propietario, 2026-11-29)', () => {
  const EN = 'We are hiring a remote closer for our sales team. You will work with clients on high ticket offers.';
  assert.deepEqual(validity(offer({ title: 'Remote Closer', location: 'Madrid, España', description: EN }), now).fails, [], 'inglés con ubicación en España');
  assert.deepEqual(validity(offer({ title: 'Remote Closer', location: 'Remote', description: `${EN} Fluent Spanish required.` }), now).fails, [], 'pide español');
  assert.deepEqual(validity(offer({ title: 'Bilingual Sales Closer', location: 'Remote', description: EN }), now).fails, [], 'bilingüe');
  assert.deepEqual(validity(offer({ title: 'Remote Closer', location: 'Miami, FL', description: EN }), now).fails, ['espanol'], 'inglés de EE. UU. sin pedir español: no vale');
});
step('A/B/C (SOFIA §13): A válida con salario, B válida sin salario, C solo le falta la fecha; lo demás sin nota', () => {
  assert.equal(gradeOffer(offer({ salary: '1.800 €/mes + comisiones' }), now), 'A');
  assert.equal(gradeOffer(offer({ salary: null }), now), 'B');
  assert.equal(gradeOffer(offer({ salary: '   ' }), now), 'B', 'un salario vacío no cuenta');
  assert.equal(gradeOffer(offer({ posted_at: null }), now), 'C', 'sin fecha: pendiente, no válida');
  assert.equal(gradeOffer(offer({ posted_at: null, role: 'setter' }), now), null, 'si falla algo más que la fecha, no tiene nota');
  assert.equal(gradeOffer(offer({ posted_at: ago(12) }), now), null, 'caducada: sin nota');
  const m = computeMission({ now, offers: [offer({ salary: '30.000 €' }), offer(), offer({ posted_at: null }), offer({ first_seen_at: ago(9) })], news: [], runs: [], actors: [], ingests: [], incidents: [] });
  assert.deepEqual(m.grades7, { A: 1, B: 1, C: 1 }, 'solo las vistas en los últimos 7 días');
  assert.equal(computeMission({ now, offers: null, news: [], runs: [], actors: [], ingests: [], incidents: [] }).grades7, null, 'sin ofertas leídas: — y no ceros');
});
step('incidencias: se pasan ordenadas; sin tabla es un hueco declarado; una revisión vencida es una anomalía', () => {
  const inc = { id: '1', source: 'apify-linkedin', state: 'INVESTIGATING', cause: 'SEARCH_SCOPE_FAILURE', evidence: '0 de 241', next_step: 'Leer salida', review_on: '2026-11-27', opened_at: '2026-11-26T00:00:00Z', closed_at: null };
  const m = computeMission({ now, offers: [], news: [], runs: [], actors: [], ingests: [], incidents: [inc] });
  assert.equal(m.incidents?.open.length, 1); assert.equal(m.incidents?.overdue.length, 1);
  assert.ok(m.anomalies.some(a => a.id === 'incidencias_vencidas'), 'revisión vencida = anomalía con su cifra');
  const missing = computeMission({ now, offers: [], news: [], runs: [], actors: [], ingests: [], incidents: null });
  assert.equal(missing.incidents, null); assert.ok(missing.gaps.some(g => /incidencias/.test(g)));
});
step('remoto se reconoce con y sin acentos y online/teletrabajo; «remotely» no cuenta como oficina', () => {
  assert.ok(isRemoteText({ title: 'Cerrador online', location: null, description: null }));
  assert.ok(isRemoteText({ title: 'Closer', location: 'Teletrabajo', description: null }));
  assert.ok(!isRemoteText({ title: 'Closer', location: 'Madrid', description: 'Puesto presencial' }));
});

const base = () => ({ now, offers: [], news: [], runs: [], actors: [{ id: 'a1', source: 'apify-linkedin' }, { id: 'a2', source: 'apify-indeed' }], ingests: [] });
step('KPIs: válidas de hoy, coste, coste por oferta válida (CPOV) y % de duplicados estimado', () => {
  const input = base();
  input.offers = [offer({ first_seen_at: ago(0.1) }), offer({ first_seen_at: ago(0.2), source: 'apify-linkedin' }), offer({ first_seen_at: ago(0.3), role: 'account_executive' })];
  input.news = [...input.offers.map(o => ({ source: o.source, first_seen_at: o.first_seen_at })), { source: 'apify-indeed', first_seen_at: ago(0.1) }]; // 4 nuevas
  input.runs = [{ actor_id: 'a1', cost_usd: 0.3, started_at: ago(0.1), status: 'SUCCEEDED' }];
  input.ingests = [{ source: 'apify-linkedin', received: 16, created_at: ago(0.1), note: null }];
  const m = computeMission(input);
  assert.equal(m.today.valid, 3); assert.equal(m.series.closer.at(-1), 2); assert.equal(m.series.comercial.at(-1), 1);
  assert.equal(m.today.cost, 0.3); assert.equal(m.today.cpov, 0.1);
  assert.equal(m.today.dupPct, 75, '1 − 4 nuevas / 16 recibidas');
});
step('un hueco no es un cero: sin lectura de ejecuciones el coste y el CPOV son null con su causa', () => {
  const input = base(); input.runs = null; input.offers = [offer()];
  const m = computeMission(input);
  assert.equal(m.today.cost, null); assert.equal(m.today.cpov, null); assert.ok(m.gaps.some(g => /ejecuciones/.test(g)));
  const none = computeMission({ ...base(), offers: null }); assert.equal(none.today.valid, null); assert.equal(none.funnel7, null);
});
step('una ejecución sin importe (no en curso) deja el coste de su día y fuente como null, no 0', () => {
  const input = base(); input.offers = [offer()];
  input.runs = [{ actor_id: 'a1', cost_usd: null, started_at: ago(0.1), status: 'SUCCEEDED' }];
  const m = computeMission(input);
  assert.equal(m.today.cost, null); const s = m.sources.find(x => x.source === 'apify-linkedin'); assert.equal(s.cost7, null); assert.equal(s.costPartial, true);
});
step('embudo de 7 días: por qué las aprobadas no son válidas', () => {
  const input = base(); input.offers = [offer(), offer({ posted_at: null }), offer({ posted_at: ago(15) }), offer({ title: 'Closer', location: 'Madrid', description: ES.replace(/100% remoto/, 'presencial') })];
  const f = computeMission(input).funnel7;
  assert.equal(f.approved, 4); assert.equal(f.valid, 1); assert.equal(f.fails.sin_fecha, 1); assert.equal(f.fails.fecha, 1); assert.equal(f.fails.remoto, 1);
});
step('anomalía: una fuente con coste y 0 válidas dos semanas seguidas', () => {
  const input = base(); input.runs = [{ actor_id: 'a2', cost_usd: 1.2, started_at: ago(1), status: 'SUCCEEDED' }]; input.offers = [offer()];
  const m = computeMission(input);
  assert.ok(m.anomalies.some(a => a.id === 'gasta_apify-indeed' && a.severity === 'alta' && /1,20\sUS\$/.test(a.evidence)));
  assert.ok(m.adjustments.some(a => a.id === 'pausar_apify-indeed'));
});
step('anomalía: hoy muy por debajo de la media de 7 días; y no salta si la media es pequeña', () => {
  const big = base(); big.offers = Array.from({ length: 14 }, (_, i) => offer({ first_seen_at: ago(1 + (i % 6)) }));
  assert.ok(computeMission(big).anomalies.some(a => a.id === 'valid_caen'));
  const small = base(); small.offers = [offer({ first_seen_at: ago(3) })];
  assert.ok(!computeMission(small).anomalies.some(a => a.id === 'valid_caen'), 'media < 2: no es una anomalía');
});
step('anomalía y ajuste: el coste por válida se duplica y se propone mover el gasto a la fuente más barata', () => {
  const input = base();
  input.offers = [...Array.from({ length: 4 }, () => offer({ source: 'apify-linkedin', first_seen_at: ago(2) })), ...Array.from({ length: 4 }, () => offer({ source: 'apify-indeed', first_seen_at: ago(2) }))];
  input.runs = [{ actor_id: 'a1', cost_usd: 0.4, started_at: ago(2), status: 'SUCCEEDED' }, { actor_id: 'a2', cost_usd: 2, started_at: ago(2), status: 'SUCCEEDED' }];
  const m = computeMission(input);
  assert.ok(m.adjustments.some(a => a.id === 'reasignar' && /apify-indeed a apify-linkedin/.test(a.action)), JSON.stringify(m.adjustments));
});
step('términos: ejecuciones con query, ofertas nuevas desconocidas no se cuentan como 0 y el término agotado se marca', () => {
  const input = base();
  input.runs = [
    ...[1, 2, 3].map(d => ({ actor_id: 'a1', cost_usd: 0.1, started_at: ago(d), status: 'SUCCEEDED', query: 'closer online', window_hours: 168, items_new: 0 })),
    { actor_id: 'a1', cost_usd: 0.1, started_at: ago(1), status: 'SUCCEEDED', query: 'cerrador remoto', window_hours: 24, items_new: null },
  ];
  const m = computeMission(input);
  const stale = m.terms.find(t => t.query === 'closer online'); assert.equal(stale.stale, true); assert.equal(stale.items_new, 0);
  const unknown = m.terms.find(t => t.query === 'cerrador remoto'); assert.equal(unknown.items_new, null); assert.equal(unknown.stale, false);
  assert.ok(m.anomalies.some(a => a.id === 'termino_closer online'));
});
step('sin ofertas ni datos: todo es 0 o null coherente y sin anomalías inventadas', () => {
  const m = computeMission({ now, offers: [], news: [], runs: [], actors: [], ingests: [] });
  assert.equal(m.today.valid, 0); assert.equal(m.today.cpov, null); assert.deepEqual(m.anomalies, []);
});

step('el campo guardado manda sobre el texto (y el texto es el respaldo si el campo no está)', () => {
  // La columna dice «no remoto» aunque el título diga remoto: manda la columna.
  assert.deepEqual(validity(offer({ remote: false }), now).fails, ['remoto']);
  // La columna dice «en inglés» aunque el texto sea español.
  assert.deepEqual(validity(offer({ language: 'en' }), now).fails, ['espanol']);
  // Con la columna confirmada no hace falta que el texto lo diga.
  assert.deepEqual(validity(offer({ remote: true, language: 'es', title: 'Closer', location: 'Madrid', description: 'x' }), now), { valid: true, fails: [] });
  // Sin columna (filas antiguas) se deduce del texto.
  assert.equal(validity(offer({ remote: null, language: null }), now).valid, true);
});

step('veredicto y acciones: atención si hay una anomalía alta, cada anomalía lleva «qué hacer» y su sección, y van ordenadas por gravedad', () => {
  const input = base(); input.runs = [{ actor_id: 'a2', cost_usd: 1.2, started_at: ago(1), status: 'SUCCEEDED' }, ...[1, 2, 3].map(d => ({ actor_id: 'a1', cost_usd: 0.1, started_at: ago(d), status: 'SUCCEEDED', query: 'closer online', window_hours: 168, items_new: 0 }))];
  input.offers = [offer()];
  const m = computeMission(input);
  const high = m.anomalies.filter(a => a.severity === 'alta').length;
  assert.equal(m.status, 'atencion'); assert.equal(high, 2, 'apify-indeed y apify-linkedin gastan sin dar válidas');
  assert.match(m.headline, new RegExp(`^${high} cosas urgentes que atender`), 'el titular cuenta las anomalías altas');
  assert.ok(m.anomalies.every(a => a.fix.length > 10 && ['external', 'apify', 'sources', 'apis', 'engine'].includes(a.tab)));
  assert.deepEqual(m.anomalies.map(a => a.severity), [...m.anomalies.map(a => a.severity)].sort((x, y) => ({ alta: 0, media: 1, info: 2 })[x] - ({ alta: 0, media: 1, info: 2 })[y]));
  assert.equal(m.anomalies.find(a => a.id === 'gasta_apify-indeed').tab, 'apify');
  assert.equal(computeMission({ ...base(), offers: [offer()] }).status, 'en_marcha');
  assert.equal(computeMission({ ...base(), offers: null }).status, 'sin_datos');
});

for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? '\n      ' + message : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
process.exit(failed ? 1 : 0);
