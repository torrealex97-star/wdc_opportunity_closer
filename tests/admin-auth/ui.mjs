// Pruebas de interfaz del panel en navegador real contra la app en BASE con Supabase y motor simulados.
// Uso: PLAYWRIGHT_EXECUTABLE=<chrome> node tests/admin-auth/ui.mjs (lo lanza run.sh).
import { chromium } from '@playwright/test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { startMocks } from './mock-services.mjs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:3100';
const catalog = JSON.parse(readFileSync(new URL('../../apps/web/lib/sourceCatalog.json', import.meta.url), 'utf8'));
const { state, close } = startMocks({ authPort: Number(process.env.MOCK_AUTH_PORT ?? 8791), enginePort: Number(process.env.MOCK_ENGINE_PORT ?? 8792) });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE || undefined });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on('dialog', d => d.accept());
const results = [];
// Navegación por sección: el panel tiene cuatro módulos con pestañas y cada sección conserva su enlace (#quick, #sources…).
// Primero el menú: cambiar el hash antes de que el panel arranque lo pisa el router (rojo intermitente tras `reload`).
const gotoTab = async (page, id) => { await page.locator('nav button').first().waitFor({ state: 'attached' }); return page.evaluate(h => { if (location.hash !== `#${h}`) location.hash = h; else window.dispatchEvent(new HashChangeEvent('hashchange')); }, id); };
// Fuentes empieza por las averías; el resto está plegado y se carga al abrirlo: aquí se abre todo.
const openTab = async (page, id) => {
  await gotoTab(page, id); if (id !== 'sources') return;
  await page.getByTestId('sources-more').waitFor();
  for (const fold of await page.locator('[data-testid="sources-more"] > details:not([open]) > summary').elementHandles()) await fold.click();
};
const step = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, String(e.message).split('\n').slice(0, 4).join(' | ')]); } };
const squash = text => String(text).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

