// Diccionario único de estados y tabla de dueños (incremento 1 de la propuesta del panel, 2026-12-04).
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/offerstates.mjs
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const { OFFER_STATES, offerStateLabel, DERIVED_MEASURES, METRIC_OWNERS } = await import('../../apps/web/lib/offerStates.ts');

let passed = 0, failed = 0;
const step = (name, fn) => {
  try { fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); }
};

const LABELS = { draft: 'Sin clasificar', needs_review: 'Necesita criterio humano', approved: 'Aprobada', published: 'Publicada', withdrawn: 'Retirada' };

step('los cinco estados guardados tienen un nombre único y su definición escrita una vez', () => {
  assert.deepEqual(Object.keys(OFFER_STATES).sort(), Object.keys(LABELS).sort());
  for (const [state, label] of Object.entries(LABELS)) {
    assert.equal(OFFER_STATES[state].label, label, state);
    assert.equal(offerStateLabel(state), label);
    assert.ok(OFFER_STATES[state].definition.length > 20, `${state} tiene definición`);
  }
  const labels = Object.values(OFFER_STATES).map(s => s.label);
  assert.equal(new Set(labels).size, labels.length, 'ningún nombre se repite');
});

step('un estado desconocido se pinta «—», no la clave cruda', () => {
  for (const raw of ['', null, undefined, 'active', 'aprobada']) assert.equal(offerStateLabel(raw), '—', String(raw));
});

step('«servible» y «visible ahora» llevan su definición y servible excluye los perfiles extra', () => {
  assert.equal(DERIVED_MEASURES.servible.label, 'Servible');
  assert.match(DERIVED_MEASURES.servible.definition, /filtros por defecto/);
  assert.match(DERIVED_MEASURES.servible.definition, /Nunca incluye perfiles extra/);
  assert.equal(DERIVED_MEASURES.visible.label, 'Visible ahora');
  assert.match(DERIVED_MEASURES.visible.definition, /filtros/);
});

step('una cifra, un dueño: sin ids repetidos y sin dos definiciones para el mismo nombre', () => {
  assert.ok(METRIC_OWNERS.length >= 4);
  assert.equal(new Set(METRIC_OWNERS.map(m => m.id)).size, METRIC_OWNERS.length, 'ids únicos');
  const byLabel = new Map();
  for (const m of METRIC_OWNERS) {
    assert.ok(m.owner.trim().length > 0, `${m.id} tiene dueño`);
    assert.ok(m.definition.length > 20, `${m.id} tiene definición`);
    const seen = byLabel.get(m.label);
    if (seen) assert.equal(seen, m.definition, `«${m.label}» tiene dos definiciones`);
    byLabel.set(m.label, m.definition);
  }
});

// Lo que pidió el punto 3.3: que la definición no se reevalúe en cada pantalla. Se comprueba en el código, no es una
// promesa: si un componente vuelve a escribir su mapa de estados o los nombres viejos, esto se pone en rojo.
step('ninguna pantalla se define su propio diccionario ni usa los nombres viejos', () => {
  const dir = new URL('../../apps/web/components/', import.meta.url);
  const files = readdirSync(dir).filter(f => f.endsWith('.tsx') && !/ \d+\.tsx$/.test(f));
  assert.ok(files.length > 20, `se leen los componentes (${files.length})`);
  const old = [/'Borrador'/, /'A revisar'/, /'Descartado'/, /'Por clasificar'/];
  for (const file of files) {
    const src = readFileSync(new URL(file, dir), 'utf8');
    for (const re of old) assert.ok(!re.test(src), `${file} conserva el nombre viejo ${re}`);
    // Un mapa propio se reconoce por las etiquetas con mayúscula (los helpers de clase CSS mapean a «source-tag»).
    const label = /\bdraft\s*:\s*['"][A-ZÁÉÍÓÚÑ]/;
    assert.ok(!(label.test(src) && /\bneeds_review\s*:\s*['"][A-ZÁÉÍÓÚÑ]/.test(src)), `${file} define su propio mapa de estados`);
  }
});

step('un solo predicado de «aprobada»: nadie repite la comparación en lib ni en componentes', () => {
  const inline = /===\s*'approved'\s*(?:&&|\|\|)[^;\n]*===\s*'published'/;
  for (const dir of ['apps/web/lib', 'apps/web/components']) {
    for (const f of readdirSync(dir).filter(f => /\.(ts|tsx)$/.test(f) && !/ \d\./.test(f))) {
      if (f === 'offerStates.ts') continue;
      assert.ok(!inline.test(readFileSync(`${dir}/${f}`, 'utf8')), `${dir}/${f} vuelve a escribir «aprobada o publicada» en vez de isApprovedStatus()`);
    }
  }
});

// Pantallas del panel: sus cifras y fechas salen todas de `lib/fmt.ts` (que se apoya en `money` y `formatInt`).
const PANEL = ['AdminShell', 'AlertsPanel', 'ApifyTab', 'ApisTab', 'CatalogTab', 'charts', 'ClassificationsPanel', 'CloudAdminPanel', 'CollectionPanel', 'CommandCenter', 'CompanyPages', 'ExternalTab', 'FunnelPanel', 'MetricsPanel', 'MissionPanel', 'PortalActors', 'QuickReview', 'ReviewPanel', 'SourceFaults', 'SourceSample', 'SourceScorecard', 'Sources', 'SourcesCenter', 'SourcesDigest', 'SourcesEngine', 'SourceTargets', 'ProviderReturns', 'StudentsTab', 'SummaryTab', 'VoicePanel', 'WaterfallPanel'];

step('un solo formato de cifras y fechas en el panel: ninguna pantalla trae el suyo', () => {
  const bad = [];
  for (const name of PANEL) {
    const src = readFileSync(`apps/web/components/${name}.tsx`, 'utf8');
    for (const re of [/new Intl\.NumberFormat/, /new Intl\.DateTimeFormat/, /toLocaleString\('es'\)/, /toFixed\(/]) if (re.test(src)) bad.push(`${name}: ${re}`);
  }
  assert.deepEqual(bad, [], 'las pantallas del panel usan lib/fmt.ts (int, dec, pct, usd, eur, date, dateYear, dateTime)');
});

console.log(`\n${passed}/${passed + failed} pasos OK`);
if (failed) process.exit(1);