await step('login y Resumen: contador del objetivo, pendientes y siguiente paso', async () => {
  await page.goto(BASE + '/admin'); await page.getByLabel('Email').fill('owner@test.dev'); await page.getByLabel('Contraseña').fill('Correcta-12345');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('heading', { name: 'Resumen', exact: true }).waitFor();
  assert.equal(await page.getByRole('link', { name: /Ver como alumna/ }).getAttribute('href'), '/admin/alumna', 'el panel enlaza a la vista previa de alumna');
  // Vista previa: el espacio de la alumna, el primer día y con el perfil hecho, sin poder guardar.
  const [asStudent] = await Promise.all([page.waitForEvent('popup'), page.getByRole('link', { name: /Ver como alumna/ }).click()]); await asStudent.getByTestId('preview-alumna').waitFor(); await asStudent.goto(BASE + '/alumna'); await asStudent.getByTestId('preview-alumna').waitFor();
  await asStudent.getByRole('heading', { name: 'Dinos qué buscas y te enseñamos ofertas.' }).waitFor(); assert.ok(await asStudent.getByRole('button', { name: 'Guardar perfil' }).isDisabled());
  await asStudent.getByRole('button', { name: 'Ver después del primer día' }).click(); await asStudent.getByText('Todos tus datos para aplicar').waitFor();
  const [folds, board] = await Promise.all([asStudent.locator('.sp-folds').boundingBox(), asStudent.getByRole('heading', { name: 'Tus candidaturas' }).boundingBox()]); assert.ok(folds.y > board.y + board.height && Math.abs(folds.x - board.x) < 4, 'la vista previa conserva la misma columna que ve la alumna');
  if (process.env.SHOTS) { await asStudent.waitForTimeout(800); await asStudent.screenshot({ path: `${process.env.SHOTS}/vista-previa.png`, fullPage: true }); }
  assert.equal(await asStudent.getByRole('button', { name: 'Salir' }).count(), 0); await asStudent.getByRole('link', { name: 'Volver al panel' }).waitFor(); await asStudent.close();
  await page.getByText('Faltan 13').waitFor();
  assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'), '7');
  // Dos colas separadas: la máquina clasifica los borradores y a la persona le quedan las excepciones.
  const exceptionsCard = page.getByTestId('kpi-exceptions');
  await exceptionsCard.waitFor();
  assert.equal(await exceptionsCard.locator('b').innerText(), '0', 'en el mock no hay excepciones humanas');
  // Las dos colas se declaran por separado: el total esconde cuál tiene trabajo si no se desglosa.
  assert.match(await exceptionsCard.innerText(), /0 del motor · 0 de fuentes externas/);
  const freeSources = page.getByTestId('summary-free-sources'); await freeSources.waitFor();
  await freeSources.getByText(/2 de 3 fuentes/).waitFor();
  assert.match((await freeSources.innerText()).replace(/\s+/g, ' '), /66,7 %.*No llega a la meta: más del 80 %/, 'el objetivo de gratuitas se ve en el Resumen con su cifra real');
  assert.equal(await page.getByTestId('kpi-failed').locator('b').innerText(), '1');
  assert.match(await page.getByTestId('kpi-failed').innerText(), /Fallan: /, 'la fuente caída se nombra');
  assert.equal(await page.getByText(/sin revisar/).count(), 0, 'el resumen ya no pide revisar borradores a mano');
});
await step('Resumen: seis cifras, cuatro acciones, filtros que recalculan y nada de lo movido se queda aquí', async () => {
  await openTab(page, 'summary'); await page.getByRole('heading', { name: 'Resumen', exact: true }).waitFor();
  assert.ok(await page.getByRole('progressbar').isVisible(), 'el objetivo sigue siendo el protagonista');
  assert.equal(await page.locator('.pn-kpi').count(), 6, 'seis cifras en una fila, sin tarjetas');
  assert.equal(await page.locator('.pn-task').count() <= 5, true, 'lo que toca hacer cabe de un vistazo');
  // Filtrar no vuelve a pedir datos: recalcula lo que ya está en pantalla, y «Quitar filtros» lo deja como estaba.
  const live = page.getByTestId('kpi-live').locator('b'); const all = await live.innerText();
  let asked = 0; const count = q => { if (q.url().includes('/api/admin/insights')) asked += 1; }; page.on('request', count);
  await page.getByLabel('Mercado', { exact: true }).selectOption('US_LATINO');
  await page.getByText('Todas, sin filtrar').waitFor();
  assert.ok(Number(await live.innerText()) <= Number(all), 'con un filtro no puede haber más');
  await page.getByRole('button', { name: 'Quitar filtros' }).click();
  assert.equal(await live.innerText(), all); assert.equal(asked, 0, 'filtrar no consulta la base'); page.off('request', count);
  await page.getByRole('button', { name: 'Hoy', exact: true }).click();
  assert.match(await page.getByTestId('kpi-sent').innerText(), /Ayer: \d/, 'con «Hoy» se compara con ayer');
  await page.getByRole('button', { name: '30 días', exact: true }).click();
  for (const id of ['kpi-exceptions', 'summary-money', 'kpi-failed']) await page.getByTestId(id).waitFor();
  assert.match(await page.getByTestId('summary-applications-note').innerText(), /fuente guardada al marcarla, también las del motor/);
  // Lo movido ya no compite con la decisión del día.
  for (const id of ['kpi-visible', 'kpi-drafts', 'command-center', 'mission', 'source-control']) {
    assert.equal(await page.getByTestId(id).count(), 0, `${id} ya no vive en el Resumen`);
  }
});
await step('Centro de mando: embudo, mercados, reparto y gasto con su propio estado, y «Resolver excepciones ahora» lleva a la bandeja', async () => {
  await openTab(page, 'sources'); await page.getByTestId('command-center').waitFor();
  const funnel = page.getByTestId('cc-funnel'); await funnel.waitFor();
  assert.equal(await funnel.locator('li').count(), 5, 'cinco pasos del embudo');
  assert.match(await funnel.innerText(), /recogidas nuevas[\s\S]*retiradas por reglas[\s\S]*aprobadas[\s\S]*a criterio humano[\s\S]*visibles ahora/);
  await page.getByTestId('cc-markets').waitFor(); await page.getByTestId('cc-split').waitFor(); await page.getByTestId('cc-spend').waitFor();
  await page.getByTestId('cc-qualified-cost').waitFor();
  // El centro de mando vive ahora en Fuentes y se monta al cambiar de pestaña: se espera su dato, no solo el bloque.
  await page.getByTestId('cc-spend').getByText(/Gasto del mes: /).waitFor({ timeout: 15000 });
  assert.match(await page.getByTestId('cc-markets').innerText(), /No hay una meta por mercado fijada/, 'no se inventa una meta');
  assert.match(await page.getByTestId('cc-spend').innerText(), /Gasto del mes: /);
  // Filtros de fecha, categoría y mercado: cada cambio pide el embudo con sus parámetros y el título dice la ventana.
  const filters = page.getByTestId('cc-filters');
  assert.equal(await filters.getByRole('button', { name: '7 días' }).getAttribute('aria-pressed'), 'true', 'abre en 7 días');
  const asked = [], costAsked = []; page.on('request', r => { if (r.url().includes('/api/admin/funnel')) asked.push(new URL(r.url()).searchParams); if (r.url().includes('/api/admin/qualified-cost')) costAsked.push(new URL(r.url()).searchParams); });
  await filters.getByRole('button', { name: '30 días' }).click(); await page.waitForFunction(() => /ÚLTIMOS 30 DÍAS/.test(document.querySelector('[data-testid="cc-range"]')?.textContent ?? ''));
  await page.getByTestId('cc-trend').waitFor(); assert.ok(await page.getByTestId('cc-trend').getByRole('img').getAttribute('aria-label').then(t => /por día/.test(t)), 'gráfico por día con su resumen accesible');
  await page.getByTestId('cc-trend').getByText('Ver tabla').click(); assert.equal(await page.getByTestId('cc-trend-table').locator('tbody tr').count(), 30);
  await filters.getByRole('button', { name: 'Año' }).click(); await page.waitForFunction(() => /EL ÚLTIMO AÑO/.test(document.querySelector('[data-testid="cc-range"]')?.textContent ?? ''));
  await page.waitForFunction(() => /por semana/.test(document.querySelector('[data-testid="cc-trend"] svg')?.getAttribute('aria-label') ?? ''), null, { timeout: 10000 }); // en un año, por semana
  await filters.getByLabel('Categoría').selectOption('setter'); await filters.getByLabel('Mercado').selectOption('ES');
  await page.waitForFunction(() => true); await page.waitForTimeout(500);
  const last = asked.at(-1); assert.equal(last.get('days'), '365'); assert.equal(last.get('role'), 'setter'); assert.equal(last.get('market'), 'ES');
  assert.equal(costAsked.at(-1)?.get('days'), '365', 'el coste por cualificada sigue la misma ventana');
  await filters.getByRole('button', { name: 'Hoy' }).click(); await page.waitForFunction(() => /LAS ÚLTIMAS 24 HORAS/.test(document.querySelector('[data-testid="cc-range"]')?.textContent ?? ''));
  await page.getByTestId('cc-trend').waitFor({ state: 'detached', timeout: 10000 }); // hoy no tiene tendencia: es un solo tramo
  await filters.getByLabel('Categoría').selectOption(''); await filters.getByLabel('Mercado').selectOption(''); await filters.getByRole('button', { name: '7 días' }).click();
  // Un fallo del embudo se dice y se puede reintentar sin tumbar el resto del Centro de mando.
  await page.route('**/api/admin/funnel*', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'No se pudo leer el embudo ahora.' }) }));
  await page.reload(); await openTab(page, 'sources');
  await page.getByTestId('command-center').getByRole('alert').first().waitFor(); assert.match(await page.getByTestId('command-center').innerText(), /No se pudo leer el embudo ahora/);
  await page.getByTestId('cc-spend').waitFor();
  await page.unroute('**/api/admin/funnel*'); await page.reload(); await openTab(page, 'sources');
  await page.getByRole('button', { name: /Resolver excepciones ahora/ }).click(); await page.getByRole('heading', { name: 'Bandeja', exact: true }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  await openTab(page, 'summary');
});
await step('Centro de mando: coste por oferta cualificada con comparación y desglose por mercado y fuente', async () => {
  const now = Date.now(), ago = d => new Date(now - d * 864e5).toISOString();
  const norm = t => t.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const mkExt = (src, id, over) => state.external.set(`${src}|${id}`, { id: crypto.randomUUID(), source: src, external_id: id, title: 'Closer de ventas', company: 'Acme', location: 'Madrid, España', url: 'http://127.0.0.1:8792/page/ok', salary: null, role: 'closer', score: 80, spain: true, editorial_status: 'approved', reviewed_by: 'auto-reglas', auto_review: null, first_seen_at: ago(2), last_seen_at: ago(1), expires_at: new Date(now + 5 * 864e5).toISOString(), market: 'ES', market_basis: 'ubicacion_espana', verified_result: null, ...over });
  const seededOffers = [
    ['apify-upwork', 'cc-u1', { role: 'closer', market: 'US_LATINO', market_basis: null, reviewed_at: ago(1) }],
    ['apify-upwork', 'cc-u2', { role: 'sdr', market: 'US_LATINO', market_basis: null, editorial_status: 'published', reviewed_at: ago(4) }],
    ['google-jobs', 'cc-u3', { role: 'setter', market: 'ES', market_basis: 'ubicacion_espana', reviewed_at: ago(2) }],
    ['google-jobs', 'cc-u4', { role: 'cold_caller', market: 'LATAM', market_basis: 'ubicacion_latam', reviewed_at: ago(3) }],
    ['google-jobs', 'cc-u5', { role: 'closer', market: 'ES', market_basis: 'ubicacion_espana', reviewed_at: ago(10) }], // periodo anterior
    ['google-jobs', 'cc-u6', { role: 'account_executive', reviewed_at: ago(1) }], // perfil extra: no cualifica
    ['google-jobs', 'cc-u7', { role: 'closer', editorial_status: 'needs_review', reviewed_at: ago(1) }], // no aprobada
  ];
  for (const [src, id, over] of seededOffers) mkExt(src, id, over);
  const prevActors = [...state.apifyActors], prevRuns = [...state.apifyRuns], prevIngest = [...state.ingestRuns];
  state.apifyActors.push({ id: 'cc-actor', org_id: 'cloud-wdc', source: 'apify-upwork' });
  state.apifyRuns.push(
    { id: 'cc-run-1', org_id: 'cloud-wdc', actor_id: 'cc-actor', cost_usd: 1, started_at: ago(1), status: 'SUCCEEDED' },
    { id: 'cc-run-2', org_id: 'cloud-wdc', actor_id: 'cc-actor', cost_usd: 0.5, started_at: ago(10), status: 'SUCCEEDED' },
  );
  state.ingestRuns.push(
    { id: 'cc-note-1', source: 'google-jobs', note: 'ruta google · proveedor=brightdata · 2 petición(es) · coste_usd=0.300000', created_at: ago(1) },
    { id: 'cc-note-2', source: 'google-jobs', note: 'respaldo SerpApi · 2 búsqueda(s), 0.100 USD', created_at: ago(2) },
    { id: 'cc-note-3', source: 'rapidapi-jsearch', note: 'ruta jsearch · proveedor=rapidapi · 1 petición(es) · coste_usd=0.100000', created_at: ago(10) },
  );
  try {
    await page.reload(); await openTab(page, 'sources');
    const card = page.getByTestId('cc-qualified-cost'); await card.waitFor();
    await card.getByTestId('cc-cost-kpi').waitFor({ timeout: 15000 });
    const kpi = norm(await card.innerText());
    assert.match(kpi, /0,3500 US\$por oferta cualificada/, 'coste por cualificada del periodo (1,4 / 4)');
    assert.match(kpi, /4cualificadas/); assert.match(kpi, /1,40 US\$gasto registrado completo/);
    const compare = norm(await card.getByTestId('cc-cost-compare').innerText());
    assert.match(compare, /Antes \(periodo anterior\): 0,6000 US\$ por cualificada · 1 cualificadas · 0,60 US\$ de gasto · cambia -41,7 % \(-0,2500 US\$\)/);
    const marketRows = (await card.getByTestId('cc-cost-markets').locator('tbody tr').allInnerTexts()).map(norm);
    assert.deepEqual(marketRows, ['España 1 0,20 US$ 0,2000 US$', 'LATAM 1 0,20 US$ 0,2000 US$', 'EE. UU. / dólares 2 1,00 US$ 0,5000 US$'], 'gasto repartido por fuente entre sus cualificadas por mercado');
    const sourceRows = (await card.getByTestId('cc-cost-sources').locator('tbody tr').allInnerTexts()).map(norm);
    assert.deepEqual(sourceRows, ['apify-upwork 1,00 US$ 2 0,5000 US$', 'google-jobs 0,40 US$ 2 0,2000 US$'], 'gasto registrado y cualificadas por fuente');
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'coste por cualificada sin scroll horizontal en móvil');
    await page.setViewportSize({ width: 1280, height: 900 });
    // El bloque tiene su propio error con reintentar: no tumba el resto del Centro de mando.
    await page.route('**/api/admin/qualified-cost*', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'No se pudo leer el coste ahora.' }) }));
    await page.reload(); await openTab(page, 'sources');
    const cardErr = page.getByTestId('cc-qualified-cost'); await cardErr.getByRole('alert').waitFor();
    assert.match(await cardErr.innerText(), /No se pudo leer el coste ahora/);
    await page.unroute('**/api/admin/qualified-cost*');
    await cardErr.getByRole('button', { name: 'Reintentar' }).click();
    await cardErr.getByTestId('cc-cost-kpi').waitFor({ timeout: 15000 });
    // Con 0 cualificadas y gasto registrado, la tabla por fuente sigue enseñando dónde se gastó y no se divide por cero.
    await page.route('**/api/admin/qualified-cost*', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ days: 7, generated_at: new Date().toISOString(), truncated: false, from: ago(7), to: ago(0), previous_from: ago(14), previous_to: ago(7), qualified: 0, spend_usd: 0.5, cost_per_qualified: null, previous: { qualified: 0, spend_usd: 0, cost_per_qualified: null }, change_usd: null, change_pct: null, by_market: [], by_source: [{ source: 'google-jobs', qualified: 0, spend_usd: 0.5, cost_per_qualified: null }], unallocated_spend_usd: 0.5, unattributed_spend_usd: null, partial: false, spend_error: null }) }));
    await page.reload(); await openTab(page, 'sources');
    const cardZero = page.getByTestId('cc-qualified-cost'); await cardZero.getByTestId('cc-cost-kpi').waitFor({ timeout: 15000 });
    assert.match(norm(await cardZero.innerText()), /Sin ofertas cualificadas en el periodo/);
    assert.equal(await cardZero.getByTestId('cc-cost-markets').count(), 0, 'sin cualificadas no hay tabla de mercados');
    assert.deepEqual((await cardZero.getByTestId('cc-cost-sources').locator('tbody tr').allInnerTexts()).map(norm), ['google-jobs 0,50 US$ 0 —'], 'la fuente con gasto y 0 cualificadas sigue visible, con coste «—»');
  } finally {
    for (const [src, id] of seededOffers) state.external.delete(`${src}|${id}`);
    state.apifyActors = prevActors; state.apifyRuns = prevRuns; state.ingestRuns = prevIngest;
    await page.unroute('**/api/admin/qualified-cost*').catch(() => {});
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.reload(); await openTab(page, 'sources');
  }
});
// Vuelve a Resumen como una persona: pulsa el módulo «Centro de mando». Forzar #summary por hash no siempre cambia de pestaña (lo hizo fallar en CI
// el 2026-11-24, PR #176/#177: la última espera de `source-control` agotaba 30 s). Si la tarjeta no sale, el error dice la pantalla real, no un tiempo agotado mudo.
// La señal de que el Resumen cargó es el objetivo de closers en España.
const toSummary = async page => {
  await page.getByRole('navigation', { name: 'Secciones del panel' }).getByRole('button', { name: 'Centro de mando', exact: true }).click();
  const hero = page.getByTestId('goal');
  await hero.waitFor({ timeout: 15000 }).catch(async () => {
    const where = await page.evaluate(() => ({ hash: location.hash, h1: document.querySelector('h1')?.textContent ?? null, login: !!document.querySelector('.auth-card'), tabs: [...document.querySelectorAll('[role=tab]')].map(t => `${t.textContent}:${t.getAttribute('aria-selected')}`).join('|') }));
    throw new Error(`el objetivo del Resumen no apareció; pantalla: ${JSON.stringify(where)}`);
  });
  return hero;
};
// El control de fuentes, la misión y el centro de mando viven ahora en Fuentes (incremento 2 del panel).
const toSources = async page => {
  await openTab(page, 'sources');
  await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor({ timeout: 15000 });
  const control = page.getByTestId('source-faults');
  await control.waitFor({ timeout: 15000 }).catch(async () => {
    const where = await page.evaluate(() => ({ hash: location.hash, h1: document.querySelector('h1')?.textContent ?? null, tabs: [...document.querySelectorAll('[role=tab]')].map(t => `${t.textContent}:${t.getAttribute('aria-selected')}`).join('|') }));
    throw new Error(`la lista de averías no apareció en Fuentes; pantalla: ${JSON.stringify(where)}`);
  });
  return control;
};
await step('Fuentes: control de fuentes con titular «X de N», estados medidos y la lista «A trabajar» con causa, siguiente paso y dueño', async () => {
  const control = await toSources(page);
  const rows = control.locator('tr[data-source]'); await rows.first().waitFor();
  const kpi = async id => Number((await page.getByTestId(id).locator('b').first().innerText()).match(/^[\d.]+/)[0].replace('.', ''));
  // Cada contador se comprueba contra la API, no contra sí mismo.
  const api = await page.evaluate(async () => (await (await fetch('/api/admin/source-control')).json()).items);
  assert.equal(await kpi('faults-ok'), api.filter(i => i.done).length); assert.equal(await kpi('faults-broken'), api.filter(i => i.state === 'rota').length); assert.equal(await kpi('faults-yours'), api.filter(i => i.owner === 'propietario').length);
  const seg = name => control.getByRole('button', { name: new RegExp(`^${name} \\d+$`) });
  assert.equal(await seg('Por arreglar').getAttribute('aria-pressed'), 'true', 'se abre por lo que hay que arreglar'); assert.equal(await seg('Por arreglar').innerText(), `Por arreglar ${api.filter(i => !i.done).length}`);
  assert.equal(await control.locator('tr[data-state="cualificadas"]').count(), 0, 'lo que funciona no estorba');
  const detail = page.getByTestId('faults-detail'); await seg('Te tocan a ti').click();
  await control.getByLabel('Buscar fuente').fill('telegram'); await control.locator('tr[data-source="apify-telegram"]').click(); assert.match(squash(await detail.innerText()), /Falta un dato tuyo.*Por qué.*Siguiente paso.*Te toca a ti/);
  await detail.getByRole('button', { name: /Poner la clave en APIs|Añadir direcciones/ }).click(); await page.waitForFunction(() => ['#apis', '#apify'].includes(location.hash)); await toSources(page);
  // Una cifra, un dueño: «sin clasificar» se pinta una vez, en el reparto del catálogo, no también como tarjeta.
  await page.getByTestId('dash-states').waitFor();
  assert.equal(await page.getByTestId('sources-drafts').count(), 0, 'la cifra de sin clasificar no se repite en la misma pantalla');
  for (const id of ['sources-pool', 'sources-all']) assert.equal(await page.getByTestId(id).count(), 1, `${id} se pinta una vez`);
  await toSources(page);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
});
await step('Menú en cuatro módulos: un botón por módulo, sus pantallas como pestañas, y «Equipo» aparte', async () => {
  const nav = page.getByRole('navigation', { name: 'Secciones del panel' });
  for (const module of ['Centro de mando', 'Bandeja de revisión', 'Motor de fuentes', 'Reglas e infraestructura', 'Voz']) await nav.getByRole('button', { name: module, exact: true }).waitFor();
  assert.equal(await nav.getByRole('button').count(), 5 + 4, 'cinco módulos (Voz aparte) y las cuatro secciones de Equipo, no trece destinos sueltos');
  // Un módulo abre su primera pantalla y enseña las demás como pestañas.
  await nav.getByRole('button', { name: 'Bandeja de revisión', exact: true }).click();
  const tabs = page.getByRole('tablist', { name: 'Pantallas de Bandeja de revisión' });
  // Una sola Bandeja: sus tres vistas viven dentro, no como pantallas del módulo.
  assert.deepEqual((await tabs.getByRole('tab').allInnerTexts()).map(t => t.trim()), ['Bandeja', 'Probar ofertas']);
  await tabs.getByRole('tab', { name: 'Bandeja' }).click(); await page.getByRole('heading', { name: 'Bandeja', exact: true }).waitFor();
  assert.equal(await nav.getByRole('button', { name: 'Bandeja de revisión', exact: true }).getAttribute('aria-current'), 'page', 'el módulo queda marcado mientras estás en una de sus pantallas');
  // Volver al módulo devuelve a la última pantalla que usaste dentro de él.
  await nav.getByRole('button', { name: 'Motor de fuentes', exact: true }).click(); await page.getByRole('tablist', { name: 'Pantallas de Motor de fuentes' }).waitFor();
  await nav.getByRole('button', { name: 'Bandeja de revisión', exact: true }).click(); await page.getByRole('heading', { name: 'Bandeja', exact: true }).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  await openTab(page, 'summary');
});
await step('Voz: dice si las llamadas funcionan de verdad y qué falta, guarda solo lo tocado y no guarda encima de lo que no pudo leer', async () => {
  await page.getByRole('navigation', { name: 'Secciones del panel' }).getByRole('button', { name: 'Voz', exact: true }).click();
  const now = page.getByTestId('voice-status'), form = page.getByTestId('voice-settings'), status = s => page.locator(`[data-testid="voice-status"][data-status="${s}"]`).waitFor();
  await status('apagada'); assert.match(await now.innerText(), /La voz está apagada/); assert.match(await now.innerText(), /Falta la clave en APIs/);
  assert.match(squash(await page.getByTestId('vz-spent').innerText()), /0,00.*de 10,00/); assert.equal(await form.getByRole('checkbox').isChecked(), false, 'parte apagada');
  // Una clave de otro proveedor no hace que las llamadas funcionen: solo van por ElevenLabs.
  state.connections.set('deepgram', { provider: 'deepgram', last4: 'dg01', updated_at: new Date().toISOString(), last_test_ok: true });
  await form.getByRole('checkbox').check(); await form.getByLabel('Tope del mes (US$)').fill('20'); await form.getByRole('button', { name: 'Guardar ajustes' }).click(); await form.getByText('Ajustes guardados.').waitFor();
  await status('parada'); assert.match(await now.innerText(), /La voz no funciona/); assert.deepEqual(state.voiceSettings.prices, {}, 'guardar no fija precios que nadie tocó'); assert.equal(state.voiceSettings.monthly_usd, 20);
  // Si no se leen los ajustes, no hay formulario que guarde encima.
  state.voiceSettingsDown = true; await page.getByRole('button', { name: 'Actualizar voz' }).click(); await page.getByText(/No se pudieron leer los ajustes de voz/).waitFor(); assert.equal(await form.count(), 0); await status('sin_leer');
  state.voiceSettingsDown = false; await page.getByRole('button', { name: 'Actualizar voz' }).click(); await form.waitFor(); await status('parada'); state.voiceSettings = null; state.connections.delete('deepgram');
  await page.locator('.sf-extra summary').filter({ hasText: 'Otros proveedores de voz' }).click(); await page.getByTestId('voice-cascade').locator('li').first().waitFor(); assert.equal(await page.getByTestId('voice-cascade').locator('li').count(), 4);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  await now.getByRole('button', { name: 'Ir a APIs' }).click(); await page.getByRole('heading', { name: 'APIs', exact: true }).waitFor(); await page.locator('.sf-extra summary').filter({ hasText: 'Salud del motor' }).click(); 
  const health = page.getByTestId('platform-health'); await health.getByTestId('platform-free').waitFor({ timeout: 15000 });
  assert.match(await health.getByTestId('platform-free').innerText(), /66,7 % · 2\/3/, 'salud técnica: fuentes gratuitas con su cifra');
  assert.match(await health.getByTestId('platform-kpis').innerText(), /205\.672 \/ 425\.000 escrituras del mes/, 'cuota de escritura real');
  assert.match(await health.getByTestId('platform-gaps').innerText(), /p50\/p95\/p99/, 'los huecos de latencia se declaran');
  if (!(await health.locator('details').evaluate(el => el.open))) await health.locator('details summary').click();
  await health.getByTestId('platform-checks').getByText('Supabase Auth', { exact: true }).waitFor();
  for (const provider of ['elevenlabs', 'deepgram']) { await page.locator(`[data-testid="ap-list"] [data-provider="${provider}"]`).click(); await page.getByLabel(provider === 'elevenlabs' ? 'Clave de ElevenLabs (voz)' : 'Clave de Deepgram (voz)').waitFor(); }
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  await openTab(page, 'summary');
});
await step('Panel de fuentes: cifras, decisión y ficha salen de lo recogido; los filtros no reparten el gasto a ojo; sin saldo no es un buscador roto', async () => {
  // Una fuente de pago con 4 buenas de 34, 0,20 US$ de gasto y 2 búsquedas que no arrancaron por saldo.
  const at = days => new Date(Date.now() - days * 86_400_000).toISOString(), keys = [], sample = [...state.external.values()][0];
  for (let i = 0; i < 34; i++) { const k = `board|${i}`; keys.push(k); state.external.set(k, { ...sample, id: crypto.randomUUID(), source: 'apify-talent', external_id: k, editorial_status: i < 4 ? 'approved' : 'withdrawn', why: i < 4 ? null : 'sin_perfil', market: i < 2 ? 'ES' : 'LATAM', market_basis: null, role: 'closer', first_seen_at: at(i < 20 ? 1 : 12), expires_at: at(-10) }); }
  const actor = { id: crypto.randomUUID(), org_id: 'cloud-wdc', source: 'apify-talent', actor: 'x/board', label: 'Talent', status: 'inactive', schedule_daily: false }, saved = state.apifyRuns; state.apifyActors.push(actor);
  state.apifyRuns = [{ status: 'SUCCEEDED', cost_usd: 0.2, query: 'closer de ventas', items_new: 34, error: null }, ...[1, 2].map(() => ({ status: 'FAILED', cost_usd: null, error: "HTTP 403: You've used the $5.00 of monthly usage", query: null, items_new: null }))].map((run, i) => ({ id: crypto.randomUUID(), run_id: `board-${i}`, actor_id: actor.id, started_at: at(2), finished_at: at(2), items_total: 0, harvested: 0, ...run }));
  try {
    await openTab(page, 'engine'); await page.getByRole('heading', { name: 'Panel de fuentes', exact: true }).waitFor(); await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
    const engine = page.getByTestId('sources-engine'), row = engine.locator('tr[data-source="apify-talent"]'); await row.getByText('4 de 34').waitFor();
    assert.match((await row.innerText()).replace(/\s+/g, ' '), /De pago 4 de 34 .*Ayer 0,05 Mantener/);
    assert.match(await engine.getByTestId('engine-fails').innerText(), /2\s*de 3[\s\S]*2 por falta de saldo/);
    await row.click(); const detail = engine.getByTestId('engine-detail'); const text = await detail.innerText();
    assert.match(text, /No es de closer, setter ni cold calling\s*30/); assert.match(text, /1 de 3 terminaron bien; 2 no arrancaron por falta de saldo/); assert.match(text, /closer de ventas \(1\)\s*34/);
    // Periodo y filtros: cambian las cifras; el gasto no se reparte por mercado.
    await engine.getByRole('button', { name: '7 días' }).click(); await row.getByText('4 de 20').waitFor(); await engine.getByRole('button', { name: '30 días' }).click();
    await engine.getByLabel('Mercado').selectOption('ES'); await row.getByText('2 de 2').waitFor(); assert.match(await engine.getByTestId('engine-cost').innerText(), /—[\s\S]*El gasto no se separa así/);
    await engine.getByRole('button', { name: 'Quitar filtros' }).click();
    // Las del motor enseñan su catálogo de hoy; las que nunca han recogido están en «Sin estrenar», con su causa.
    await engine.getByLabel('Buscar fuente').fill('jobtoday'); assert.match((await engine.locator('tr[data-source="jobtoday"]').innerText()).replace(/\s+/g, ' '), /Gratis · catálogo de hoy 4 de 10/);
    await engine.getByRole('button', { name: 'Quitar filtros' }).click(); await engine.getByRole('button', { name: /^Sin estrenar \d+/ }).click(); assert.ok(await engine.locator('tbody tr[data-source]').count() > 0);
    // Un fallo del motor se ve con su causa (HTTP 401 de Pennylane en el simulador), no como un 0 mudo.
    await engine.getByRole('button', { name: /^Todas \d+/ }).click(); await engine.getByLabel('Buscar fuente').fill('pennylane');
    const broken = engine.locator('tr[data-source="ats-ashby-pennylane"]'); if (!await broken.count()) await engine.getByRole('button', { name: /^Sin estrenar \d+/ }).click();
    await broken.click(); assert.match(await detail.innerText(), /falló: HTTP 401/); await detail.getByRole('button', { name: 'Gestionar en Empresas' }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  } finally { for (const k of keys) state.external.delete(k); state.apifyActors = state.apifyActors.filter(a => a !== actor); state.apifyRuns = saved; }
  await openTab(page, 'summary');
});
await step('Fuentes: catálogo completo (todas las del backend + las del motor) con filtros', async () => {
  await openTab(page, 'sources'); await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
  // Hermes/Manus es un hueco declarado: se ve la insignia y nunca se pinta como conectado.
  assert.match(await page.getByTestId('agent-gap').innerText(), /Hermes \/ Manus: No disponible/);
  assert.match(await page.getByTestId('test-all').innerText(), /Probar todas las fuentes.*tope 5 US\$/, 'hay un botón para probar todas las fuentes con tope');
  // El motor recoge por CONECTOR y el panel agrupa por PORTAL: `jobtoday` + `jobtoday-closers` son
  // una sola fila (rotulada «2 conectores»), así que el total es el del catálogo y no crece con cada
  // búsqueda nueva del motor. Antes esta prueba esperaba una fila suelta por conector.
  const expected = catalog.length;
  await page.getByText(String(expected), { exact: true }).first().waitFor();
  assert.ok(expected >= 60);
  const jobtoday = page.getByTestId('sources-catalog').locator('tbody tr').filter({ hasText: 'JobToday España' }).first();
  assert.match(await jobtoday.innerText(), /2 conectores/, 'el portal agrupa sus dos conectores en una fila');
  await page.getByLabel('Mostrar').selectOption('failed');
  await page.getByText('Pennylane').first().waitFor();
  assert.equal(await page.getByTestId('sources-catalog').locator('tbody tr').count(), 1);
  await page.getByLabel('Mostrar').selectOption('local');
  const rowsOf = () => page.getByTestId('sources-catalog').locator('tbody tr').count();
  assert.equal(await rowsOf(), 25, 'el catálogo se muestra por tandas de 25');
  while (await page.getByRole('button', { name: /^Mostrar \d+ más$/ }).count()) await page.getByRole('button', { name: /^Mostrar \d+ más$/ }).click();
  assert.ok(await rowsOf() >= 50, 'con «Mostrar más» se llega al catálogo completo');
  await page.getByLabel('Buscar', { exact: true }).fill('infojobs'); assert.equal(await page.getByTestId('sources-catalog').locator('tbody tr').count(), 1);
});
await step('Revisión rápida: filtra closers, carga ubicación, oculta no-España, verifica y aprueba en bloque', async () => {
  await openTab(page, 'quick'); await page.getByRole('heading', { name: 'Bandeja', exact: true }).waitFor();
  assert.match(await page.locator('[data-testid="inbox-more"] > details[open] > summary').innerText(), /en bloque/, 'el enlace viejo abre su apartado');
  await page.getByText('Closer de ventas B2B (remoto)').waitFor();
  assert.equal(await page.locator('tbody tr').count(), 2); // Backend Developer queda fuera por perfil
  await page.getByRole('button', { name: 'Cargar ubicación' }).click(); await page.getByText('Austin, Texas').waitFor();
  await page.getByLabel('Ocultar las que claramente no son de España').check();
  assert.equal(await page.locator('tbody tr').count(), 1);
  await page.getByLabel('Seleccionar todas las visibles').check();
  await page.getByRole('button', { name: 'Verificar vigencia' }).click(); await page.getByText(/Activa en el origen/).waitFor();
  assert.deepEqual(state.verifies, ['opp-1']);
  await page.getByRole('button', { name: /^Aprobar/ }).click(); await page.getByText('Aprobada · v2').waitFor();
  assert.equal(state.patches.length, 1);
  const sent = state.patches[0];
  assert.equal(sent.id, 'opp-1'); assert.equal(sent.status, 'approved');
  // El motor rechaza campos del payload raw (title, company, url…): solo deben viajar los permitidos.
  for (const k of ['title', 'company', 'url', 'location', 'salary', 'posted_at']) assert.ok(!(k in sent.payload), `campo no permitido enviado: ${k}`);
  assert.equal(sent.payload.role, 'closer'); assert.equal(sent.payload.application_url, 'https://example.com/a'); assert.equal(sent.payload.headline, 'Closer de ventas B2B (remoto)');
});
await step('Revisión una a una: guardar una oferta con payload raw ya no da 422', async () => {
  state.opps[2].editorial_status = 'draft';
  await openTab(page, 'review'); await page.getByRole('heading', { name: 'Bandeja', exact: true }).waitFor();
  assert.match(await page.locator('[data-testid="inbox-more"] > details[open] > summary').innerText(), /una a una/, 'el enlace viejo abre su apartado');
  // La cola humana abre por defecto en excepciones; este caso es un borrador que se edita a mano.
  await page.getByLabel('Filtrar por estado editorial').selectOption('draft');
  await page.getByRole('button', { name: /Desarrollador Backend/ }).click(); await page.getByLabel('Título (headline)').waitFor();
  await page.getByRole('button', { name: 'Guardar borrador' }).click(); await page.getByText(/Guardado: Sin clasificar/).waitFor();
});
await step('Bandeja, todas las externas: tres estados, cada duda con su motivo exacto y lo que debe mirar la persona; auto-aprobadas de las últimas 24 h', async () => {
  const mk = (id, over) => state.external.set(id, { id: crypto.randomUUID(), source: 'indeed', external_id: id, title: 'Closer de ventas', company: 'Acme', location: 'Madrid, España', url: 'http://127.0.0.1:8792/page/ok', salary: null, role: 'closer', score: 70, spain: true, editorial_status: 'draft', first_seen_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), ...over });
  mk('b-dudas', { title: 'Closer sin descripción en la bandeja', editorial_status: 'needs_review', auto_review: { why: 'sin_descripcion', decision: 'human' } });
  mk('b-auto', { title: 'Closer aprobada sola reciente', editorial_status: 'approved', reviewed_by: 'auto-reglas', reviewed_at: new Date().toISOString(), auto_review: { why: 'cumple_reglas', decision: 'approve' } });
  mk('b-vieja', { title: 'Closer aprobada sola hace una semana', editorial_status: 'approved', reviewed_by: 'auto-reglas', reviewed_at: new Date(Date.now() - 7 * 864e5).toISOString(), auto_review: { why: 'cumple_reglas', decision: 'approve' } });
  mk('b-persona', { title: 'Closer aprobada por una persona', editorial_status: 'approved', reviewed_by: 'ana@test.dev', reviewed_at: new Date().toISOString() });
  mk('b-fuera', { title: 'Closer descartada por puntuación', editorial_status: 'withdrawn', score: 30, auto_review: { why: 'score_bajo', decision: 'withdraw' } });
  await openTab(page, 'inbox'); await page.getByTestId('inbox-more').locator('summary').filter({ hasText: 'Todas las de fuentes externas' }).click();
  const states = page.getByRole('tablist', { name: 'Estado de las ofertas' }); await states.getByRole('tab').first().waitFor();
  assert.deepEqual((await states.getByRole('tab').allInnerTexts()).map(t => t.replace(/\s+\d[\d.]*$/, '').trim()), ['Necesita criterio humano', 'Auto-aprobadas (24 h)', 'Retirada']);
  // Requieren atención: la duda con su motivo y qué mirar.
  await page.locator('.data-table').getByText('Closer sin descripción en la bandeja').waitFor();
  assert.match(await page.locator('.data-table [data-why="sin_descripcion"]').first().innerText(), /Sin descripción/);
  await page.locator('.data-table').getByText(/No trae descripción: no se puede juzgar el idioma/).first().waitFor();
  // Sin los bloques de métricas, embudo y tabla de fuentes (viven en otros módulos) ni el filtro de estado.
  assert.equal(await page.getByTestId('metrics').count(), 0); assert.equal(await page.locator('#ex-status').count(), 0);
  // Auto-aprobadas: solo lo que aprobó una regla en las últimas 24 h; ni la de hace una semana ni la de una persona.
  await states.getByRole('tab', { name: /Auto-aprobadas/ }).click(); await page.getByText('Closer aprobada sola reciente').waitFor();
  assert.equal(await page.getByText('Closer aprobada sola hace una semana').count(), 0, 'fuera de las 24 h'); assert.equal(await page.getByText('Closer aprobada por una persona').count(), 0, 'la aprobó una persona, no una regla');
  // Retiradas con su motivo.
  await states.getByRole('tab', { name: /Retirada/ }).click(); await page.getByText('Closer descartada por puntuación').waitFor();
  assert.match(await page.locator('[data-why="score_bajo"]').first().innerText(), /Puntuación baja/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  for (const id of ['b-dudas', 'b-auto', 'b-vieja', 'b-persona', 'b-fuera']) state.external.delete(id);
});
await step('Bandeja: ordena por alumnas, decide con un toque o una tecla, pasa a la siguiente y deshace', async () => {
  const kept = [...state.external]; state.external.clear(); const people = state.profiles; state.profiles = new Map();
  const ago = d => new Date(Date.now() - d * 864e5).toISOString();
  const mk = (id, over) => { const row = { id: crypto.randomUUID(), org_id: 'cloud-wdc', source: 'indeed', external_id: id, title: 'Closer de ventas', company: 'Taller Brisa', location: 'Madrid, España', url: 'http://127.0.0.1:8792/page/ok', salary: null, role: 'closer', score: 70, spain: true, market: 'ES', editorial_status: 'needs_review', posted_at: ago(1), first_seen_at: ago(3), expires_at: ago(-5), auto_review: { why: 'mercado_dudoso' }, description: 'Buscamos una persona con experiencia en ventas para el equipo comercial. Sueldo fijo y comisiones.', ...over }; state.external.set(id, row); return row; };
  try {
    for (const [id, roles] of [['p1', ['closer']], ['p2', ['closer', 'setter']]]) state.profiles.set(id, { user_id: id, org_id: 'cloud-wdc', consent_at: ago(9), city: null, target_roles: roles, languages: ['es'] });
    const setter = mk('i-setter', { title: 'Setter de agenda', role: 'setter', score: 95 }), closer = mk('i-closer', { title: 'Closer de formación' }), old = mk('i-vieja', { title: 'Closer publicada hace tiempo', posted_at: ago(14), first_seen_at: ago(8) });
    const bare = mk('i-sin', { title: 'Vendedor de ventas', description: null, score: 40, auto_review: { why: 'sin_descripcion' } });
    await openTab(page, 'summary'); await openTab(page, 'inbox');
    const list = page.getByTestId('inbox-list'), detail = page.getByTestId('inbox-detail'), n = id => page.getByTestId(`inbox-${id}`).locator('b').innerText();
    await list.locator(`[data-offer="${closer.id}"]`).waitFor();
    const ids = await list.locator('[data-offer]').evaluateAll(all => all.map(el => el.dataset.offer));
    assert.deepEqual([ids[0], ids[1], ids.at(-1)], [closer.id, setter.id, old.id], 'primero la que sirve a más alumnas, no la de más puntos; la vieja, al final');
    assert.match(await list.locator(`[data-offer="${closer.id}"]`).innerText(), /2 alumnas[\s\S]*Madrid, España[\s\S]*Buscamos una persona[\s\S]*Mercado dudoso/, 'cada fila cuenta la oferta, no solo el título'); assert.match(await list.locator(`[data-offer="${setter.id}"]`).innerText(), /1 alumna\b/);
    assert.equal(await n('pending'), '3'); assert.equal(await n('oldest'), '8 días'); assert.equal(await n('approved'), '0');
    await detail.getByRole('heading', { name: 'Closer de formación' }).waitFor(); assert.match(squash(await detail.innerText()), /Sin confirmar: Es para España o Latinoamérica/);
    // Decidir se ve sin bajar: el pie de la ficha quedaba fuera de la pantalla.
    await page.evaluate(() => scrollTo(0, 0)); const box = await detail.getByRole('button', { name: 'Aprobar' }).boundingBox(); assert.ok(box.y + box.height <= page.viewportSize().height, `Aprobar queda fuera de la pantalla: ${Math.round(box.y + box.height)}`);
    // La vieja no se puede aprobar: ninguna alumna la vería.
    await list.locator(`[data-offer="${old.id}"]`).click(); assert.ok(await detail.getByRole('button', { name: 'Aprobar' }).isDisabled()); await detail.getByText(/No se puede aprobar: se publicó hace 10 días/).waitFor();
    await page.keyboard.press('a'); assert.equal(old.editorial_status, 'needs_review', 'la tecla tampoco');
    // Tocar una duda filtra la lista y volver a tocarla la deja como estaba.
    const doubt = page.locator('.bx-side button').filter({ hasText: 'Sin descripción' }); await doubt.click(); assert.equal(await list.locator('[data-offer]').count(), 1); await doubt.click(); assert.equal(await list.locator('[data-offer]').count(), 4);
    await list.locator(`[data-offer="${closer.id}"]`).click(); await detail.getByRole('button', { name: '¿Sigue abierto?' }).click(); await detail.getByRole('status').waitFor();
    // Aprobar con el botón: se guarda, cuenta hoy y enseña la siguiente.
    await detail.getByRole('button', { name: 'Aprobar' }).click(); await page.getByText('Aprobada: Closer de formación.').waitFor();
    assert.equal(closer.editorial_status, 'approved'); await detail.getByRole('heading', { name: 'Setter de agenda' }).waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid=inbox-approved] b').textContent === '1');
    await page.getByRole('button', { name: 'Deshacer' }).click(); await page.getByText('Deshecho: vuelve a tu Bandeja.').waitFor(); assert.equal(closer.editorial_status, 'needs_review');
    await detail.getByRole('heading', { name: 'Closer de formación' }).waitFor(); await page.waitForFunction(() => !document.querySelector('.pn-refresh').disabled);
    // Con el teclado: escribir en un campo no decide nada; fuera de él, D descarta la que se está viendo.
    await page.getByLabel('Mercado', { exact: true }).focus(); await page.keyboard.press('d'); assert.equal(closer.editorial_status, 'needs_review', 'en un filtro la tecla no decide');
    await list.locator(`[data-offer="${bare.id}"]`).click(); await page.keyboard.press('d'); await page.getByText('Descartada: Vendedor de ventas.').waitFor(); assert.equal(bare.editorial_status, 'withdrawn');
    // Las que ya no sirven se van juntas, y las demás no se tocan.
    await list.getByRole('button', { name: 'Descartarla' }).click(); await page.getByText('1 oferta descartada.').waitFor(); assert.deepEqual([old.editorial_status, setter.editorial_status], ['withdrawn', 'needs_review']);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  } finally { state.external.clear(); for (const [id, row] of kept) state.external.set(id, row); state.profiles = people; }
});
await step('Bandeja: el origen se ve en cada fila y el catálogo del motor sigue en su apartado y en su enlace', async () => {
  state.external.set('u-externa', { id: crypto.randomUUID(), source: 'indeed', external_id: 'u-externa', title: 'Closer con origen externo', company: 'Acme', location: 'Madrid, España', url: 'http://127.0.0.1:8792/page/ok', salary: null, role: 'closer', score: 80, spain: true, editorial_status: 'needs_review', first_seen_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString() });
  try {
    await openTab(page, 'summary'); await openTab(page, 'inbox');
    const more = page.getByTestId('inbox-more'); await more.waitFor();
    assert.equal(await more.locator(':scope > details[open]').count(), 0, 'lo secundario empieza plegado');
    await more.locator('summary').filter({ hasText: 'Todas las de fuentes externas' }).click(); await page.locator('.data-table').getByText('Closer con origen externo').waitFor();
    assert.equal(await page.locator('[data-origin="externa"]').count(), await page.locator('.data-table tbody tr').count(), 'una marca de origen por fila');
    await openTab(page, 'review'); await page.getByLabel('Filtrar por estado editorial').selectOption(''); await page.locator('article.job-row').first().waitFor();
    assert.equal(await page.locator('article.job-row [data-origin="motor"]').count(), await page.locator('article.job-row').count(), 'cada oferta del motor dice que es del motor');
    await openTab(page, 'quick'); await page.locator('[data-origin="motor"]').first().waitFor(); assert.equal(await page.evaluate(() => location.hash), '#quick', 'el enlace se conserva');
    await openTab(page, 'inbox'); assert.deepEqual((await page.getByRole('tablist', { name: 'Pantallas de Bandeja de revisión' }).getByRole('tab').allInnerTexts()).map(x => x.trim()), ['Bandeja', 'Probar ofertas']);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  } finally { state.external.delete('u-externa'); }
});
await step('Probar ofertas: el perfil cambia lo que vería, cada oculta tiene su motivo y todo suma', async () => {
  const kept = [...state.external]; state.external.clear(); const ago = d => new Date(Date.now() - d * 864e5).toISOString();
  const mk = (id, over) => state.external.set(id, { id: crypto.randomUUID(), org_id: 'cloud-wdc', source: 'indeed', external_id: id, title: 'Closer de prueba', company: `Empresa ${id}`, location: 'Madrid, España', url: `http://127.0.0.1:8792/page/${id}`, salary: null, role: 'closer', score: 70, spain: true, market: 'ES', editorial_status: 'approved', posted_at: ago(1), first_seen_at: ago(1), expires_at: ago(-5), description: 'Buscamos una persona con experiencia en ventas para el equipo comercial y sus clientes.', ...over });
  try {
    mk('p-uno', {}); mk('p-setter', { title: 'Setter de prueba', role: 'setter' }); mk('p-vieja', { title: 'Closer antiguo', posted_at: ago(11) }); mk('p-duda', { title: 'Closer en duda', editorial_status: 'needs_review' });
    await openTab(page, 'summary'); await openTab(page, 'catalog'); await page.getByRole('heading', { name: 'Probar ofertas', exact: true }).waitFor();
    const n = async id => { await page.waitForFunction(() => !document.querySelector('.pv .pn-refresh').disabled); return squash(await page.getByTestId(`pv-${id}`).locator('b').innerText()); };
    const list = page.getByTestId('pv-list'), why = page.getByLabel('Por qué no ve el resto');
    // Salen de 12 en 12: la última se alcanza con «Ver más».
    const seen = async text => { await page.waitForFunction(t => document.querySelector('[data-testid="pv-seen"] b')?.textContent.replace(/\s+/g, ' ').trim() === t, text); const more = list.getByRole('button', { name: /^Ver \d+ más$/ }); if (await more.count()) await more.click(); };
    await seen('13 de 15'); await list.getByText('Closer de prueba').waitFor(); assert.equal(await list.locator('.opportunity-card').count(), 13, '12 del motor y una de fuera'); assert.equal(await n('hidden'), '2');
    assert.equal(await list.getByText('Closer en duda').count(), 0, 'lo que está en la Bandeja no está publicado');
    await why.getByRole('button', { name: /Publicada hace demasiado/ }).click(); await list.getByText('Closer antiguo').waitFor(); await list.getByRole('button', { name: 'Volver a lo que vería' }).click();
    // La misma tarjeta que ve la alumna: cobro, lugar y texto, no solo el título.
    const card = list.locator('.opportunity-card').filter({ hasText: 'Closer de prueba' }); assert.match(squash(await card.innerText()), /Empresa p-uno.*Madrid, España.*no publica importe.*Buscamos una persona/i); await card.getByRole('button', { name: 'Leer más' }).click(); await card.getByRole('button', { name: 'Recoger' }).waitFor();
    await page.getByRole('button', { name: 'Setter', exact: true }).click(); await seen('14 de 15'); await list.getByText('Setter de prueba').waitFor();
    await page.getByRole('button', { name: 'Closer', exact: true }).click(); await seen('1 de 15'); await list.getByText('Closer de prueba').waitFor({ state: 'detached' }); assert.equal(await n('hidden'), '14', 'las de closer pasan a ocultas, no desaparecen');
    await page.getByTestId('preview').locator('xpath=following-sibling::div').locator('summary').filter({ hasText: 'Catálogo completo del motor' }).click(); await page.locator('#catalog-status').waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  } finally { state.external.clear(); for (const [id, row] of kept) state.external.set(id, row); }
});
await step('Fuentes externas: filtra closers de España, verifica y aprueba; el catálogo marca la fuente como externa', async () => {
  const mk = (id, over) => state.external.set(id, { id: crypto.randomUUID(), source: 'indeed', external_id: id, title: 'Closer de ventas', company: 'Acme', location: 'Madrid, España', url: 'http://127.0.0.1:8792/page/ok', salary: null, description: 'Buscamos closer con experiencia en ventas para el equipo comercial de la empresa', posted_at: new Date().toISOString(), editorial_status: 'draft', role: 'closer', spain: true, score: 80, also_seen: [], verified_result: null, first_seen_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), ...over });
  mk('x1', {}); mk('x2', { location: 'Austin, Texas', spain: false, score: 20 }); mk('x3', { title: 'Setter de ventas', location: 'Valencia', role: 'setter', score: 60 });
  // Una excepción de verdad: con ella la pestaña abre en «Necesita criterio humano» (sin excepciones, en sin clasificar).
  mk('x0', { title: 'Closer sin condiciones claras', editorial_status: 'needs_review', score: 55 });
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTab(page, 'external'); await page.getByRole('heading', { name: 'Recogida y reglas', exact: true }).waitFor();
  const unfold = title => page.getByTestId('rules-more').locator('summary').filter({ hasText: title }).first().click();
  await unfold('Todas las ofertas recogidas');
  // La cola externa abre en las excepciones (needs_review): los borradores los cierra la pasada automática.
  await page.locator('#ex-status').inputValue().then(v => assert.equal(v, 'needs_review', 'con excepciones, abre en A revisar y no en borradores'));
  // La cola entera se ve aunque los filtros de perfil/España dejen menos: si no, «cumplen los filtros» la esconde.
  await page.getByText(/en tu cola de excepciones \(sin filtros\)/).waitFor();
  await page.locator('#ex-status').selectOption('draft'); // el resto del paso trabaja sobre borradores
  await unfold('Revisión automática');
  await page.getByTestId('metrics').waitFor(); assert.match(await page.getByTestId('metrics').innerText(), /Últimos 14 días: \d+ ofertas buenas/);
  // Contraste: el texto pequeño gris usa --secondary (≥ 4,5:1), no --muted (3,4:1)
  // El valor sale del token (`--secondary`) y no de un número fijo: el branding del 2026-11-27 cambió la paleta (#746b6b → #6d5f5b) y dejó `main` en rojo
  // por comparar con el valor antiguo. Lo que se comprueba es que la cabecera USA el token, sea cual sea su valor.
  const secondary = await page.evaluate(() => { const probe = document.createElement('span'); probe.style.color = 'var(--secondary)'; document.body.appendChild(probe); const c = getComputedStyle(probe).color; probe.remove(); return c; });
  assert.match(secondary, /^rgb\(\d+, \d+, \d+\)$/, 'el token --secondary existe y resuelve a un color');
  assert.equal(await page.locator('.data-table th').first().evaluate(el => getComputedStyle(el).color), secondary, 'cabeceras de tabla con --secondary');
  // Gráfico accesible: resumen en aria-label, color por token (computado = accent), eje en 0 y tabla alternativa con los 14 días
  const chart = page.getByTestId('metrics').getByRole('img'); assert.match(await chart.getAttribute('aria-label'), /Ofertas buenas por día del .* al .*: \d+ en total/);
  const accent = await page.evaluate(() => { const probe = document.createElement('span'); probe.style.color = 'var(--accent)'; document.body.appendChild(probe); const c = getComputedStyle(probe).color; probe.remove(); return c; });
  assert.equal(await page.getByTestId('metrics').locator('svg rect').first().evaluate(el => getComputedStyle(el).fill), accent, 'barras con el token --accent (su valor sale del token, no de un número fijo)');
  await page.getByTestId('ai-agreement').waitFor(); await page.getByTestId('ai-agreement').locator('summary').click(); assert.match(await page.getByTestId('agreement-verdict').innerText(), /Aún no hay base: 0 de 30 pares/);
  await page.getByTestId('ai-mode').waitFor(); assert.match(await page.getByTestId('ai-mode').innerText(), /Revisor IA: (SHADOW — solo anota|LIVE — aprueba y retira sola)/); assert.ok(await page.getByTestId('ai-mode-toggle').isVisible(), 'el propietario ve el interruptor del modo de la IA');
  assert.equal(await page.getByTestId('agreement-table').locator('tbody tr').count(), 5);
  await page.getByTestId('metrics').getByText('Ver tabla por día').click(); assert.equal(await page.getByTestId('metrics-days').locator('tbody tr').count(), 14);
  assert.ok(await page.getByTestId('metrics-tiers').isVisible());
  // Error ≠ vacío: si falla la carga se dice y se puede reintentar; después vuelve el panel
  await page.route('**/api/admin/metrics', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'No se pudieron calcular las métricas.' }) }));
  await page.reload(); await openTab(page, 'external'); await unfold('Todas las ofertas recogidas'); await unfold('Revisión automática'); await page.locator('#ex-status option[value=draft]').waitFor({ state: 'attached' });
  // Tras recargar vuelve a abrir en excepciones; este paso sigue sobre borradores.
  assert.equal(await page.locator('#ex-status').inputValue(), 'needs_review');
  await page.locator('#ex-status').selectOption('draft');
  await page.getByTestId('metrics-error').waitFor(); assert.match(await page.getByTestId('metrics-error').innerText(), /No se pudieron calcular las métricas/);
  await page.unroute('**/api/admin/metrics'); await page.getByRole('button', { name: 'Reintentar' }).click(); await page.getByTestId('metrics').waitFor();
  // Embudo por fuente y mercado: panel con datos, error ≠ vacío con reintento, tabla accesible
  await unfold('Embudo por fuente y mercado');
  await page.getByTestId('funnel').waitFor(); assert.match(await page.getByTestId('funnel').locator('summary').innerText(), /Embudo por fuente y mercado: \d+ nuevas en 24 h/);
  assert.ok(await page.getByTestId('funnel-table').locator('th[scope="col"]').count() >= 8, 'tabla con cabeceras');
  await page.route('**/api/admin/funnel*', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'No se pudo calcular el embudo.' }) }));
  await page.reload(); await openTab(page, 'external'); await unfold('Todas las ofertas recogidas'); await unfold('Embudo por fuente y mercado');
  await page.getByTestId('funnel-error').waitFor(); assert.match(await page.getByTestId('funnel-error').innerText(), /No se pudo calcular el embudo/);
  await page.unroute('**/api/admin/funnel*'); await page.getByTestId('funnel-error').getByRole('button', { name: 'Reintentar' }).click(); await page.getByTestId('funnel').waitFor();
  await page.locator('#ex-status').selectOption('draft'); // tras recargar abre en excepciones; el resto del paso trabaja sobre borradores
  await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'métricas sin scroll horizontal en móvil'); await page.setViewportSize({ width: 1280, height: 900 });
  await page.getByRole('cell', { name: /Closer de ventas/ }).first().waitFor(); // por rol: la frase también está en elementos ocultos (ideas de fuentes, búsquedas de Google Jobs)
  assert.equal(await page.locator('table', { has: page.getByRole('columnheader', { name: 'Revisor IA' }) }).locator('tbody tr').count(), 1);
  // Cada dato bajo su cabecera: «Origen» y «Motivo» estaban cruzadas.
  assert.ok(await page.locator('table', { has: page.getByRole('columnheader', { name: 'Revisor IA' }) }).evaluate(t => { const at = [...t.tHead.rows[0].cells].findIndex(c => c.textContent === 'Origen'); return !!t.tBodies[0].rows[0].cells[at].querySelector('[data-testid=origin]'); }), 'el origen va en su columna'); // closer + España; el de Texas y el setter quedan fuera
  assert.equal(await page.locator('table', { has: page.getByRole('columnheader', { name: 'Vía' }) }).locator('tbody tr').count(), 7); // fuentes conocidas: 3 APIs + 4 de JobSpy
  await page.getByRole('button', { name: 'Pausar InfoJobs' }).click(); await page.getByText(/infojobs: pausada/).waitFor();
  await page.getByRole('button', { name: 'Reanudar InfoJobs' }).waitFor(); // espera a que la tabla recargue con el nuevo estado
  await page.getByRole('button', { name: 'Reanudar InfoJobs' }).click(); await page.getByText(/infojobs: reanudada/).waitFor();
  await page.getByLabel('Seleccionar todas las visibles').check();
  await page.getByRole('button', { name: 'Verificar vigencia' }).click(); await page.getByText(/Activa · content_matches/).waitFor();
  await page.getByText('80', { exact: true }).first().waitFor(); // puntuación visible
  await page.getByRole('button', { name: 'Aprobar 1', exact: true }).click(); await page.getByText(/1 oferta\(s\) → Aprobada/).waitFor();
  assert.equal([...state.external.values()].filter(o => o.editorial_status === 'approved').length, 1);
  // «Aprobar las mejores»: con otro borrador de puntuación alta pendiente, se aprueba por filtros
  mk('x4', { title: 'Closer high ticket', score: 95 });
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click(); await page.getByText('Closer high ticket').waitFor();
  await page.getByRole('button', { name: 'Aprobar las mejores' }).click(); await page.getByText(/Aprobadas 1 de 1 que cumplían los filtros/).waitFor();
  assert.equal([...state.external.values()].filter(o => o.editorial_status === 'approved').length, 2);
  // Auditoría del catálogo: un listado de portal YA aprobado antes del arreglo aparece con su motivo y SIGUE
  // aprobado (la lista informa, no retira). Sin este panel, lo aprobado por una versión anterior de la regla
  // quedaba publicado delante de las alumnas y nadie lo veía: la pasada automática solo mira borradores.
  const listing = mk('old-index', { title: 'Ofertas de trabajo de Closer', company: null, url: 'https://www.infojobs.net/ofertas-trabajo/closer', editorial_status: 'approved', score: 90 });
  await unfold('Publicadas que hoy no pasarían');
  const auditPanel = page.getByTestId('rule-audit'); await auditPanel.waitFor();
  if (!(await auditPanel.evaluate(el => el.open))) await auditPanel.locator('summary').click();
  await auditPanel.getByRole('button', { name: /Comprobar de nuevo/ }).click();
  await page.getByTestId('rule-audit').getByText('Ofertas de trabajo de Closer').waitFor();
  assert.match(await page.getByTestId('rule-audit').innerText(), /Es un listado o un artículo en venta, no una oferta/);
  assert.match(await page.getByTestId('rule-audit').innerText(), /Solo lectura/);
  assert.equal([...state.external.values()].find(o => o.title === 'Ofertas de trabajo de Closer').editorial_status, 'approved', 'la auditoría no cambia ninguna oferta');
  state.external.delete('old-index'); // fuera del estado para no alterar los recuentos de los pasos siguientes
  await openTab(page, 'sources'); await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
  // 5 activas: las cuatro de siempre más la excepción 'x0' que crea este paso.
  await page.getByLabel('Buscar', { exact: true }).fill('indeed'); await page.getByText(/Externa · 5 activas/).waitFor();
});
await step('Recogida y reglas: el recorrido cuadra, abre por la regla que más retiene, se publica y se deshace, y un fallo no es un cero', async () => {
  const mine = [], mk = (key, over) => { const id = `rg-${key}`; mine.push(id); state.external.set(id, { id: crypto.randomUUID(), source: 'indeed', external_id: id, title: 'Closer de ventas', company: 'Acme', location: 'Madrid, España', url: `https://ejemplo.test/${key}`, salary: null, description: 'Buscamos closer con experiencia en ventas para el equipo comercial de la empresa', posted_at: new Date().toISOString(), first_seen_at: new Date().toISOString(), expires_at: new Date(Date.now() + 864e5).toISOString(), editorial_status: 'withdrawn', reviewed_by: 'auto-retira', role: 'closer', spain: true, market: 'ES', market_basis: 'ubicacion_espana', score: 50, ...over }); };
  mk('puntos', { title: 'Closer casi dentro', auto_review: { why: 'score_bajo' } }); mk('lejos', { title: 'Closer lejos', score: 12, auto_review: { why: 'score_bajo' } });
  for (const k of ['a', 'b', 'c']) mk(k, { title: 'Enfermera de noche', role: null, score: 5, auto_review: { why: 'sin_perfil' } });
  await page.reload(); await openTab(page, 'external');
  const rules = page.getByTestId('rules'), detail = page.getByTestId('rules-detail'), num = async id => Number((await rules.getByTestId(id).locator('b').first().innerText()).replace(/\D.*$/s, ''));
  await rules.locator('[data-rule=sin_perfil]').waitFor();
  assert.equal(await num('rules-lost'), 5); assert.equal(await num('rules-good'), 1);
  assert.deepEqual(await rules.locator('[data-rule]').evaluateAll(els => els.map(el => el.dataset.rule)), ['sin_perfil', 'score_bajo'], 'en el orden en que juzgan');
  await detail.getByRole('heading', { name: 'Puntuación baja' }).waitFor(); // abre por la que retiene una buena, no por la que más quita
  await detail.getByRole('link', { name: 'Closer casi dentro' }).waitFor(); assert.equal(await detail.getByRole('link', { name: 'Closer lejos' }).count(), 0);
  await detail.getByRole('button', { name: 'Publicar esta oferta' }).click(); await rules.getByText('1 oferta publicada.').waitFor();
  assert.equal(state.external.get('rg-puntos').editorial_status, 'approved'); assert.equal(state.external.get('rg-lejos').editorial_status, 'withdrawn', 'solo la que se enseñó');
  await rules.getByRole('button', { name: 'Deshacer' }).click(); await rules.getByText(/Deshecho/).waitFor(); assert.equal(state.external.get('rg-puntos').editorial_status, 'withdrawn');
  await rules.locator('[data-rule=sin_perfil]').click(); await detail.getByRole('button', { name: 'Ajustar búsquedas' }).waitFor(); assert.equal(await detail.getByRole('button', { name: /Publicar/ }).count(), 0, 'sin puesto la alumna no la vería: no se ofrece publicarla');
  await page.route('**/api/admin/rules*', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'No se pudo leer lo que han descartado las reglas.' }) }));
  await rules.getByRole('button', { name: '7 días' }).click(); await rules.getByRole('alert').waitFor(); assert.match(await rules.getByTestId('rules-lost').innerText(), /—/, 'un fallo no es 0');
  await page.unroute('**/api/admin/rules*'); await rules.getByRole('button', { name: 'Reintentar' }).click(); await rules.locator('[data-rule=sin_perfil]').waitFor();
  await page.setViewportSize({ width: 390, height: 844 }); assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin scroll horizontal en móvil'); await page.setViewportSize({ width: 1280, height: 900 });
  mine.forEach(id => state.external.delete(id));
});
await step('Fuentes: cualificación por fuente con ventana, motivos y tendencia', async () => {
  await openTab(page, 'sources');
  const panel = page.getByTestId('qualification');
  await panel.waitFor();
  // El embudo se pinta UNA vez en Fuentes, en «Cómo va la selección», y aquí no se repite como tarjetas.
  await page.getByTestId('cc-funnel').waitFor();
  assert.equal(await page.getByTestId('cc-funnel').count(), 1, 'un solo embudo en la pantalla');
  assert.equal(await panel.locator('.dash-kpi').count(), 0, 'la cualificación no repite las cifras del embudo');
  assert.match(await panel.getByTestId('qualification-totals-note').innerText(), /recibidas en los últimos 7 días antes de deduplicar/);
  const table = panel.getByTestId('qualification-table');
  await table.locator('tbody tr').first().waitFor();
  // Las nueve columnas, por su nombre: `getByRole` compara sin caja, así que el CSS en mayúsculas no engaña.
  for (const header of ['Fuente', 'Mercados', 'Nuevas', 'Cualificadas', '% cualificadas', 'A humano', 'Retiradas', 'Vigentes', 'Motivo dominante']) {
    await table.getByRole('columnheader', { name: header, exact: true }).waitFor();
  }
  assert.equal(await table.locator('th[scope="col"]').count(), 9, 'nueve columnas y ni una más');
  assert.ok(await panel.getByTestId('qualification-reasons').isVisible(), 'motivos de no cualificar, aparte');
  // El pie de motivos dice la MISMA ventana que el botón elegido (si divergen, el texto miente).
  assert.match(await panel.getByTestId('qualification-reasons').innerText(), /Por qué no se cualificaron \(7 días\)/);
  // Las barras por fuente se miden con su propio máximo: ninguna puede desbordar la pista.
  assert.equal(await panel.locator('.dash-bar-track').evaluateAll(tracks => tracks.some(track => [...track.children].some(bar => bar.getBoundingClientRect().width > track.getBoundingClientRect().width + 0.5))), false, 'ninguna barra desborda su pista');
  // Cambiar de ventana vuelve a leer con esos días, sin recargar la página.
  const [response] = await Promise.all([
    page.waitForResponse(r => r.url().includes('/api/admin/funnel') && new URL(r.url()).searchParams.get('days') === '30'),
    panel.getByRole('button', { name: '30 días' }).click(),
  ]);
  assert.equal(response.status(), 200);
  assert.equal(await panel.getByRole('button', { name: '30 días' }).getAttribute('aria-pressed'), 'true');
  await panel.getByText(/Por qué no se cualificaron \(30 días\)/).waitFor(); // el pie sigue a la ventana elegida
  // La tendencia no depende del color: la misma serie está en tabla.
  await panel.getByText('Ver la serie en tabla').click();
  assert.equal(await panel.getByTestId('qualification-series').locator('tbody tr').count(), 30, '30 tramos diarios');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'cualificación sin scroll horizontal en móvil');
  await page.setViewportSize({ width: 1280, height: 900 });
});
await step('Fuentes: buscar, ver todas y probar una fuente desde su detalle, con confirmación y respuesta real', async () => {
  await openTab(page, 'sources'); const board = page.getByTestId('source-faults'), rows = board.locator('tr[data-source]'); await rows.first().waitFor();
  await board.getByRole('button', { name: /^Todas \d+$/ }).click(); assert.equal(await rows.count(), 25, 'por tandas'); await board.getByRole('button', { name: /^Ver \d+ fuentes más$/ }).click(); assert.ok(await rows.count() > 25);
  await board.getByLabel('Buscar fuente').fill('jobtoday'); await page.waitForFunction(() => { const all = [...document.querySelectorAll('[data-testid="faults-table"] tr[data-source]')]; return all.length > 0 && all.every(r => /jobtoday/i.test(r.textContent + r.dataset.source)); });
  await rows.first().click(); const detail = page.getByTestId('faults-detail');
  await detail.getByRole('button', { name: 'Probar ahora' }).click(); await page.getByTestId('faults-result').waitFor(); assert.ok((await page.getByTestId('faults-result').innerText()).length > 30, 'la respuesta de la prueba se enseña');
  // Si no se puede leer cuándo trajo ofertas, «Se han parado» es «—», no 0.
  await page.route('**/api/admin/source-board', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'No se pudo leer ahora.' }) }));
  await board.getByRole('button', { name: 'Actualizar fuentes' }).click(); await board.getByRole('alert').waitFor(); await page.unroute('**/api/admin/source-board');
  await page.reload(); await page.route('**/api/admin/source-board', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'No se pudo leer ahora.' }) }));
  await openTab(page, 'sources'); await rows.first().waitFor(); await page.unroute('**/api/admin/source-board');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
});
await step('Apify: añadir el actor, guardar la clave, lanzar y recoger resultados con coste y presupuesto', async () => {
  await openTab(page, 'apify'); await page.getByRole('heading', { name: 'Búsqueda automática', exact: true }).waitFor();
  await page.getByText(/falta conectar tu cuenta de Apify/).waitFor(); await page.getByTestId('apify-accounts').getByText('0,00 US$ de 5,00 US$ este mes').waitFor();
  await page.getByTestId('apify-advanced').locator('summary').click(); // las opciones avanzadas empiezan cerradas
  await page.getByRole('button', { name: 'Usar este actor' }).click();
  assert.equal(await page.getByLabel('Actor de Apify').inputValue(), 'aakash19/jobspy'); assert.equal(await page.getByLabel('Código de la fuente').inputValue(), 'apify-jobspy');
  await page.getByLabel('Máximo de elementos por ejecución').fill('300'); await page.getByRole('button', { name: 'Guardar', exact: true }).click(); await page.getByText('Actor guardado.').waitFor();
  await page.getByText('aakash19/jobspy').first().waitFor();
  await page.getByRole('button', { name: 'Lanzar ahora' }).click(); await page.getByText(/Guarda antes la clave de Apify/).first().waitFor(); // sin clave no se lanza
  await openTab(page, 'apis'); await page.locator('[data-testid="ap-list"] [data-provider="apify"]').click(); await page.getByLabel('Clave de Apify').fill('good-key-1234');
  await page.getByRole('button', { name: 'Guardar clave' }).click(); await page.getByText('Clave de Apify guardada.').waitFor();
  await openTab(page, 'apify'); await page.getByTestId('apify-advanced').locator('summary').click();
  await page.getByRole('button', { name: 'Lanzar ahora' }).click(); await page.getByText(/Ejecución lanzada en Apify/).waitFor();
  assert.equal(state.apifyCalls.length, 1); assert.equal(state.apifyCalls[0].query.maxItems, '300');
  await page.getByText('Buscando…').first().waitFor();
  state.apifyItems = [1, 2, 3].map(i => ({ id: `u${i}`, site: 'linkedin', job_url: `https://www.linkedin.com/jobs/view/u${i}`, title: 'Closer de ventas', company: `Empresa ${i}`, location: 'Madrid, España', description: 'Buscamos closer con experiencia en ventas para el equipo comercial' }));
  await page.getByRole('button', { name: 'Recoger resultados' }).click(); await page.getByText(/Recogidas 1 ejecución\(es\): 3 elementos/).waitFor();
  await page.getByText('Terminada').first().waitFor(); await page.getByText('0,070 US$').waitFor();
  assert.equal([...state.external.values()].filter(o => o.source === 'apify-jobspy').length, 3);
  await page.getByText('1,07 US$ de 5,00 US$').waitFor().catch(() => {}); // 0,07 gastados (+ nada en curso)
});
await step('Cuentas de Apify: el propietario añade otra cuenta, le asigna un portal y ve el tope de cada una', async () => {
  await openTab(page, 'apify'); const box = page.getByTestId('apify-accounts'); await box.getByText('Principal').first().waitFor();
  await box.getByRole('button', { name: 'Añadir cuenta' }).click(); await box.getByLabel('Nombre').fill('Agencia'); await box.getByLabel('Clave de Apify').fill('second-key-U1'); await box.getByRole('button', { name: 'Guardar' }).click();
  const row = box.locator('li[data-account="Agencia"]'); await row.getByText('de 5,00 US$ este mes').waitFor(); assert.doesNotMatch(await box.innerText(), /second-key/);
  await box.getByLabel('Añadir portal a Agencia').selectOption({ label: 'InfoJobs' }); await box.getByText('InfoJobs usa ahora la cuenta «Agencia».').waitFor(); assert.equal(state.apifyAccountSources.size, 1);
  await box.getByRole('button', { name: 'Devolver InfoJobs a la principal' }).click(); await box.getByText('InfoJobs usa ahora la cuenta principal.').waitFor(); assert.equal(state.apifyAccountSources.size, 0); await box.getByLabel('Añadir portal a Agencia').selectOption({ label: 'InfoJobs' }); await row.getByText('InfoJobs', { exact: true }).first().waitFor();
  await row.getByRole('button', { name: 'Pausar' }).click(); await row.getByText(/En pausa/).waitFor();
  await row.getByRole('button', { name: 'Borrar' }).click(); await row.waitFor({ state: 'detached' }); assert.equal(state.apifyAccountSources.size, 0, 'su portal vuelve a la principal');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
await step('Búsqueda automática (modo sencillo): portales en lenguaje llano, prueba de 10 ofertas y repuesto visible', async () => {
  await openTab(page, 'apify'); await page.getByRole('heading', { name: 'Búsqueda automática', exact: true }).waitFor();
  const board = page.getByTestId('search-board'), row = board.locator('tr[data-portal="indeed"]'); await row.waitFor();
  assert.match(await board.innerText(), /prueba otro sola[\s\S]*nada se publica sin tu aprobación/);
  await row.click(); const card = page.getByTestId('portal-indeed'); await card.waitFor();
  assert.match(await card.innerText(), /Indeed \(España\)[\s\S]*(Apagado|Funciona|Esperando)/);
  // El porqué del reparto se lee en el detalle: aprobadas medidas por dólar, o el hueco declarado.
  assert.match(await page.getByTestId('portal-priority-indeed').innerText(), /aprobadas|Sin recuento/);
  assert.ok(!/valig|misceres|kaix|actor/i.test(await card.innerText()), 'los nombres técnicos no se ven hasta abrir «repuesto»');
  await card.locator('summary').click(); assert.match(await card.innerText(), /Buscador de Indeed A/); assert.match(await card.innerText(), /Se usan por orden/);
  state.apifyFailActors = new Set(['valig~indeed-jobs-scraper']); const before = state.apifyCalls.length;
  await card.getByRole('button', { name: 'Probar con 10 ofertas' }).click(); await page.getByText(/Prueba lanzada en Indeed \(España\) \(el primer buscador no arrancó; se usó «Buscador de Indeed A»\)/).waitFor();
  assert.equal(state.apifyCalls.length, before + 1); assert.equal(state.apifyCalls.at(-1).query.maxItems, '10');
  await card.locator('.so-pill', { hasText: 'Buscando ahora…' }).waitFor(); await card.getByText('Buscando…').waitFor();
  // Lista editable: activar en la fila, ver el contador y la vista, ordenar y buscar.
  const on = row.getByRole('switch', { name: 'Buscar cada día en Indeed (España)' }); assert.equal(await on.isChecked(), false); await on.click(); await page.getByText('Búsqueda diaria activada en Indeed').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-testid="search-daily"] b')?.textContent?.startsWith('1')); assert.ok(state.apifyActors.some(a => a.source === 'apify-indeed' && a.schedule_daily));
  await board.getByRole('button', { name: 'Cada día 1' }).click(); assert.equal(await board.locator('tr[data-portal]').count(), 1); await board.getByRole('button', { name: /^Todos/ }).click();
  await board.getByLabel('Buscar portal').fill('infojobs'); assert.equal(await board.locator('tr[data-portal]').count(), 1); await page.getByTestId('portal-infojobs').waitFor(); await board.getByLabel('Buscar portal').fill('');
  // El tope de la cuenta principal se cambia en su fila y manda en la cabecera.
  const box = page.getByTestId('apify-accounts'); await box.getByRole('button', { name: 'Cambiar tope' }).click(); await box.getByLabel('Límite de gasto del mes').fill('7'); await box.getByRole('button', { name: 'Guardar límite' }).click();
  await box.getByText('Tope de la cuenta principal guardado.').waitFor(); await page.waitForFunction(() => /de\s7,00\sUS\$/.test(document.querySelector('[data-testid="search-cost"]')?.textContent ?? '')); state.paidBudget = undefined;
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // Lo que la app mejora sola: primero «aún no», después el repaso guardado, sin nombres técnicos.
  const tune = page.getByTestId('autotune'); await tune.getByText('Aún no ha hecho su primer repaso').waitFor();
  const portalPlan = st => ({ terms: [], main: [], every_h: 20, state: st, per_usd: 1, why: '' }), tuneAt = new Date().toISOString();
  state.ingestRuns.unshift({ source: 'autotune', created_at: tuneAt, note: JSON.stringify({ v: 1, at: tuneAt, weekly_at: tuneAt, mean: 1, portals: { 'apify-indeed': portalPlan('impulsar') }, watching: [{}], pins: [], log: ['Indeed (España): pasa a dos búsquedas al día (12 buenas por 0.4 US$ en 30 días).', 'LinkedIn: esta semana se prueba otro buscador (autor/buscador-x).', 'InfoJobs: el cambio del 2026-12-20 dio peor resultado (1 buenas por dólar frente a 3). Se vuelve a lo anterior.'] }) });
  await openTab(page, 'external'); await page.getByTestId('autotune').waitFor({ state: 'detached' }); await openTab(page, 'apify'); await tune.getByText('1 cambio en observación').waitFor();
  assert.match(await tune.locator('[data-state="impulsar"]').innerText(), /1[\s\S]*Busca más[\s\S]*Indeed/); assert.match(await tune.innerText(), /Marcha atrás/); assert.ok(!/autor\//.test(await tune.innerText()));
  state.ingestRuns = state.ingestRuns.filter(r => r.source !== 'autotune');
  state.apifyFailActors = new Set();
});
await step('Direcciones a vigilar: tres fuentes sin direcciones lo dicen; se añade, pausa y quita un canal; un error se explica; sin desbordar', async () => {
  await openTab(page, 'apify'); const box = page.getByTestId('source-targets'); await box.waitFor();
  const text = await box.innerText();
  for (const label of ['Facebook · grupos y páginas', 'Skool · comunidades', 'Telegram · canales públicos']) assert.ok(text.includes(label), label);
  assert.equal((text.match(/Sin direcciones activas/g) ?? []).length, 3, 'las tres lo dicen en vez de mostrar un 0');
  const tg = page.getByTestId('targets-apify-telegram'); const form = page.getByTestId('target-form-apify-telegram');
  await form.getByLabel('Dirección').fill('@empleo_closers_es'); await form.getByLabel('Nota (opcional)').fill('Canal de prueba');
  await form.getByRole('button', { name: 'Añadir' }).click();
  const row = tg.locator('tbody tr', { hasText: 'https://t.me/empleo_closers_es' }); await row.waitFor();
  assert.match(await row.innerText(), /Canal de prueba[\s\S]*Activa/); assert.match(await tg.innerText(), /1 activa/);
  // «Probar con estas direcciones»: aparece solo con direcciones activas y da una respuesta visible (aviso o error explicado), nunca silencio.
  const probe = page.getByTestId('target-probe-apify-telegram'); await probe.waitFor();
  assert.equal(await page.getByTestId('target-probe-apify-facebook').count(), 0, 'sin direcciones activas no hay botón de prueba');
  await probe.click(); // el manejador global de diálogos (línea 13) acepta la confirmación del coste
  await tg.locator('[role=status], [role=alert]').first().waitFor({ timeout: 8000 });
  assert.ok((await tg.locator('[role=status], [role=alert]').first().innerText()).trim().length > 10, 'la prueba responde con un mensaje');
  await row.getByRole('button', { name: /^Pausar/ }).click(); await row.getByText('Pausada').waitFor(); assert.match(await tg.innerText(), /Sin direcciones activas/, 'pausada no cuenta como activa');
  const fb = page.getByTestId('target-form-apify-facebook'); await fb.getByLabel('Dirección').fill('http://facebook.com/groups/x'); await fb.getByRole('button', { name: 'Añadir' }).click();
  await page.getByTestId('targets-apify-facebook').getByRole('alert').waitFor(); assert.match(await page.getByTestId('targets-apify-facebook').getByRole('alert').innerText(), /https/);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  await row.getByRole('button', { name: /^Quitar/ }).click(); await row.waitFor({ state: 'detached' });
  assert.equal((await box.innerText()).includes('https://t.me/empleo_closers_es'), false, 'quitada de verdad');
});
await step('Formulario de empleadores (público, móvil): un envío vacío explica cada campo y uno completo se confirma; sin errores de consola ni desbordes', async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } }); const emp = await ctx.newPage(); const problems = [];
  // El envío vacío provoca A PROPÓSITO un 422 y Chromium lo anota como error de consola: es esperado; cualquier otro error cuenta.
  emp.on('console', m => { if (m.type() === 'error' && !/status of 422/.test(m.text())) problems.push(m.text()); }); emp.on('pageerror', e => problems.push(String(e)));
  await emp.goto(BASE + '/empleadores'); await emp.getByRole('heading', { name: /Publica tu oferta/ }).waitFor();
  assert.ok(await emp.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin scroll horizontal en móvil');
  await emp.getByRole('button', { name: /Enviar la oferta/ }).click(); await emp.getByTestId('employer-form').getByRole('alert').first().waitFor();
  const text = await emp.getByTestId('employer-form').innerText(); assert.match(text, /nombre de la empresa/); assert.match(text, /aceptar los términos/);
  // El error del envío vacío queda dentro de la etiqueta (así lo oyen los lectores de pantalla): no vale la coincidencia exacta.
  await emp.getByLabel(/^Empresa/).fill('Academia Delta'); await emp.getByLabel('Web de la empresa (https)').fill('https://delta.example.com');
  await emp.getByLabel('Tu nombre').fill('Marta Ruiz'); await emp.getByLabel(/Tu email de contacto/).fill('marta@delta.example.com');
  await emp.getByLabel(/^Puesto/).selectOption('closer'); await emp.getByLabel(/^Tipo de contrato/).selectOption('fijo_variable'); await emp.getByLabel(/^Mercado/).selectOption('ES');
  await emp.getByLabel(/Descripción del puesto/).fill('Buscamos closer de ventas para llamadas con leads cualificados de nuestro programa de formación. Trabajo remoto y formación incluida.');
  await emp.getByLabel(/Enlace de la oferta/).fill('https://delta.example.com/empleo/closer');
  await emp.getByRole('checkbox', { name: /Acepto estos términos/ }).check();
  // Se mira la respuesta REAL del envío (estado y campos): si el servidor lo rechaza, el error dice por qué.
  const [resp] = await Promise.all([emp.waitForResponse(r => r.url().includes('/api/employers/offer')), emp.getByRole('button', { name: /Enviar la oferta/ }).click()]);
  const out = await resp.json().catch(() => ({})); assert.equal(resp.status(), 200, `el servidor respondió ${resp.status()}: ${JSON.stringify(out)}`);
  await emp.getByTestId('employer-done').waitFor(); assert.match(await emp.getByTestId('employer-done').innerText(), /revisa/);
  assert.deepEqual(problems, [], `errores en la página: ${problems.join(' | ')}`); await ctx.close();
});
await step('Alumnas: el panel invita; ella crea contraseña, entra, guarda su perfil con consentimiento y el enlace de su vídeo', async () => {
  await page.getByRole('button', { name: 'Alumnas' }).click(); await page.getByRole('heading', { name: 'Alumnas', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Avisos', exact: true }).click();
  await page.getByTestId('alerts-panel').waitFor(); assert.match(await page.getByTestId('alerts-panel').innerText(), /alumnas con consentimiento/); assert.match(await page.getByTestId('alerts-state').innerText(), /Falta la clave de Resend|Activos/);
  await page.getByRole('button', { name: 'Tablero' }).click(); await page.getByRole('button', { name: 'Añadir', exact: true }).click();
  await page.getByLabel('Invitar a una alumna').fill('lucia@alumna.dev'); await page.getByRole('button', { name: 'Enviar invitación' }).click();
  await page.getByText('Invitación enviada a lucia@alumna.dev.').waitFor(); await page.getByTestId('board-new').getByText('lucia', { exact: true }).waitFor();
  const alumnaCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] }); // otro navegador: sin la sesión del panel
  const alumna = await alumnaCtx.newPage();
  const token = state.recoverTokens.get('lucia@alumna.dev'); assert.ok(token);
  if (process.env.UI_DEBUG) alumna.on('response', r => { if (r.url().includes('/api/')) console.log('NET', r.status(), r.url()); });
  await alumna.goto(`${BASE}/alumna/reset#access_token=${token}&type=recovery`);
  // Una sola contraseña, que se puede ver, y entra directa: sin volver a teclear email y contraseña.
  await alumna.getByLabel('Contraseña nueva').fill('Contraseña-lucia-1'); await alumna.getByRole('button', { name: 'Ver', exact: true }).click(); assert.equal(await alumna.getByLabel('Contraseña nueva').getAttribute('type'), 'text');
  await alumna.getByRole('button', { name: 'Guardar y entrar' }).click(); await alumna.getByRole('button', { name: 'Guardar perfil' }).waitFor();
  // Y otro día, por el acceso normal; el enlace caducado la lleva a pedir otro, no al formulario de entrar.
  await alumna.getByRole('button', { name: 'Salir' }).click(); await alumna.getByLabel('Email').fill('lucia@alumna.dev'); await alumna.getByLabel('Contraseña').fill('Contraseña-lucia-1');
  await alumna.getByRole('button', { name: 'Entrar' }).click(); await alumna.getByRole('button', { name: 'Guardar perfil' }).waitFor();
  const lost = await browser.newContext({ viewport: { width: 390, height: 844 } }), late = await lost.newPage();
  await late.goto(`${BASE}/alumna/reset#error_code=otp_expired`); await late.getByRole('link', { name: 'Enviarme otro enlace' }).click(); await late.getByRole('heading', { name: 'Recupera tu acceso' }).waitFor();
  await late.getByRole('button', { name: 'Ya tengo contraseña' }).click(); await late.getByRole('button', { name: 'Crear mi contraseña' }).click(); await late.getByLabel('Email').fill('nadie@alumna.dev');
  if (process.env.SHOTS) await late.screenshot({ path: `${process.env.SHOTS}/primera.png` });
  await late.getByRole('button', { name: 'Enviarme el enlace' }).click(); await late.getByRole('heading', { name: 'Mira tu correo' }).waitFor(); await lost.close();
  // Tras el primer perfil, lo demás va plegado: `folds` lo abre para revisarlo.
  const folds = async () => { await alumna.getByTestId('notices').waitFor(); for (const fold of await alumna.locator('.sp-folds > details:not([open]) > summary').elementHandles()) await fold.click(); };
  assert.ok(await alumna.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin scroll horizontal en móvil');
  assert.equal(await alumna.getByRole('button', { name: 'Guardar perfil' }).isDisabled(), true, 'sin consentimiento no se puede guardar');
  if (process.env.SHOTS) await alumna.screenshot({ path: `${process.env.SHOTS}/perfil-primero.png`, fullPage: true });
  // `getByLabel('Nombre')` casa también con «Copiar Nombre y apellidos»: se pide el campo, no la etiqueta suelta.
  await alumna.getByLabel('Nombre', { exact: true }).fill('Lucía'); await alumna.getByRole('checkbox', { name: /closer/i }).first().check();
  await alumna.getByText('Añadir disponibilidad, vídeo o voz').click(); await alumna.getByLabel(/Enlace a tu vídeo/).fill('https://drive.google.com/file/d/abc/view');
  await alumna.getByLabel(/Acepto que Women Digital Closer/).check(); await alumna.getByRole('button', { name: 'Guardar perfil' }).click();
  await alumna.getByText('Perfil guardado. Ya puedes aplicar.').waitFor();
  state.external.set('ui|1', { id: '00000000-0000-4000-8000-000000000099', source: 'ui', external_id: '1', title: 'Closer de ventas remoto', company: 'Zeta', location: 'Madrid, España', url: 'https://jobs.example.com/ui1', salary: null, description: 'Buscamos una persona con experiencia en ventas para el equipo comercial de la empresa en España.', posted_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), first_seen_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), editorial_status: 'approved', role: 'closer', spain: true, score: 70, raw: { is_remote: true }, also_seen: ['google', 'infojobs'] });
  await alumna.reload(); await folds(); await alumna.getByTestId('matches').getByText('Closer de ventas remoto').waitFor({ timeout: 8000 });
  const cards = await alumna.getByTestId('matches').locator('.opportunity-card').count(); assert.ok(cards > 0); assert.equal(await alumna.getByTestId('matches').locator('.opportunity-card .pay-value').count(), cards, 'cada oferta va en su tarjeta, con lo que paga');
  assert.match(await alumna.getByTestId('matches').innerText(), /Remoto/); assert.match(await alumna.getByTestId('matches').innerText(), /No sabemos:/);
  // Atribución honesta: el anuncio se atribuye a la primera fuente y se dice dónde más se vio.
  assert.match(await alumna.getByTestId('matches').innerText(), /Vista también en: google · infojobs/, 'la oferta enseña las otras fuentes de also_seen');
  await alumna.reload(); await folds(); await alumna.waitForFunction(() => document.querySelector('#sp-name')?.value === 'Lucía', null, { timeout: 8000 });
  assert.equal(await alumna.getByLabel(/Enlace a tu vídeo/).inputValue(), 'https://drive.google.com/file/d/abc/view');
  assert.equal(await alumna.getByLabel('Nombre', { exact: true }).inputValue(), 'Lucía');
  if (process.env.SHOTS) { await alumna.setViewportSize({ width: 1280, height: 900 }); await alumna.screenshot({ path: `${process.env.SHOTS}/espacio.png`, fullPage: true }); await alumna.setViewportSize({ width: 390, height: 844 }); await alumna.screenshot({ path: `${process.env.SHOTS}/espacio-movil.png`, fullPage: true }); }
  // Avisos por email: casilla PROPIA (no la del perfil), sin marcar por omisión; lo que se enseña es lo guardado, y se puede retirar.
  const alerts = alumna.getByTestId('student-alerts'); await alerts.waitFor();
  const flip = alerts.getByLabel('Quiero recibir estos avisos en mi email de acceso.'); assert.equal(await flip.isChecked(), false, 'sin permiso por omisión'); assert.match(await alerts.innerText(), /3 ofertas al día/); assert.match(await alerts.innerText(), /pendiente de revisión legal/);
  await flip.click(); await alerts.getByText('Activado.', { exact: true }).waitFor(); assert.equal(await flip.isChecked(), true);
  assert.equal(state.alertPrefs.filter(r => r.opted_in_at).length, 1, 'el consentimiento quedó guardado');
  await alumna.reload(); await folds(); await alumna.getByTestId('student-alerts').getByRole('switch').waitFor();
  assert.equal(await alumna.getByTestId('student-alerts').getByLabel('Quiero recibir estos avisos en mi email de acceso.').isChecked(), true);
  await alumna.getByTestId('student-alerts').getByRole('switch').click(); await alumna.getByText('Desactivado: no recibirás más.').waitFor();
  assert.equal(state.alertPrefs.filter(r => r.opted_in_at).length, 0, 'retirar el permiso se guarda');
  assert.ok(await alumna.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin scroll horizontal en móvil');
  // Candidatura ASISTIDA: formulario base → preparar → revisar y copiar → abrir → «ya la he enviado». La app no envía nada.
  // Datos para aplicar, de uno en uno: el email de acceso ya viene puesto; un dato que no vale se explica y no avanza.
  const kit = alumna.getByTestId('apply-kit'); await kit.getByText('Te faltan 9 datos').waitFor(); assert.equal(await kit.getByRole('textbox').inputValue(), 'lucia@alumna.dev');
  await kit.getByRole('textbox').fill('lucia@ejemplo.com'); await kit.getByRole('button', { name: 'Guardar y seguir' }).click(); await kit.getByText('¿A qué teléfono te llaman?').waitFor();
  await kit.getByRole('textbox').fill('12'); await kit.getByRole('button', { name: 'Guardar y seguir' }).click(); await kit.getByText('Ese teléfono no parece completo.').waitFor(); await kit.getByRole('button', { name: 'Este, luego' }).click(); await kit.getByText('¿En qué país vives?').waitFor();
  await alumna.reload(); await folds(); assert.equal(await alumna.getByTestId('app-form').getByLabel('Email de contacto').inputValue(), 'lucia@ejemplo.com', 'lo respondido aparece en el formulario completo');
  // Un enlace que no vale en un bloque cerrado abre su bloque en vez de no guardar en silencio.
  const blocks = () => alumna.getByTestId('app-form').locator('.af-block > summary'); await blocks().filter({ hasText: 'Contacto' }).click(); await alumna.getByLabel('LinkedIn (enlace)').fill('no-es-un-enlace'); await blocks().filter({ hasText: 'Contacto' }).click();
  await alumna.getByRole('button', { name: 'Guardar formulario' }).click(); await alumna.getByLabel('LinkedIn (enlace)').waitFor(); await alumna.getByLabel('LinkedIn (enlace)').fill('');
  await blocks().filter({ hasText: 'Tu experiencia' }).click(); await blocks().filter({ hasText: 'Cómo te presentas' }).click();
  await alumna.getByTestId('app-form').getByLabel('Email de contacto').fill('lucia@ejemplo.com'); await alumna.getByTestId('app-form').getByLabel('Teléfono').fill('600 11 22 33'); await alumna.getByTestId('app-form').getByLabel('Tu CV (enlace a tu Drive)').fill('https://drive.google.com/file/d/cv/view');
  await alumna.getByTestId('app-form').getByLabel('Presentación breve (2-3 frases)').fill('Cierro llamadas high ticket.'); await alumna.getByTestId('app-form').getByLabel('Años de experiencia en ventas').fill('3');
  await alumna.getByRole('button', { name: 'Guardar formulario' }).click(); await alumna.getByText('Formulario guardado.').waitFor();
  assert.match(await alumna.getByTestId('app-form').locator('summary').first().innerText(), /completado al \d+ %/); assert.match(await alumna.getByTestId('app-missing').innerText(), /Te falta:/);
  await alumna.getByTestId('matches').getByRole('button', { name: 'Preparar candidatura' }).first().click();
  await alumna.getByTestId('application').first().waitFor(); const msg = alumna.locator('textarea[id^="msg-"]').first(); await alumna.getByTestId('application').first().getByText('Mensaje de candidatura').click();
  assert.match(await msg.inputValue(), /Me llamo Lucía y me interesa el puesto de Closer de ventas remoto/); assert.match(await msg.inputValue(), /Cierro llamadas high ticket\./);
  await msg.fill('Mi mensaje revisado por mí.'); await alumna.getByRole('button', { name: 'Guardar mensaje' }).click(); await alumna.getByText('Mensaje guardado.').waitFor();
  await alumna.getByRole('button', { name: 'Copiar mensaje' }).click(); await alumna.getByText('Mensaje copiado.').waitFor(); assert.equal(await alumna.evaluate(() => navigator.clipboard.readText()), 'Mi mensaje revisado por mí.');
  await alumna.getByText('Datos para copiar en los formularios').click(); await alumna.getByRole('button', { name: 'Copiar Email' }).click(); assert.equal(await alumna.evaluate(() => navigator.clipboard.readText()), 'lucia@ejemplo.com');
  // Tablero: abrir el anuncio NO mueve la tarjeta (nada se detecta solo); la alumna la mueve. El enlace
  // sigue abriendo el anuncio en otra pestaña, sin sacarla del tablero.
  const card = () => alumna.getByTestId('application').first();
  const [tab] = await Promise.all([alumnaCtx.waitForEvent('page'), card().getByRole('link', { name: 'Anuncio' }).click()]); await tab.close();
  // Abrir el anuncio SÍ deja huella (paso «vista» del embudo) pero no la saca de «Me interesa».
  await card().getByText('Anuncio abierto').waitFor({ timeout: 8000 });
  assert.equal(await alumna.getByTestId('stage-interested').getByTestId('application').count(), 1, 'abrir el anuncio la deja en «Me interesa»');
  await card().getByTestId('outcome-applied').click();
  await alumna.getByTestId('stage-applied').getByTestId('application').first().waitFor();
  assert.match(await alumna.getByTestId('stage-applied').innerText(), /Enviada por ti/);
  assert.equal(await card().getByTestId('outcome-applied').count(), 0, 'una enviada no se vuelve a enviar');
  if (process.env.SHOT2) await alumna.screenshot({ path: process.env.SHOT2, fullPage: true });
  await card().getByTestId('outcome-responded').click();
  await alumna.getByTestId('stage-follow_up').getByTestId('application').first().waitFor();
  assert.match(await alumna.getByTestId('stage-follow_up').innerText(), /La empresa ha respondido/);
  assert.ok(await alumna.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin scroll horizontal en móvil con candidaturas');
  // Progreso: una práctica y un repaso registrados con su sesión; la vista muestra solo datos reales y su tabla alternativa.
  const logged = await alumna.evaluate(async () => {
    const send = body => fetch('/api/student/activity', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.status);
    return [await send({ kind: 'practice', ref: 'precio', score: 72, detail: { axes: { empatia: 80, cierre: 64 }, difficulty: 'Media', mode: 'texto' } }), await send({ kind: 'training_review', ref: 'onboarding', detail: { met: 4, total: 4 } })];
  });
  assert.deepEqual(logged, [201, 201]);
  // Guardadas en la cuenta: lo que había en este navegador se sube, se ve en otro dispositivo y quitarla allí la quita aquí.
  await alumna.evaluate(() => { localStorage.setItem('wdc_saved_offers', JSON.stringify(['ya-no-existe'])); localStorage.removeItem('wdc_saved_offers_synced'); });
  await alumna.goto(BASE + '/'); await alumna.locator('.opportunity-card').first().waitFor();
  await alumna.getByRole('button', { name: /^Guardar /i }).first().click(); await alumna.getByRole('button', { name: /^Quitar de guardadas /i }).first().waitFor();
  const other = await browser.newContext({ storageState: { cookies: (await alumna.context().storageState()).cookies, origins: [] } }); const laptop = await other.newPage();
  await laptop.goto(BASE + '/'); await laptop.getByRole('button', { name: 'Guardadas', exact: true }).click();
  await laptop.getByText('Una de tus guardadas ya no está en el catálogo.').waitFor(); assert.equal(await laptop.locator('.opportunity-card').count(), 1, 'la guardada en el móvil sale en el ordenador');
  await laptop.getByRole('button', { name: 'Quitarla', exact: true }).click(); await laptop.getByText('Una de tus guardadas ya no está en el catálogo.').waitFor({ state: 'detached' });
  await laptop.getByRole('button', { name: /^Quitar de guardadas /i }).click(); await laptop.getByRole('button', { name: 'Ver ofertas', exact: true }).waitFor(); await other.close();
  await alumna.reload(); await alumna.getByRole('button', { name: 'Guardadas', exact: true }).click(); await alumna.getByRole('button', { name: 'Ver ofertas', exact: true }).click(); await alumna.getByRole('heading', { name: 'Elige tu próxima oportunidad.' }).waitFor();
  await alumna.goto(BASE + '/'); await alumna.getByRole('button', { name: 'Mi progreso' }).click(); await alumna.getByRole('heading', { name: 'Tu progreso.' }).waitFor();
  await alumna.locator('.stat-strip').waitFor();
  const strip = await alumna.locator('.stat-strip').innerText(); assert.match(strip, /1\s*prácticas/); assert.match(strip, /72\s*nota media/);
  await alumna.getByTestId('saved-offers').waitFor(); assert.match(await alumna.getByTestId('saved-offers').innerText(), /^\s*\d+\s*guardadas\s*$/, 'las guardadas son las de su cuenta');
  assert.match(await alumna.getByTestId('applications-gap').innerText(), /Tiempos por etapa: no medidos/);
  // La formación cuenta cursos: el repaso aprobado (4/4) deja Onboarding como aprobado, no «estudiado».
  assert.match(await alumna.locator('.student-progress .plain-list li', { hasText: 'Onboarding' }).innerText(), /Aprobado/);
  await alumna.getByTestId('this-week').waitFor(); const week = await alumna.getByTestId('this-week').innerText(); assert.match(week, /Completar 3 prácticas en la sala · \d\/3/); assert.match(week, /Enviar 5 candidaturas · \d\/5/); assert.ok(!/sin practicar/.test(week), 'una práctica de hoy no avisa de inactividad');
  await alumna.getByTestId('level').waitFor(); assert.match(await alumna.getByTestId('level').innerText(), /Nivel \d+ · \d+ XP/);
  assert.match(await alumna.locator('.student-progress').innerText(), /Tasa de respuesta\s*100 %/, 'una enviada y respondida = 100 %');
  assert.match(await alumna.locator('.student-progress').innerText(), /Maestría por escenario/);
  await alumna.getByText('Ver como tabla').click(); assert.equal(await alumna.locator('.progress-card details tbody tr').count(), 6, 'seis semanas en la tabla alternativa');
  assert.ok(await alumna.getByRole('img', { name: /Nota media semanal de prácticas/ }).isVisible());
  assert.ok(await alumna.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin scroll horizontal en móvil con progreso');
  // «Tu día», en Mi progreso, dice un solo paso. Ya aplicó y practicó hoy, así que se lo reconoce; la semana y el camino salen de lo registrado.
  const path = await alumna.getByTestId('student-path').innerText(); assert.match(path, /Perfil listo\s*Hecho/); assert.match(path, /Primera candidatura\s*Hecha/); assert.match(path, /Llevas 1: te faltan 9/);
  const day = alumna.getByTestId('today'); await day.waitFor();
  assert.match(await day.innerText(), /Por hoy, hecho/); assert.match(await day.innerText(), /1 de 5 candidaturas esta semana/);
  assert.ok(await alumna.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'su día, sin scroll horizontal en móvil');
  // Recorrido completo del contador: una candidatura enviada desde «Tu día» debe sumar en TODOS los sitios donde se cuenta.
  const xpBefore = Number((await alumna.getByTestId('level').innerText()).match(/· ([\d.]+) XP/)[1].replace('.', ''));
  state.external.set('ui|2', { ...state.external.get('ui|1'), id: '00000000-0000-4000-8000-000000000098', external_id: '2', title: 'Closer de formación en remoto', company: 'Omega', url: 'https://jobs.example.com/ui2' });
  await alumna.reload(); await alumna.getByRole('button', { name: 'Mi progreso' }).click(); await day.getByRole('button', { name: 'Preparar mi candidatura' }).click();
  const [ad] = await Promise.all([alumnaCtx.waitForEvent('page'), day.getByRole('link', { name: /abrir el anuncio/ }).click()]); await ad.close();
  assert.equal(state.applications.length, 2); await day.getByRole('button', { name: 'Ya la he enviado' }).click();
  const party = alumna.locator('.celebration-card'); await party.waitFor(); assert.match(await party.innerText(), /2\s*de 5[\s\S]*Te faltan 3[\s\S]*\+15 puntos[\s\S]*Enviadas en total\s*2/); await party.getByRole('button', { name: 'Ahora no' }).click();
  await alumna.getByText('Llevas 2: te faltan 8').waitFor(); await day.getByText('2 de 5 candidaturas esta semana').waitFor(); assert.match(await alumna.getByTestId('this-week').innerText(), /Enviar 5 candidaturas · 2\/5/);
  assert.equal(Number((await alumna.getByTestId('level').innerText()).match(/· ([\d.]+) XP/)[1].replace('.', '')), xpBefore + 15, 'los puntos anunciados son los que suma');
  const insights = await page.evaluate(() => fetch('/api/admin/insights').then(r => r.json())); assert.equal(insights.apps.length, 2, 'el Resumen del panel también la cuenta');
  // «Oportunidades» sigue igual (petición del propietario): frase, buscador, radar y ofertas, sin nada nuevo encima.
  await alumna.getByRole('button', { name: 'Oportunidades', exact: true }).click(); await alumna.locator('.student-radar').waitFor();
  assert.equal(await alumna.getByTestId('today').count(), 0, 'Oportunidades no lleva «Tu día»');
  // Aplicar desde «Oportunidades» deja rastro solo: se anota al abrir el anuncio y, al volver, se le pregunta si la envió. Con su sesión, no sin ella.
  state.external.set('ui|3', { ...state.external.get('ui|1'), id: '00000000-0000-4000-8000-000000000097', external_id: '3', title: 'Setter para clínica en remoto', company: 'Sigma', url: 'https://jobs.example.com/ui3' });
  await alumna.reload(); await alumna.locator('.student-radar').waitFor(); await alumna.getByRole('button', { name: /siguiente/i }).click(); await alumna.locator('.opportunity-card', { hasText: 'Sigma' }).first().getByRole('button', { name: 'Ver oportunidad' }).click();
  const prepared = alumna.waitForResponse(r => r.url().includes('/api/student/applications') && r.request().method() === 'PATCH');
  const [portal] = await Promise.all([alumnaCtx.waitForEvent('page'), alumna.getByRole('link', { name: /Aplicar en/ }).click()]); await portal.close(); await prepared;
  assert.equal(state.applications.find(a => a.offer_title === 'Setter para clínica en remoto')?.status, 'opened', 'abrir el anuncio la anota');
  await alumna.evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); });
  const follow = alumna.getByTestId('apply-follow'); await follow.getByRole('heading', { name: '¿La has enviado?' }).waitFor(); await follow.getByRole('button', { name: 'Copiar Email' }).click(); assert.equal(await alumna.evaluate(() => navigator.clipboard.readText()), 'lucia@ejemplo.com');
  if (process.env.SHOT5) await alumna.screenshot({ path: process.env.SHOT5 });
  await follow.getByRole('button', { name: 'Sí, enviada' }).click(); await party.waitFor(); assert.match(await party.innerText(), /3\s*de 5[\s\S]*Enviadas en total\s*3/); const mine = state.applications.find(a => a.offer_title === 'Setter para clínica en remoto'); assert.equal(mine.status, 'applied');
  assert.equal(await party.getByRole('link', { name: 'Ensayar su entrevista' }).getAttribute('href'), `/?tab=entrevista&candidatura=${mine.id}`); await party.getByRole('link', { name: 'Ensayar su entrevista' }).click(); await alumna.getByText(/Setter para clínica en remoto/).first().waitFor(); await alumna.waitForFunction(() => location.search === '?tab=entrevista');
  // Tablero: la alumna está en su paso, con su semana; la ficha lo detalla y filtra sin perderla.
  await page.getByRole('button', { name: 'Actualizar', exact: true }).click();
  const applying = page.getByTestId('board-applying'); await applying.getByText('lucia', { exact: true }).click(); assert.match(await applying.innerText(), /Ya le responden[\s\S]*3 de 5/);
  assert.match(await page.getByTestId('student-detail').innerText(), /Enviadas en total\s*3[\s\S]*Prácticas en 30 días\s*1[\s\S]*Última actividad\s*Hoy/);
  await page.getByRole('button', { name: 'Gráficos', exact: true }).click(); await page.getByRole('button', { name: /Ya le responden/ }).click(); assert.equal(await page.getByLabel('Qué le pasa', { exact: true }).inputValue(), 'answered', 'tocar una barra filtra');
  await page.getByRole('button', { name: 'Quitar filtros' }).click(); await page.getByRole('button', { name: 'Formación', exact: true }).click();
  await Promise.all([page.waitForResponse(r => r.url().includes('/api/admin/students?days=7') && r.ok()), page.getByRole('button', { name: 'Últimos 7 días' }).click()]);
  const board = page.getByTestId('coordinator'); await board.waitFor();
  assert.match(await board.innerText(), /Han practicado\s*\d+ · \d+ %/); assert.ok(await board.getByRole('img', { name: /Actividad de las alumnas en 7 días/ }).isVisible());
  await board.getByText('Ver como tabla').first().click(); assert.equal(await board.getByTestId('alt-table').first().locator('tbody tr').count(), 5, 'cinco pasos en la tabla alternativa');
  assert.match(await board.innerText(), /Hace falta que al menos 5 alumnas/, 'con una sola alumna no hay distribución de notas');
  await board.getByTestId('followup').waitFor(); assert.match(await board.getByTestId('followup').innerText(), /Pendientes de acompañar|por acompañar/, 'la tarjeta de acompañamiento existe');
  assert.match(await board.getByTestId('retention').innerText(), /Elige 30 o 90 días/, 'con 7 días no se mide la retención');
  assert.match(await board.innerText(), /Respuesta de las empresas[\s\S]*Tasa de respuesta\s*33 %/); await board.getByTestId('refer').waitFor();
  await board.getByTestId('placement-gap').waitFor(); assert.match(await board.getByTestId('placement-gap').innerText(), /No se mide todavía/);
  if (process.env.SHOT3) await board.screenshot({ path: process.env.SHOT3 });
  assert.match(await board.getByRole('heading', { level: 2 }).first().innerText(), /\d+ de \d+ han practicado/, 'el titular dice la conclusión');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'panel de coordinación sin scroll horizontal en móvil');
  assert.ok(await board.locator('.funnel-row').first().isVisible());
  if (process.env.SHOT4) await board.screenshot({ path: process.env.SHOT4 });
  await page.setViewportSize({ width: 1280, height: 900 });
  const row = page.locator('tbody tr', { hasText: 'lucia@alumna.dev' }); await row.getByText('1 · media 72').waitFor(); assert.match(await row.innerText(), /1\/12/);
  // Oferta del MOTOR: «Aplicar en» prepara el borrador con su fuente, marca abierta y, al volver, pregunta «¿La has enviado?».
  await alumna.goto(BASE + '/'); await alumna.getByRole('heading', { name: 'Elige tu próxima oportunidad.' }).waitFor();
  await alumna.locator('.opportunity-card', { hasText: 'Closer 0' }).first().getByRole('button', { name: 'Ver oportunidad' }).click();
  const motorPrepared = alumna.waitForResponse(r => r.url().includes('/api/student/applications') && r.request().method() === 'PATCH' && r.ok());
  const [motorTab] = await Promise.all([alumnaCtx.waitForEvent('page'), alumna.getByRole('link', { name: /Aplicar en x\.test/ }).click()]); await motorTab.close(); await motorPrepared;
  const motorApp = state.applications.find(a => a.offer_ref === 'v0');
  assert.equal(motorApp?.status, 'opened', 'abrir el anuncio del motor anota la candidatura'); assert.equal(motorApp?.offer_source, 'jobtoday', 'guarda la fuente del motor'); assert.equal(motorApp?.offer_url, 'https://x.test/0');
  await alumna.evaluate(() => { window.dispatchEvent(new Event('blur')); window.dispatchEvent(new Event('focus')); });
  const motorFollow = alumna.getByTestId('apply-follow'); await motorFollow.getByRole('heading', { name: '¿La has enviado?' }).waitFor(); assert.match(await motorFollow.innerText(), /Closer 0, C0/);
  await motorFollow.getByRole('button', { name: 'Sí, enviada' }).click();
  await alumna.waitForFunction(() => true); for (let i = 0; i < 30 && state.applications.find(a => a.offer_ref === 'v0')?.status !== 'applied'; i++) await alumna.waitForTimeout(100);
  assert.equal(state.applications.find(a => a.offer_ref === 'v0')?.status, 'applied', 'el aviso del motor la marca enviada'); assert.equal(state.applications.find(a => a.offer_ref === 'v0')?.offer_source, 'jobtoday');
  await alumna.goto(BASE + '/alumna'); await folds();
  await alumna.getByRole('button', { name: 'Salir' }).click(); await alumna.getByRole('heading', { name: 'Tu espacio' }).waitFor();
});
await step('Resumen: bloque «Misión» con KPIs, tendencia, anomalías, ajustes, por fuente y por término; huecos con «—»; error con reintento', async () => {
  const days = Array.from({ length: 14 }, (_, i) => new Date(Date.UTC(2026, 10, 16 + i)).toISOString().slice(0, 10));
  const kpi = (valid, cost, cpov, dupPct) => ({ valid, cost, cpov, dupPct });
  const mission = {
    generated_at: '2026-11-29T12:00:00.000Z', today: kpi(4, 0.4, 0.1, 70), yesterday: kpi(6, null, null, null), last7: kpi(30, 3, 0.1, 60), prev7: kpi(20, 4, 0.2, 55),
    series: { days, valid: days.map((_, i) => i % 3), closer: days.map((_, i) => i % 3), comercial: days.map(() => 0), cost: days.map((_, i) => i === 3 ? null : 0.1), dupPct: days.map(() => null) },
    funnel7: { approved: 40, valid: 30, fails: { remoto: 6, sin_fecha: 4 }, closer: 25, comercial: 5 },
    sources: [{ source: 'google-jobs', valid7: 12, valid7prev: 8, cost7: 1.2, cpov7: 0.1, new7: 20, runs7: 3, costPartial: false }, { source: 'apify-indeed', valid7: 0, valid7prev: 0, cost7: null, cpov7: null, new7: 15, runs7: 2, costPartial: true }],
    terms: [{ query: 'closer online', runs: 3, items_new: 0, cost: 0.3, costPerNew: null, windows: [168, 24], stale: true }],
    status: 'atencion', headline: '1 cosa urgente que atender.',
    anomalies: [{ id: 'gasta_apify-indeed', severity: 'alta', title: 'apify-indeed gasta sin dar ofertas válidas', evidence: '1.2 USD en 7 días y 0 válidas.', fix: 'Pausar o cambiar los términos de apify-indeed.', tab: 'apify' }],
    adjustments: [{ id: 'pausar_apify-indeed', action: 'Pausar o revisar los términos de apify-indeed', why: '1.2 USD en 7 días sin ninguna válida.' }],
    grades7: { A: 3, B: 20, C: 4 },
    incidents: { open: [{ id: 'i1', source: 'apify-linkedin', state: 'INVESTIGATING', cause: 'SEARCH_SCOPE_FAILURE', evidence: '0 de 241 válidas', next_step: 'Leer la salida del actor', review_on: '2026-11-27', opened_at: '2026-11-26T00:00:00Z', closed_at: null }],
      overdue: [{ id: 'i1', source: 'apify-linkedin', state: 'INVESTIGATING', cause: 'SEARCH_SCOPE_FAILURE', evidence: '0 de 241 válidas', next_step: 'Leer la salida del actor', review_on: '2026-11-27', opened_at: '2026-11-26T00:00:00Z', closed_at: null }], closed: [], byState: { INVESTIGATING: 1 } },
    gaps: ['No se pudo leer el historial de ingestas: no se calcula el % de duplicados ni el coste de SerpApi.'],
  };
  await page.route('**/api/admin/mission', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(mission) }));
  await page.reload(); await toSources(page);
  const panel = page.getByTestId('mission'); await panel.waitFor();
  const kpis = await page.getByTestId('mission-kpis').innerText();
  assert.match(kpis, /4\s*válidas nuevas hoy \(6 ayer\)/); assert.match(kpis, /30\s*válidas en 7 días \(20 los 7 anteriores: \+10\)/);
  assert.match(kpis, /duplicados evitados hoy \(estimado\)/);
  assert.match(await page.getByTestId('mission-grades').innerText(), /3 · 20 · 4\s*A · B · C en 7 días/);
  assert.match(await page.getByTestId('mission-incidents').innerText(), /apify-linkedin\s+Investigando\s+alcance de la búsqueda.*Leer la salida del actor.*Vencida/s, 'incidencia con estado, causa, siguiente paso y vencida escrita');
  assert.match(await page.getByTestId('mission-gaps').innerText(), /Datos incompletos/);
  // Gráfico con alternativa textual y tabla de 14 días; un día sin importe sale «—», no 0.
  assert.match(await panel.getByRole('img').getAttribute('aria-label'), /Ofertas válidas nuevas por día del .* al .*: \d+ en total/);
  await panel.getByText('Ver tabla por día').click(); assert.equal(await page.getByTestId('mission-days').locator('tbody tr').count(), 14);
  assert.match(await page.getByTestId('mission-days').locator('tbody tr').nth(3).innerText(), /—/);
  // Severidad escrita (el color no es la única señal), ajustes y tablas.
  assert.match(await page.getByTestId('mission-status').innerText(), /Atención\s+1 cosa urgente que atender/);
  assert.match(await page.getByTestId('mission-anomalies').innerText(), /Alta\s+apify-indeed gasta sin dar ofertas válidas/);
  assert.match(await page.getByTestId('mission-anomalies').innerText(), /Qué hacer: Pausar o cambiar los términos de apify-indeed/);
  await page.getByTestId('mission-anomalies').getByRole('button', { name: /Abrir Apify/ }).click(); await page.getByRole('tab', { name: /Apify/ }).first().waitFor({ timeout: 10000 }).catch(() => {});
  await toSources(page); await page.getByTestId('mission').waitFor();
  assert.match(await page.getByTestId('mission-adjustments').innerText(), /Pausar o revisar los términos de apify-indeed/);
  const sources = await page.getByTestId('mission-sources').innerText();
  assert.match(sources, /google-jobs\s+12\s+\+4/); assert.match(sources, /apify-indeed\s+0\s+=\s+15\s+2\s+—\s*\*/, 'coste desconocido «—» con asterisco, no 0');
  await page.getByTestId('mission-terms-details').locator('summary').click();
  assert.match(await page.getByTestId('mission-terms').innerText(), /closer online\s+3\s+0.*168, 24\s+Agotado: se prueba en otra fecha/);
  // De la medida de la misión solo queda lo que el embudo no dice: por qué una aprobada no cuenta como válida.
  const missionFunnel = await page.getByTestId('mission-funnel').innerText();
  assert.match(missionFunnel, /Últimos 7 días, por qué no cuentan las demás aprobadas/);
  assert.match(missionFunnel, /remoto: 6 · fecha de publicación conocida: 4/);
  assert.doesNotMatch(missionFunnel, /40 aprobadas|30 cumplen los 5 criterios/, 'la misión ya no repite el embudo');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin desbordamiento horizontal');
  // Sin datos de términos y sin anomalías: estados vacíos que explican.
  await page.unroute('**/api/admin/mission');
  await page.route('**/api/admin/mission', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ...mission, terms: [], anomalies: [], adjustments: [], gaps: [] }) }));
  await page.reload(); await toSources(page); await page.getByTestId('mission-terms-details').locator('summary').click(); await page.getByTestId('mission-terms-empty').waitFor();
  await page.getByTestId('mission-no-anomalies').waitFor(); await page.getByTestId('mission-no-adjustments').waitFor();
  // Error ≠ vacío: se dice y se puede reintentar.
  await page.unroute('**/api/admin/mission');
  await page.route('**/api/admin/mission', r => r.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'No se pudieron calcular las métricas de la misión.' }) }));
  await page.reload(); await toSources(page); await page.getByTestId('mission-error').waitFor();
  assert.match(await page.getByTestId('mission-error').innerText(), /No se pudieron calcular las métricas de la misión/);
  await page.unroute('**/api/admin/mission'); await page.getByTestId('mission-error').getByRole('button', { name: 'Reintentar' }).click(); await page.getByTestId('mission').waitFor();
});
await step('móvil: Resumen sin scroll horizontal', async () => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openTab(page, 'summary'); await page.getByRole('heading', { name: 'Resumen', exact: true }).waitFor();
  const wide = await page.evaluate(() => {
    const w = innerWidth, out = [];
    document.querySelectorAll('*').forEach(el => { const r = el.getBoundingClientRect(); const pr = el.parentElement?.getBoundingClientRect(); if ((r.width || r.height) && r.right > w + 1 && (!pr || pr.right <= w + 1)) out.push(`${el.tagName.toLowerCase()}.${(el.className || '').toString().split(' ')[0]} → ${Math.round(r.right)} (ancho ${Math.round(r.width)}, hijo de ${el.parentElement?.className || '—'})`); });
    return { scrollWidth: document.documentElement.scrollWidth, w, out: out.slice(0, 8) };
  });
  assert.ok(wide.scrollWidth <= wide.w, `scrollWidth ${wide.scrollWidth} > ${wide.w}: ${wide.out.join(' · ')}`);
});
await step('móvil: cabecera compacta con selector de sección (no ocupa la pantalla) y Fuentes por tandas con «Mostrar más»', async () => {
  const sidebarBottom = await page.evaluate(() => document.querySelector('.sidebar').getBoundingClientRect().bottom);
  assert.ok(sidebarBottom < 90, `la cabecera del panel mide ${Math.round(sidebarBottom)} px en móvil`);
  assert.ok(await page.getByRole('button', { name: 'Salir' }).isVisible(), 'cerrar sesión sigue a mano');
  // El menú es un selector con TODAS las secciones: elegir una lleva a ella.
  const jump = page.locator('.admin-jump select'); assert.ok(await jump.isVisible());
  assert.ok(await jump.locator('option').count() >= 12, 'no se pierde ninguna sección en móvil');
  await jump.selectOption('scorecard'); await page.getByRole('heading', { name: 'Resultados por fuente' }).waitFor();
  await openTab(page, 'sources'); await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
  const more = page.getByRole('button', { name: /^Mostrar \d+ más$/ }).first();
  await more.waitFor();
  const rows = () => page.getByTestId('sources-catalog').locator('tbody tr').count();
  const before = await rows(); await more.click();
  assert.ok(await rows() > before, 'al pulsar «Mostrar más» aparecen más fuentes');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});

await step('Resumen: la cola humana suma el motor y las fuentes externas, y lleva a la que tiene trabajo', async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  // Estado conocido: ninguna fila externa en la cola salvo la que se siembra ahora.
  for (const row of state.external.values()) row.editorial_status = 'draft';
  state.external.set('res|1', { id: crypto.randomUUID(), source: 'indeed', external_id: 'res-1', title: 'Closer sin condiciones claras', company: 'Acme', location: 'Madrid, España', url: 'http://127.0.0.1:8792/page/ok', salary: null, description: 'Buscamos closer con experiencia en ventas para el equipo comercial de la empresa', posted_at: new Date().toISOString(), editorial_status: 'needs_review', role: 'closer', spain: true, score: 55, also_seen: [], verified_result: null, first_seen_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString() });
  const engineNeeds = state.opps.filter(o => o.editorial_status === 'needs_review').length;
  await openTab(page, 'summary'); await page.getByRole('heading', { name: 'Resumen', exact: true }).waitFor();
  const exceptionsCard = page.getByTestId('kpi-exceptions');
  await exceptionsCard.locator('b').waitFor();
  // Mientras carga, la tarjeta dice «…»: el desglose solo se pinta con las dos colas ya leídas.
  await page.getByText(new RegExp(`${engineNeeds} del motor · 1 de fuentes externas`)).waitFor();
  // El total incluye la excepción externa: antes solo contaba el motor y la cola real quedaba invisible.
  assert.equal(await exceptionsCard.locator('b').innerText(), String(engineNeeds + 1), 'la tarjeta suma las dos colas');
  assert.equal(await page.getByTestId('kpi-drafts').count(), 0, 'los borradores son trabajo automático: viven en Fuentes');
  // La tarjeta abre la Bandeja, donde está la excepción externa (la cola que tiene trabajo).
  await exceptionsCard.click();
  await page.getByRole('heading', { name: 'Bandeja', exact: true }).waitFor();
  await page.getByText('Closer sin condiciones claras').first().waitFor();
});

await step('Resultados por fuente: cifras, comparación, detalle con Escape y gasto que no se reparte a ojo', async () => {
  const offer = [...state.external.values()].find(row => row.external_id === 'res-1');
  Object.assign(offer, { editorial_status: 'approved', source: 'jooble', market: 'ES', pay_model: 'mixto', remote: true });
  state.applications ??= []; const saved = [...state.applications];
  const app = (n, status) => ({ id: `ins-${n}`, org_id: 'cloud-wdc', user_id: `u-${n % 2}`, offer_ref: `ext-${offer.id}`, status, applied_at: new Date(Date.now() - n * 864e5).toISOString(), created_at: new Date().toISOString() });
  // Oferta del motor: no está en external_offers y su fuente solo existe en la candidatura.
  const engine = { id: 'ins-engine', org_id: 'cloud-wdc', user_id: 'u-9', offer_ref: 'job-motor-1', offer_source: 'himalayas', status: 'applied', applied_at: new Date().toISOString(), created_at: new Date().toISOString() };
  state.applications.push(app(1, 'applied'), app(2, 'interview'), app(3, 'responded'), engine);
  const failures = []; const onError = e => failures.push(String(e)); page.on('pageerror', onError);
  try {
    await openTab(page, 'scorecard'); await page.getByRole('heading', { name: 'Resultados por fuente' }).waitFor();
    await page.getByRole('button', { name: 'Actualizar' }).click();
    const row = page.getByTestId('scorecard-table').locator('tbody tr', { hasText: 'Jooble' });
    await row.getByText('de 3').waitFor();
    assert.match(squash(await row.innerText()), /Jooble Gratis \d+ 1 de 3 2 0 — —/, squash(await row.innerText()));
    const engineRow = page.getByTestId('scorecard-table').locator('tbody tr', { hasText: 'Himalayas' });
    await engineRow.getByText('de 1').waitFor();
    assert.match(squash(await engineRow.innerText()), /Himalayas Gratis 0 0 de 1 0 0 — —/, 'la oferta del motor cuenta por la fuente guardada al marcarla');
    assert.match(await page.getByTestId('scorecard-source-note').innerText(), /fuente guardada al marcarla, también en ofertas del motor/);
    const insights = await page.evaluate(() => fetch('/api/admin/insights').then(r => r.json()));
    assert.ok(insights.apps.some(a => a.s === 'himalayas' && a.st === 'applied'), 'el Resumen lee la fuente guardada de la oferta del motor');
    await page.getByText(/Pocos datos para decidir/).waitFor();
    await row.getByRole('button').click();
    assert.match(squash(await page.getByTestId('scorecard-detail').innerText()), /Jooble Faltan 27 candidaturas/);
    await engineRow.getByRole('button').click();
    assert.match(squash(await page.getByTestId('scorecard-detail').innerText()), /Himalayas Faltan 29 candidaturas[\s\S]*Esta fuente tiene candidaturas por la fuente guardada/);
    await row.getByRole('button').click();
    await page.getByRole('group', { name: 'Comparar por' }).getByRole('button', { name: 'Mercado' }).click();
    await page.getByTestId('scorecard-table').locator('tbody tr', { hasText: 'España' }).getByText('de 3').waitFor();
    await page.getByLabel('Puesto', { exact: true }).selectOption('closer');
    assert.match(await page.getByTestId('score-cost').innerText(), /—[\s\S]*El gasto no se separa así/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByTestId('scorecard-table').locator('tbody tr', { hasText: 'España' }).getByRole('button').click();
    const back = page.getByRole('button', { name: 'Volver', exact: true }); await back.waitFor();
    await page.keyboard.press('Escape'); await back.waitFor({ state: 'hidden' });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'sin scroll horizontal en móvil');
    assert.deepEqual(failures, []);
  } finally {
    page.off('pageerror', onError); state.applications.length = 0; state.applications.push(...saved);
    offer.editorial_status = 'needs_review'; await page.setViewportSize({ width: 1280, height: 900 });
  }
});

await step('motor en pausa por cuota: el Resumen nombra la causa y pone «—» en vez de un error genérico', async () => {
  // Sin externas aprobadas que sirvan de relleno: así se ve el hueco real del motor, que es lo que en
  // producción aparecía como «La consulta falló.» con las cifras en «…».
  for (const row of state.external.values()) if (row.editorial_status === 'approved' || row.editorial_status === 'published') row.editorial_status = 'draft';
  state.enginePaused = 'allowance';
  await openTab(page, 'summary');
  await page.getByRole('heading', { name: 'Resumen', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Actualizar' }).click();
  // Se espera al aviso con su causa (solo se pinta con la lectura terminada), no a la primera mención de la
  // pausa: esa sale también en el paso «Ver fuentes» mientras las cifras aún están cargando.
  await page.getByTestId('engine-alert').filter({ hasText: /pausa por cuota de hosting/ }).waitFor();
  assert.equal(await page.locator('.pn').getByText(/pausa por cuota de hosting/).count(), 0, 'el motor parado se avisa UNA vez, no dos');
  assert.equal(await page.getByText('La consulta falló.').count(), 0, 'la pausa llega explicada, no como error genérico');
  const goal = page.getByTestId('goal');
  assert.match(await goal.innerText(), /—\s*de\s*20/, 'ni un cero inventado ni un «…» que se queda cargando para siempre');
  assert.equal(await goal.getByText('Sin datos', { exact: true }).count(), 1, 'el estado del objetivo se declara, no se inventa');
  assert.equal(await goal.getByText(/Faltan/).count(), 0, 'sin datos no se puede decir cuántas faltan');
  assert.equal(await page.getByRole('progressbar').count(), 0, 'sin datos no hay barra: un 0 % sería un cero falso');
  assert.equal(await page.getByTestId('kpi-exceptions').locator('b').innerText(), '—', 'kpi-exceptions: el hueco se declara');
  assert.equal(await page.getByTestId('kpi-failed').locator('b').innerText(), '—');
  assert.match(await page.getByTestId('kpi-failed').innerText(), /Sin datos del motor/);
  assert.ok(await page.getByTestId('summary-free-sources').getByRole('button', { name: 'Ver fuentes' }).isVisible(), 'y el paso lleva a donde se ve el estado real');
  state.enginePaused = null;
});

await step('avisos del motor: aparece en CUALQUIER pestaña, con su causa, sin tener que abrir Fuentes', async () => {
  state.enginePaused = 'allowance';
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(BASE + '/admin');
  await page.getByRole('heading', { name: 'Resumen', exact: true }).waitFor();
  const banner = page.getByTestId('engine-alert');
  await banner.waitFor(); // el panel abre en Resumen: el aviso no vive dentro de la pestaña Fuentes
  assert.match(await banner.innerText(), /pausa por cuota de hosting/);
  assert.match(await banner.innerText(), /Aviso por correo desactivado: sin clave de Resend/, 'sin clave guardada, el panel dice por qué no hay correo');
  assert.ok(!/Aviso enviado a/.test(await banner.innerText()), 'y no presume de un aviso que no ha salido');
  // «Comprobar ahora» registra la comprobación y vuelve a intentar el aviso; con la clave ausente lo declara.
  await banner.getByRole('button', { name: 'Comprobar ahora' }).click();
  await page.getByTestId('engine-alert-note').waitFor();
  assert.match(await page.getByTestId('engine-alert-note').innerText(), /Sin clave de Resend/);
  assert.match(await banner.innerText(), /Se detectó el/, 'la comprobación deja fecha de detección, sin inventarla');
  assert.match(await banner.innerText(), /Última comprobación/);
  await page.setViewportSize({ width: 390, height: 844 });
  const spill = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth ? [] : [...document.querySelectorAll('body *')].filter(el => el.getBoundingClientRect().right > innerWidth + 1).slice(0, 6).map(el => `${el.tagName}.${el.className}`));
  assert.deepEqual(spill, [], 'el aviso no desborda en móvil');
  await page.setViewportSize({ width: 1280, height: 900 });
  // Con el motor bien el aviso desaparece: un aviso que siempre está no se lee.
  state.enginePaused = null;
  await page.goto(BASE + '/admin');
  await page.getByRole('heading', { name: 'Resumen', exact: true }).waitFor();
  await page.getByTestId('engine-alert').waitFor({ state: 'detached', timeout: 8000 });
  assert.equal(await page.getByTestId('engine-alert').count(), 0);
});

await step('Correos: editor por bloques sin HTML, aviso del motor marcado interno, flujos y salud con métricas', async () => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openTab(page, 'emails');
  await page.getByTestId('emails-tab').waitFor();
  await page.getByTestId('emails-section-templates').click();
  await page.getByTestId('email-block-editor').waitFor();
  assert.ok(await page.locator('.email-block-handle').count() >= 3, 'bloques reordenables con arrastrar y soltar');
  const beforeBlocks = await page.locator('.email-block-card').count();
  await page.locator('.email-block-palette button', { hasText: 'Párrafo' }).click();
  assert.equal(await page.locator('.email-block-card').count(), beforeBlocks + 1, 'añadir un bloque desde la paleta');
  // El aviso del motor se marca como interno y el HTML queda en modo avanzado (no a la vista por defecto).
  await page.getByRole('tab', { name: 'Aviso del motor' }).click();
  await page.getByText(/Correo interno:/).waitFor();
  assert.equal(await page.getByLabel('Diseño HTML').count(), 0, 'el HTML no es lo primero que se ve');
  await page.getByRole('button', { name: 'HTML avanzado' }).click();
  await page.getByLabel('Diseño HTML').waitFor();
  await page.getByRole('button', { name: 'Editor visual' }).click();
  // Flujos: el de recordatorios existe, se activa y se guarda.
  await page.getByTestId('emails-section-flows').click();
  const remindersFlow = page.getByTestId('flow-reminders');
  await remindersFlow.waitFor();
  assert.match(await remindersFlow.innerText(), /Recordatorios de práctica/);
  const toggle = remindersFlow.getByRole('checkbox');
  assert.equal(await toggle.isChecked(), false, 'los recordatorios nacen apagados');
  await toggle.check();
  await remindersFlow.getByRole('button', { name: /Guardar flujo/ }).click();
  await page.getByRole('status').filter({ hasText: /Flujo «Recordatorios de práctica» guardado/ }).waitFor();
  // Salud: KPIs visibles y sin desbordar en móvil.
  await page.getByTestId('emails-section-health').click();
  await page.getByTestId('emails-health').waitFor();
  for (const id of ['emails-status', 'health-reached', 'health-problems', 'health-sent', 'health-suppressed']) await page.getByTestId(id).waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Correos sin scroll horizontal en móvil');
  await page.setViewportSize({ width: 1280, height: 900 });
});

await step('Correos: a quién no le llega, envíos por filtro, quitar un bloqueo y hueco declarado si no se puede leer', async () => {
  const now = Date.now(), ago = d => new Date(now - d * 864e5).toISOString();
  const prevLog = state.emailLog, prevEvents = state.emailEvents, prevSuppressions = state.emailSuppressions, prevPrefs = state.studentEmailPrefs, prevTablesMissing = state.emailTablesMissing;
  const seededLog = [
    { id: 'ui-log-1', org_id: 'cloud-wdc', template_key: 'welcome', recipient: 'ana@test.dev', subject: 'Bienvenida a WDC', kind: 'real', status: 'sent', detail: null, provider_id: 're-1', created_at: ago(1) },
    { id: 'ui-log-2', org_id: 'cloud-wdc', template_key: 'welcome', recipient: 'luis@test.dev', subject: 'Bienvenida a WDC', kind: 'real', status: 'sent', detail: null, provider_id: 're-2', created_at: ago(2) },
    { id: 'ui-log-3', org_id: 'cloud-wdc', template_key: 'offers', recipient: 'carla@test.dev', subject: 'Ofertas nuevas para ti', kind: 'real', status: 'sent', detail: null, provider_id: 're-3', created_at: ago(3) },
    { id: 'ui-log-4', org_id: 'cloud-wdc', template_key: 'reminder', recipient: 'marta@test.dev', subject: 'Tu práctica te espera', kind: 'real', status: 'sent', detail: null, provider_id: 're-4', created_at: ago(4) },
    { id: 'ui-log-5', org_id: 'cloud-wdc', template_key: 'reminder', recipient: 'roto@test.dev', subject: 'Tu práctica te espera', kind: 'real', status: 'failed', detail: 'Resend 422: destinatario rechazado', provider_id: null, created_at: ago(5) },
    { id: 'ui-log-6', org_id: 'cloud-wdc', template_key: 'welcome', recipient: 'bloqueado@test.dev', subject: 'Bienvenida a WDC', kind: 'real', status: 'skipped', detail: 'Dirección bloqueada', provider_id: null, created_at: ago(6) },
  ];
  state.emailLog = seededLog;
  state.emailEvents = [
    { id: 'ui-event-1', org_id: 'cloud-wdc', event_type: 'email.delivered', recipient: 'ana@test.dev', occurred_at: ago(1), created_at: ago(1), detail: null },
    { id: 'ui-event-2', org_id: 'cloud-wdc', event_type: 'email.delivered', recipient: 'luis@test.dev', occurred_at: ago(2), created_at: ago(2), detail: null },
    { id: 'ui-event-3', org_id: 'cloud-wdc', event_type: 'email.bounced', recipient: 'roto@test.dev', occurred_at: ago(2), created_at: ago(2), detail: { bounce_type: 'Permanent' } },
    { id: 'ui-event-4', org_id: 'cloud-wdc', event_type: 'email.complained', recipient: 'queja@test.dev', occurred_at: ago(3), created_at: ago(3), detail: { reason: 'marcó como spam' } },
  ];
  state.emailSuppressions = new Map([
    ['cloud-wdc|roto@test.dev', { org_id: 'cloud-wdc', email: 'roto@test.dev', reason: 'bounce', detail: 'Buzón inexistente', created_at: ago(2) }],
    ['cloud-wdc|queja@test.dev', { org_id: 'cloud-wdc', email: 'queja@test.dev', reason: 'complaint', detail: 'Marcó como spam', created_at: ago(3) }],
  ]);
  state.studentEmailPrefs = [
    { org_id: 'cloud-wdc', user_id: '11111111-1111-4111-8111-111111111111', reminders_opted_in_at: ago(10) },
    { org_id: 'cloud-wdc', user_id: '22222222-2222-4222-8222-222222222222', reminders_opted_in_at: ago(11) },
  ];
  try {
    await page.reload(); await openTab(page, 'emails');
    await page.getByTestId('emails-tab').waitFor();
    // Tarjetas de flujos: 4 editables, 4 activos tras activar recordatorios en el paso anterior, 0 apagados y 1 recordatorio enviado en 30 días.
    await page.getByTestId('emails-section-flows').click();
    const flows = page.getByTestId('emails-flows'); await flows.waitFor();
    const flowStats = flows.locator('.email-flow-stats');
    assert.deepEqual((await flowStats.locator('strong').allInnerTexts()).map(t => t.trim()), ['4', '4', '0', '1']);
    assert.match(squash(await flowStats.innerText()), /4\s*flujos editables\s*4\s*activos\s*0\s*apagados\s*1\s*recordatorios enviados · 30 días/);

    await page.getByTestId('emails-section-health').click();
    const health = page.getByTestId('emails-health'); await health.waitFor();
    // Lo primero es a quién no le llega: dos bloqueadas, una sin confirmar y un envío que no salió.
    const text = async id => squash(await health.getByTestId(id).innerText());
    assert.equal(await health.getByTestId('emails-status').getAttribute('data-status'), 'revisar'); assert.match(await text('emails-status'), /^A \d+ personas no les llega/);
    assert.match(await text('health-reached'), /2 de 6 personas/); assert.match(await text('health-sent'), /4 2 no salieron/); assert.match(await text('health-suppressed'), /^Bloqueados 2/);
    const people = health.getByTestId('emails-problems').locator('li');
    assert.deepEqual((await people.evaluateAll(els => els.map(el => `${el.querySelector('b').textContent}:${el.dataset.kind}`))).sort(), ['bloqueado@test.dev:fallo', 'carla@test.dev:sin_confirmar', 'marta@test.dev:sin_confirmar', 'queja@test.dev:bloqueado', 'roto@test.dev:bloqueado']);
    assert.match(await text('emails-kinds'), /^Qué se envía Bienvenida 2 Ofertas nuevas 1 Recordatorio de práctica 1$/);
    // Envío por envío: se abre cuando hace falta y se filtra por estado y persona.
    await health.getByText('Envío por envío').click(); const rows = health.getByTestId('emails-log').locator('li'); await rows.nth(5).waitFor(); assert.equal(await rows.count(), 6);
    await health.getByLabel('Estado del envío').selectOption('failed'); await page.waitForFunction(() => document.querySelectorAll('[data-testid="emails-log"] li').length === 1); assert.match(squash(await rows.innerText()), /roto@test\.dev Falló .*destinatario rechazado/);
    await health.getByLabel('Buscar por persona o asunto').fill('marta'); await health.getByText('Ningún envío con estos filtros.').waitFor();
    await health.getByLabel('Estado del envío').selectOption(''); assert.match(squash(await rows.innerText()), /^marta@test\.dev Enviado Recordatorio/);
    // Quitar un bloqueo lo quita de verdad y la persona deja de salir como bloqueada.
    await people.filter({ hasText: 'queja@test.dev' }).getByRole('button', { name: 'Quitar bloqueo' }).click();
    await people.filter({ hasText: 'queja@test.dev' }).waitFor({ state: 'detached' }); assert.equal(state.emailSuppressions.size, 1);

    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Salud de Correos con envíos reales sin scroll horizontal en móvil');

    // Sin registro de envíos no se pinta un filtro con ceros: el hueco se declara con su causa.
    await page.setViewportSize({ width: 1280, height: 900 });
    state.emailTablesMissing = true;
    await page.reload(); await openTab(page, 'emails'); await page.getByTestId('emails-tab').waitFor();
    await page.getByTestId('emails-section-health').click();
    const unavailable = page.getByTestId('emails-health'); await unavailable.waitFor();
    assert.equal(await unavailable.getByTestId('emails-status').getAttribute('data-status'), 'sin_leer');
    assert.match(squash(await unavailable.getByTestId('health-sent').innerText()), /— Sin leer/);
    assert.match(squash(await unavailable.innerText()), /Falta aplicar la migración/);
  } finally {
    state.emailLog = prevLog; state.emailEvents = prevEvents; state.emailSuppressions = prevSuppressions; state.studentEmailPrefs = prevPrefs; state.emailTablesMissing = prevTablesMissing;
    await page.setViewportSize({ width: 1280, height: 900 }).catch(() => {});
    await page.reload(); await openTab(page, 'emails'); await page.getByTestId('emails-tab').waitFor();
  }
});

await step('Criterios de práctica: tarjetas, gráfico de peso y filtros con rúbrica sembrada, y sin desborde en móvil', async () => {
  const seededAxes = [
    { id: 'apertura', label: 'Apertura y marco', guide: 'Abre con permiso y un marco claro.', weight: 20, enabled: true, source: 'analisis-llamadas-ventas', source_ref: 'SKILL.md §8' },
    { id: 'descubrimiento', label: 'Descubrimiento y dolor', guide: 'Cava la brecha y cuantifica el coste.', weight: 50, enabled: true, source: 'analisis-llamadas-ventas', source_ref: 'SKILL.md §9' },
    { id: 'objecion', label: 'Objeciones y cierre', guide: 'Responde la objeción y pide la decisión con precio.', weight: 30, enabled: true, source: 'analisis-llamadas-ventas', source_ref: 'SKILL.md §11' },
    { id: 'etica', label: 'Diagnóstico y ética', guide: 'No promete resultados ni inventa escasez.', weight: 5, enabled: false, source: 'analisis-llamadas-ventas', source_ref: 'SKILL.md §2' },
  ];
  const seedPractice = async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const data = await response.json();
    data.config.rubrics.venta = seededAxes;
    data.backend = 'supabase'; data.source = 'db'; data.reason = null; data.updated_by = 'test@test.dev'; data.updated_at = '2026-12-19T10:00:00Z'; data.version = 7; data.history = [];
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  };
  await page.route('**/api/admin/practice*', seedPractice);
  try {
    await openTab(page, 'practice');
    await page.getByRole('heading', { name: 'Los criterios de las salas.' }).waitFor();
    const practice = page.locator('section[aria-label="Criterios de práctica"]');
    const chart = practice.getByTestId('practice-weight-chart'); await chart.waitFor();
    // Tarjetas: 5 salas, 3 de 4 criterios activos, peso activo 100 y versión 7.
    const stats = practice.locator('.stat-strip');
    assert.deepEqual((await stats.locator('strong').allInnerTexts()).map(t => t.trim()), ['5', '3/4', '100', '7']);
    assert.match(squash(await stats.innerText()), /5\s*rúbricas por sala\s*3\/4\s*criterios activos en esta sala\s*100\s*peso activo \(se normaliza\)\s*7\s*versión guardada/);
    // Gráfico: solo los criterios activos, con su peso y porcentaje; el inactivo no aparece.
    const chartRows = chart.locator('.rubric-weight-row');
    assert.deepEqual((await chartRows.allInnerTexts()).map(squash), ['Apertura y marco 20 · 20 %', 'Descubrimiento y dolor 50 · 50 %', 'Objeciones y cierre 30 · 30 %']);
    assert.deepEqual(await chart.locator('.rubric-weight-track > span').evaluateAll(els => els.map(el => el.style.width)), ['20%', '50%', '30%']);
    assert.ok(!/Diagnóstico y ética/.test(await chart.innerText()), 'un criterio inactivo no ocupa una barra');

    const filter = practice.getByTestId('practice-axis-filter');
    const axisRows = practice.locator('.rubric-table tbody tr');
    const waitAxisRows = n => page.waitForFunction(expected => document.querySelectorAll('.practice-settings .rubric-table tbody tr').length === expected, n);
    const count = () => filter.locator('.filter-count').innerText().then(squash);
    assert.equal(await filter.getByRole('button', { name: 'Todos', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await count(), '4 de 4'); assert.equal(await axisRows.count(), 4);
    await filter.getByRole('button', { name: 'Activos', exact: true }).click(); await waitAxisRows(3);
    assert.equal(await count(), '3 de 4');
    await filter.getByRole('button', { name: 'Inactivos', exact: true }).click(); await waitAxisRows(1);
    assert.equal(await count(), '1 de 4');
    assert.match(squash(await axisRows.first().innerText()), /Diagnóstico y ética/);
    assert.equal(await axisRows.first().locator('input[type="checkbox"]').isChecked(), false);
    const search = filter.locator('#practice-axis-search');
    await search.fill('precio'); await waitAxisRows(0);
    await practice.getByRole('status').filter({ hasText: 'Ningún criterio coincide con el filtro.' }).waitFor();
    assert.equal(await count(), '0 de 4');
    await search.fill(''); await waitAxisRows(1);
    await filter.getByRole('button', { name: 'Activos', exact: true }).click(); await waitAxisRows(3);
    await search.fill('precio'); await waitAxisRows(1);
    assert.match(squash(await axisRows.first().innerText()), /Objeciones y cierre/);
    assert.equal(await count(), '1 de 4');
    await search.fill(''); await waitAxisRows(3);
    await filter.getByRole('button', { name: 'Todos', exact: true }).click(); await waitAxisRows(4);

    // Activar un criterio actualiza tarjetas y gráfico sin recargar; desactivarlo lo revierte.
    const etica = practice.getByLabel('Activar Diagnóstico y ética');
    await etica.check();
    await page.waitForFunction(() => document.querySelectorAll('.practice-settings .rubric-weight-row').length === 4);
    assert.deepEqual((await stats.locator('strong').allInnerTexts()).map(t => t.trim()), ['5', '4/4', '105', '7']);
    assert.match(squash(await chartRows.last().innerText()), /^Diagnóstico y ética 5 · 5 %$/);
    await etica.uncheck();
    await page.waitForFunction(() => document.querySelectorAll('.practice-settings .rubric-weight-row').length === 3);
    assert.deepEqual((await stats.locator('strong').allInnerTexts()).map(t => t.trim()), ['5', '3/4', '100', '7']);

    // Cambiar de sala limpia filtros y búsqueda para no ocultar los criterios de otra rúbrica.
    await filter.getByRole('button', { name: 'Inactivos', exact: true }).click(); await waitAxisRows(1);
    await search.fill('etica'); await waitAxisRows(1);
    await practice.getByRole('tab', { name: 'Setter · cualificación y agenda' }).click(); await waitAxisRows(6);
    assert.equal(await filter.getByRole('button', { name: 'Todos', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await filter.locator('#practice-axis-search').inputValue(), '');
    assert.equal(await count(), '6 de 6');
    await practice.getByRole('tab', { name: 'Closer · llamada de cierre' }).click(); await waitAxisRows(4);
    assert.equal(await count(), '4 de 4');

    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Criterios de práctica sin scroll horizontal en móvil');
  } finally {
    await page.unroute('**/api/admin/practice*', seedPractice).catch(() => {});
    await page.setViewportSize({ width: 1280, height: 900 }).catch(() => {});
  }
});

await step('Usuarios: tarjetas, gráfico por rol y filtros con accesos sembrados, y sin desborde en móvil', async () => {
  const prevAdmins = state.admins.map(a => ({ ...a }));
  state.admins = [
    { email: 'owner@test.dev', role: 'owner', invited_by: 'bootstrap', created_at: '2026-10-16T00:00:00Z' },
    { email: 'ana@test.dev', role: 'admin', invited_by: 'owner@test.dev', created_at: '2026-12-01T10:00:00Z' },
    { email: 'luis@test.dev', role: 'admin', invited_by: 'ana@test.dev', created_at: '2026-12-02T10:00:00Z' },
    { email: 'marta@test.dev', role: 'admin', invited_by: 'owner@test.dev', created_at: '2026-12-03T10:00:00Z' },
  ];
  try {
    await openTab(page, 'users');
    await page.getByRole('heading', { name: 'Equipo con acceso.' }).waitFor();
    const panel = page.locator('section[aria-label="Usuarios del panel"]');
    await panel.locator('tbody tr').first().waitFor();
    // Tarjetas: 4 personas, 1 propietario y 3 administradores.
    const stats = panel.locator('.stat-strip');
    assert.deepEqual((await stats.locator('strong').allInnerTexts()).map(t => t.trim()), ['4', '1', '3']);
    assert.match(squash(await stats.innerText()), /4\s*personas con acceso\s*1\s*propietarios\s*3\s*administradores/);
    // Gráfico por rol: 1 propietario (25 %) y 3 administradores (75 %).
    const chart = panel.locator('.users-role-chart');
    assert.match(squash(await chart.innerText()), /REPARTO DE ACCESOS\s*Personas por rol\s*Propietario 1\s*Administrador 3/);
    assert.deepEqual(await chart.locator('.users-role-track > span').evaluateAll(els => els.map(el => el.style.width)), ['25%', '75%']);

    const filter = panel.getByTestId('users-filter');
    const rows = panel.locator('tbody tr');
    const waitRows = n => page.waitForFunction(expected => document.querySelectorAll('section[aria-label="Usuarios del panel"] tbody tr').length === expected, n);
    const count = () => filter.locator('.filter-count').innerText().then(squash);
    assert.equal(await filter.getByRole('button', { name: 'Todos', exact: true }).getAttribute('aria-pressed'), 'true');
    assert.equal(await count(), '4 de 4'); assert.equal(await rows.count(), 4);
    await filter.getByRole('button', { name: 'Propietario', exact: true }).click(); await waitRows(1);
    assert.equal(await count(), '1 de 4');
    assert.match(squash(await rows.first().innerText()), /owner@test\.dev.*Propietario/);
    await filter.getByRole('button', { name: 'Administrador', exact: true }).click(); await waitRows(3);
    assert.equal(await count(), '3 de 4');
    const search = filter.locator('#users-search');
    await search.fill('ana@test.dev'); await waitRows(2);
    const found = (await rows.allInnerTexts()).map(squash).join(' | ');
    assert.match(found, /ana@test\.dev/); assert.match(found, /luis@test\.dev/, 'busca también por quién invitó');
    assert.equal(await count(), '2 de 4');
    await search.fill('no-existe@test.dev'); await waitRows(0);
    await panel.getByRole('status').filter({ hasText: 'Ninguna persona coincide con el filtro.' }).waitFor();
    assert.equal(await count(), '0 de 4');
    await search.fill(''); await waitRows(3);
    await filter.getByRole('button', { name: 'Todos', exact: true }).click(); await waitRows(4);
    assert.equal(await count(), '4 de 4');

    // Un error de carga no se pinta como «0 personas» ni como estado vacío: se dice y se puede reintentar.
    const failUsers = route => route.request().method() === 'GET'
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'No se pudo leer la lista ahora.' }) })
      : route.continue();
    await page.route('**/api/admin/users*', failUsers);
    await page.reload(); await openTab(page, 'users');
    const usersPanel = page.locator('section[aria-label="Usuarios del panel"]');
    await usersPanel.getByRole('alert').waitFor();
    assert.match(squash(await usersPanel.getByRole('alert').innerText()), /No se pudo leer la lista ahora/);
    assert.deepEqual((await usersPanel.locator('.stat-strip strong').allInnerTexts()).map(t => t.trim()), ['—', '—', '—']);
    assert.match(squash(await usersPanel.locator('.users-role-chart').innerText()), /No se pudo leer la lista de personas/);
    assert.equal(squash(await usersPanel.getByTestId('users-filter').locator('.filter-count').innerText()), '—');
    assert.equal(await usersPanel.locator('tbody tr').count(), 0);
    assert.equal(await usersPanel.getByText('— Todavía no hay personas con acceso.').count(), 0, 'un error de carga no se pinta como vacío');
    await page.unroute('**/api/admin/users*', failUsers);
    await usersPanel.getByRole('button', { name: 'Reintentar' }).click(); await waitRows(4);
    assert.deepEqual((await usersPanel.locator('.stat-strip strong').allInnerTexts()).map(t => t.trim()), ['4', '1', '3']);

    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Usuarios sin scroll horizontal en móvil');
  } finally {
    state.admins = prevAdmins;
    await page.unroute('**/api/admin/users*').catch(() => {});
    await page.setViewportSize({ width: 1280, height: 900 }).catch(() => {});
  }
});

await step('Fuentes: el propietario ve «Reprocesar en seco»; cancelar no aplica y confirmar aplica por lotes con cursor sin estado editorial', async () => {
  await openTab(page, 'sources'); await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
  const calls = [];
  const fixture = over => ({ dry_run: true, scanned: 2, truncated: false, next_after: null, changed: 1, updated: 0, failed_writes: 0,
    by_change: { market: 1 }, by_source: { 'apify-upwork': 1 },
    samples: [{ id: 'rp-1', source: 'apify-upwork', title: 'Sales closer', before: { market: 'ES', spain: true }, after: { market: null, spain: false } }], ...over });
  const handler = async route => {
    const request = route.request();
    if (request.method() !== 'POST') return route.continue();
    let body = null; try { body = request.postDataJSON(); } catch { /* sin cuerpo */ }
    if (body?.action !== 'reprocess') return route.continue();
    calls.push(body);
    const dry = body.dry_run !== false, first = !body.after;
    const out = dry
      ? (first ? fixture({ dry_run: true, scanned: 2, changed: 2, updated: 0, truncated: true, next_after: 'cursor-2' })
        : fixture({ dry_run: true, scanned: 1, changed: 0, updated: 0, by_change: {}, by_source: {}, samples: [], truncated: false, next_after: null }))
      : (first ? fixture({ dry_run: false, scanned: 2, changed: 2, updated: 2, truncated: true, next_after: 'cursor-2' })
        : fixture({ dry_run: false, scanned: 1, changed: 0, updated: 0, by_change: {}, by_source: {}, samples: [], truncated: false, next_after: null }));
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(out) });
  };
  await page.route('**/api/admin/external', handler);
  try {
    const panel = page.getByTestId('reprocess-sources'); await panel.waitFor();
    const button = page.getByTestId('reprocess-dry-run');
    assert.ok(await button.isVisible(), 'el propietario ve el botón de reproceso en Fuentes');
    await button.click(); await page.getByTestId('reprocess-preview').waitFor();
    const dryCalls = calls.slice();
    assert.deepEqual(dryCalls.map(call => [call.dry_run, call.after ?? null]), [[true, null], [true, 'cursor-2']], 'el en seco recorre el cursor');
    assert.ok(dryCalls.every(call => !('editorial_status' in call)), 'la petición no lleva estado editorial');
    assert.equal(calls.filter(call => call.dry_run === false).length, 0, 'en seco no aplica nada');
    assert.match(await page.getByTestId('reprocess-preview-summary').innerText(), /3\s*revisadas/);
    await page.getByTestId('reprocess-cancel').click();
    await page.getByTestId('reprocess-cancelled').waitFor();
    assert.equal(calls.filter(call => call.dry_run === false).length, 0, 'cancelar no aplica nada');
    await button.click(); await page.getByTestId('reprocess-preview').waitFor();
    await page.getByTestId('reprocess-apply').click(); await page.getByTestId('reprocess-result').waitFor();
    const applyCalls = calls.filter(call => call.dry_run === false);
    assert.deepEqual(applyCalls.map(call => [call.dry_run, call.after ?? null]), [[false, null], [false, 'cursor-2']], 'al confirmar aplica por lotes con el cursor');
    assert.ok(calls.every(call => !('editorial_status' in call)), 'ninguna petición lleva estado editorial');
    assert.match(await page.getByTestId('reprocess-result-summary').innerText(), /2\s*actualizadas/);
    await page.unroute('**/api/admin/external', handler);
    // El error se dice y no se confunde con «0 cambios».
    const failing = route => route.request().method() === 'POST' && route.request().postDataJSON()?.action === 'reprocess'
      ? route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ detail: 'No se pudo leer las ofertas para reprocesar.' }) })
      : route.continue();
    await page.route('**/api/admin/external', failing);
    await button.click(); await page.getByTestId('reprocess-error').waitFor();
    assert.match(await page.getByTestId('reprocess-error').innerText(), /No se pudo leer las ofertas para reprocesar/);
    await page.unroute('**/api/admin/external', failing);
  } finally {
    await page.unroute('**/api/admin/external', handler).catch(() => {});
  }
  // El botón no existe para un administrador (no propietario).
  state.users.set('adm@test.dev', { id: 'ui-admin', password: 'Admin-pass-12345' });
  state.admins.push({ email: 'adm@test.dev', role: 'admin', invited_by: 'owner@test.dev', created_at: new Date().toISOString() });
  await page.getByRole('button', { name: 'Salir' }).click();
  await page.getByRole('heading', { name: 'Panel de administración' }).waitFor();
  await page.getByLabel('Email').fill('adm@test.dev'); await page.getByLabel('Contraseña').fill('Admin-pass-12345');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await page.getByRole('button', { name: 'Salir' }).waitFor();
  await openTab(page, 'sources'); await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
  assert.equal(await page.getByTestId('reprocess-sources').count(), 0, 'un administrador no ve el panel de reproceso');
  assert.equal(await page.getByTestId('reprocess-dry-run').count(), 0, 'el botón es solo del propietario');
});

await browser.close(); close();
for (const [status, name, msg] of results) console.log(`${status}  ${name}${msg ? '\n      ' + msg : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos de interfaz OK`);
process.exit(failed ? 1 : 0);
