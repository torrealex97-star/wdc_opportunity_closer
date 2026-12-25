// Flujos interactivos nuevos del panel, contra la app real y servicios simulados:
//  1. Fuentes → «Probar ruta» de InfoJobs por Bright Data (fixture del SERP, coste 0,0015 US$).
//  2. Empresas → «Revisar ahora» de Bastida Farina (fixture JSON-LD), y segunda pasada idempotente.
// No hay claves reales ni llamadas de pago: BRIGHTDATA_API_BASE apunta al mock (run.sh) y la página de
// empresa se sirve desde tests/fixtures con COMPANY_REVIEW_FIXTURE.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { startMocks } from './mock-services.mjs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:3199';
const { state, close } = startMocks({ authPort: Number(process.env.MOCK_AUTH_PORT ?? 8791), enginePort: Number(process.env.MOCK_ENGINE_PORT ?? 8792) });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE || undefined });
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const consoleErrors = [];
const serverErrors = [];
page.on('pageerror', error => consoleErrors.push(`pageerror: ${error.message}`));
page.on('console', message => {
  if (message.type() !== 'error') return;
  const url = message.location()?.url ?? '';
  if (/favicon/.test(url)) return; // el favicon no forma parte de los dos flujos
  consoleErrors.push(`console: ${message.text()} (${url})`);
});
page.on('response', response => {
  const url = response.url();
  // Cualquier 4xx/5xx de estas APIs es un fallo del flujo, no solo los 500.
  if (/\/api\/admin\/(companies|source-routes|connections|external)/.test(url) && response.status() >= 400) serverErrors.push(`${response.status()} ${url}`);
});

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
const step = async (name, fn) => {
  try { await fn(); results.push(['PASS', name]); }
  catch (error) { results.push(['FAIL', name, String(error.message).split('\n').slice(0, 5).join(' | ')]); }
};

try {
  await step('login del propietario en el panel', async () => {
    await page.goto(BASE + '/admin');
    await page.getByLabel('Email').fill('owner@test.dev');
    await page.getByLabel('Contraseña').fill('Correcta-12345');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByRole('heading', { name: 'Resumen', exact: true }).waitFor();
  });

  await step('Fuentes: sin clave, «Probar ruta» está desactivado y lo dice', async () => {
    await openTab(page, 'sources');
    await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
    const card = page.locator('article.source-route-card', { hasText: 'InfoJobs' }).first();
    await card.waitFor();
    assert.equal(await card.getByRole('button', { name: 'Probar ruta' }).isEnabled(), false, 'sin clave no debe poder probarse');
    assert.match(await card.innerText(), /Sin clave de (brightdata|serpapi|infojobs)/);
  });

  await step('Fuentes: guardar clave de prueba de Bright Data (guardar no gasta)', async () => {
    const status = await page.evaluate(async () => (await fetch('/api/admin/connections', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'brightdata', secret: 'testkey-1234:serp_zone:unlock_zone' }),
    })).status);
    assert.equal(status, 200);
    // La clave se guarda como `API key:zona SERP:zona Unlocker`: el panel enseña los últimos 4 de la CLAVE
    // (no de la última zona, que no dice nada de la clave y confundía).
    assert.equal(state.connections.get('brightdata')?.last4, '1234');
  });

  await step('APIs: «Probar» Bright Data hace una búsqueda, la anota y descuenta del tope', async () => {
    const result = await page.evaluate(async () => (await fetch('/api/admin/connections', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'brightdata' }),
    })).json());
    assert.equal(result.ok, true);
    assert.match(result.detail, /0,0015\sUS\$/);
    assert.equal(state.connections.get('brightdata')?.last_test_ok, true);
    const run = state.ingestRuns.find(row => row.source === 'brightdata-probe');
    assert.ok(run, 'la prueba de clave debe anotarse como ejecución');
    assert.match(run.note ?? '', /proveedor=brightdata/);
    assert.match(run.note ?? '', /coste_usd=0\.001500/);
    const summary = await page.evaluate(async () => (await fetch('/api/admin/source-routes?summary=1')).json());
    assert.ok(Math.abs(summary.spent.brightdata - 0.0015) < 1e-9);
    assert.ok(summary.budget.brightdata > 4.99 && summary.budget.brightdata < 5);
    assert.equal(summary.unlocker_ready, true, 'la clave de prueba incluye la zona Unlocker');
  });

  await step('Resumen: la tarjeta de objetivo del día y gasto del mes sale con cifras o con «—» y su causa, nunca con 0 inventado', async () => {
    state.waterfallRow = null;
    await page.reload();
    await openTab(page, 'summary');
    const card = page.getByTestId('summary-money');
    await card.waitFor({ timeout: 15000 });
    await card.getByText(/Leyendo el objetivo y el gasto/).waitFor({ state: 'detached', timeout: 15000 });
    const text = await card.innerText();
    // La tarjeta del rediseño dice la cifra en minúscula; el CSS la pinta en mayúsculas, así que se compara sin caja.
    assert.match(text, /cualificadas hoy \(24 h\)/i, 'la tarjeta nombra el objetivo de hoy: ' + JSON.stringify(text));
    assert.match(text, /Gasto del mes\s+(—|\$|US\$|\d)/, 'el gasto es una cifra en dólares o una raya: ' + JSON.stringify(text));
    await card.getByRole('button', { name: 'Ver APIs y topes' }).click();
    await page.getByTestId('apis').waitFor({ timeout: 15000 });
  });
  await step('APIs: el Objetivo diario muestra lo cualificado de hoy y el plan por etapas, y el propietario cambia el objetivo', async () => {
    state.waterfallRow = null;
    try {
      await page.reload();
      await openTab(page, 'apis');
      await page.locator('.sf-extra summary').filter({ hasText: 'Objetivo diario' }).click(); await page.locator('.sf-extra summary').filter({ hasText: 'Ofertas reunidas por fuente' }).click(); 
      const panel = page.getByTestId('waterfall');
      await panel.getByRole('heading', { name: 'Objetivo diario y waterfall' }).waitFor();
      await panel.getByTestId('wf-stages').locator('tbody tr').first().waitFor();
      assert.equal(await panel.getByTestId('wf-stages').locator('tbody tr').count(), 7, 'Google Jobs, RapidAPI, Tavily, feed de Bright Data, páginas de empresa, respaldo y Apify');
      assert.match(await panel.getByTestId('wf-origin').innerText(), /valor por defecto/, 'sin nada guardado se dice que es el defecto');
      const sample = page.getByTestId('source-sample');
      await sample.getByRole('heading', { name: 'Salud y muestra por fuente' }).waitFor();
      await sample.locator('tr[data-source], .empty').first().waitFor();
      assert.match(await sample.innerText(), /1\.000 ofertas/, 'el panel dice el objetivo de muestra');
      assert.equal(await sample.getByRole('button', { name: /recortar|pausar|desactivar/i }).count(), 0, 'es solo lectura: no ofrece recortar ni pausar ninguna fuente');
      assert.match(await panel.getByTestId('wf-stages').locator('tr[data-stage="unlocker"]').innerText(), /Páginas de empleo de empresas/);
      assert.doesNotMatch(await panel.getByTestId('wf-stages').locator('tr[data-stage="unlocker"]').innerText(), /Manual/, 'ya no es manual');
      await panel.getByLabel('Objetivo de ofertas cualificadas al día').fill('0');
      await panel.getByRole('button', { name: 'Guardar objetivo' }).click();
      await panel.getByText(/Objetivo guardado: 0 ofertas cualificadas al día/).waitFor({ timeout: 15000 });
      assert.equal(state.waterfallRow?.qualified_per_day, 0);
      await panel.getByTestId('wf-origin').getByText(/guardado por el propietario/).waitFor({ timeout: 15000 });
      assert.match(await panel.getByTestId('wf-gap').innerText(), /^0$/, 'con objetivo 0 no falta nada');
      assert.match(await panel.getByTestId('wf-stages').innerText(), /Objetivo del día cumplido/, 'las etapas de pago dicen por qué no se lanzan');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'sin scroll horizontal de página');
    } finally { state.waterfallRow = null; }
  });

  await step('APIs: gasto y tope de cada proveedor, y el propietario cambia un tope', async () => {
    try {
    await page.reload();
    await openTab(page, 'apis');
    const list = page.getByTestId('ap-list'), detail = page.getByTestId('ap-detail');
    await list.locator('[data-provider]').first().waitFor();
    assert.equal(await list.locator('[data-provider]').count(), 16, 'todas las APIs, con clave o sin ella');
    assert.match(await page.getByTestId('ap-spent').innerText(), /de 30,00/, 'manda el tope del mes entre todas, no la suma de topes');
    await list.locator('[data-provider="brightdata"]').click();
    await detail.getByRole('heading', { name: 'Bright Data' }).waitFor();
    assert.match(await detail.innerText(), /1 petición\./, 'la prueba de clave ya consta');
    await detail.getByLabel('Tope mensual (US$)').fill('2');
    await detail.getByRole('button', { name: 'Guardar tope' }).click();
    await page.getByText(/Tope mensual guardado: 2 USD/).waitFor({ timeout: 15000 });
    assert.equal(state.providerBudget.find(row => row.provider === 'brightdata')?.monthly_usd, 2);
    await detail.getByText(/El tope lo fijasteis vosotros/).waitFor({ timeout: 15000 });
    assert.match(await list.locator('[data-provider="brightdata"]').innerText(), /de 2,00/, 'la lista enseña el tope nuevo');
    const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, inner: window.innerWidth, wide: [...document.querySelectorAll('body *')].filter(el => el.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 4).map(el => `${el.tagName}.${String(el.className).slice(0, 40)}`) }));
    assert.ok(overflow.scroll <= overflow.inner, `sin scroll horizontal de página: ${JSON.stringify(overflow)}`);
    } finally {
      // Los pasos siguientes miden el gasto contra el tope por defecto (5 USD): el tope guardado aquí se deshace SIEMPRE.
      state.providerBudget = state.providerBudget.filter(row => row.provider !== 'brightdata');
    }
  });

  await step('Apify: el panel lista los buscadores y sus repuestos, propone repuestos validados y el propietario añade, retira y reactiva uno', async () => {
    state.storeActors = { 'store-a~infojobs-pro': { users: 500, title: 'InfoJobs Pro' }, 'store-b~infojobs-old': { deprecated: true, title: 'InfoJobs Old' }, 'store-d~infojobs-nofield': { hideDeprecated: true, title: 'InfoJobs Sin Campo' } };
    await page.reload();
    await openTab(page, 'apify');
    await page.locator('tr[data-portal="infojobs"]').click(); const card = page.getByTestId('portal-infojobs'); await card.waitFor();
    const ensureOpen = async () => { if (!(await card.locator('details').evaluate(el => el.open))) await card.locator('summary').click(); };
    await ensureOpen();
    // InfoJobs tiene dos buscadores de catálogo desde el 2026-12-03: el aviso de «Solo hay un buscador» ya no corresponde.
    assert.equal(await card.getByTestId('needs-more-infojobs').count(), 0, 'con repuesto en el catálogo, el panel no avisa de que no hay ninguno');
    assert.match(await card.locator('summary').first().innerText(), /Buscadores \(2\)/);
    await card.getByRole('button', { name: 'Buscar repuestos en la tienda' }).click();
    const list = card.getByTestId('replacements-infojobs'); await list.waitFor({ timeout: 15000 });
    const text = await list.innerText();
    assert.match(text, /InfoJobs Pro[\s\S]*Validado/);
    assert.match(text, /InfoJobs Old[\s\S]*No utilizable/);
    assert.match(text, /InfoJobs Sin Campo[\s\S]*Sin verificar/);
    assert.equal(await list.getByRole('button', { name: /^Añadir / }).count(), 1, 'solo el validado se puede añadir');
    await list.getByRole('button', { name: 'Añadir InfoJobs Pro a InfoJobs' }).click();
    await page.getByText(/InfoJobs Pro añadido como buscador de repuesto de InfoJobs/).waitFor({ timeout: 15000 });
    assert.ok(state.apifyActors.some(a => a.actor === 'store-a/infojobs-pro' && a.source === 'apify-infojobs'));
    await ensureOpen();
    page.once('dialog', dialog => dialog.accept());
    await card.getByRole('button', { name: 'Retirar InfoJobs Pro de la cascada' }).click();
    await page.getByText('Buscador retirado de la cascada.').waitFor({ timeout: 15000 });
    assert.equal(state.apifyActors.find(a => a.actor === 'store-a/infojobs-pro').status, 'inactive');
    await ensureOpen();
    await card.getByRole('button', { name: 'Reactivar InfoJobs Pro' }).click();
    await page.getByText('Buscador reactivado.').waitFor({ timeout: 15000 });
    assert.notEqual(state.apifyActors.find(a => a.actor === 'store-a/infojobs-pro').status, 'inactive');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'sin scroll horizontal de página');
    state.apifyActors = state.apifyActors.filter(a => a.actor !== 'store-a/infojobs-pro');
  });

  await step('Fuentes: «Probar ruta» ejecuta Bright Data, muestra ofertas y coste, y actualiza el gasto', async () => {
    await page.reload();
    await openTab(page, 'sources');
    await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
    const card = page.locator('article.source-route-card', { hasText: 'InfoJobs' }).first();
    await card.waitFor();
    const button = card.getByRole('button', { name: 'Probar ruta' });
    // El resumen de claves y topes llega después de la tarjeta: se espera a que la vía lista habilite el botón.
    await page.waitForFunction(element => !element.disabled, await button.elementHandle(), { timeout: 15000 }).catch(() => undefined);
    assert.equal(await button.isEnabled(), true, 'con clave y tope, la ruta debe estar lista');
    const responsePromise = page.waitForResponse(response => response.url().includes('/api/admin/source-routes') && response.request().method() === 'POST');
    await button.click();
    const response = await responsePromise;
    if (response.status() !== 200) console.log('DEBUG Probar ruta', response.status(), await response.text());
    await card.getByText(/Bright Data devolvió 2 resultados/).waitFor({ timeout: 20000 });
    const text = await card.innerText();
    assert.match(text, /2 guardada\(s\)/);
    assert.match(text, /Coste: 0,0015\sUS\$/);
    const kpi = page.locator('article.dash-kpi', { hasText: 'GASTO DEL MES' });
    assert.match(await kpi.innerText(), /0,003\sUS\$/, 'el KPI debe sumar la prueba de clave y la ruta, no quedarse en 0');
    const summary = await page.evaluate(async () => (await fetch('/api/admin/source-routes?summary=1')).json());
    assert.ok(Math.abs(summary.spent.brightdata - 0.003) < 1e-9);
    assert.ok(summary.budget.brightdata > 4.99 && summary.budget.brightdata < 5);
    const external = await page.evaluate(async () => (await fetch('/api/admin/external?source=brightdata-infojobs&page_size=10')).json());
    assert.equal(external.total, 2, 'las dos ofertas del fixture deben estar guardadas');
    const runs = await page.evaluate(async () => (await fetch('/api/admin/external?source=brightdata-infojobs&page_size=10')).json());
    assert.match(runs.runs[0].note ?? '', /proveedor=brightdata/);
    assert.match(runs.runs[0].note ?? '', /coste_usd=0\.001500/);
  });

  await step('Fuentes: Unlocker de Bright Data extrae, atribuye a brightdata-company y descuenta el tope', async () => {
    const result = await page.evaluate(async () => {
      const response = await fetch('/api/admin/source-routes', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test', source: 'company', route: 'company:unlocker', url: 'https://acme.test/careers' }),
      });
      return { status: response.status, body: await response.json() };
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.accepted, 1);
    assert.equal(result.body.cost_usd, 0.0015);
    const offers = await page.evaluate(async () => (await fetch('/api/admin/external?source=brightdata-company&page_size=10')).json());
    assert.equal(offers.total, 1, 'el HTML del Unlocker se guarda con atribución al portal');
    assert.match(offers.offers[0].title, /Closer Unlocker/);
    const summary = await page.evaluate(async () => (await fetch('/api/admin/source-routes?summary=1')).json());
    assert.ok(Math.abs(summary.spent.brightdata - 0.0045) < 1e-9, 'la prueba de clave, la ruta SERP y el Unlocker suman 0,0045 USD');
    assert.ok(summary.budget.brightdata > 4.99 && summary.budget.brightdata < 5);
  });

  await step('Fuentes: «Probar ruta» de Upwork lanza SU actor y el panel sigue la ejecución hasta decir cuántas ofertas recogió, con muestra', async () => {
  try {
    state.apifyRuns = []; state.apifyActors = []; state.apifyStatus = 'SUCCEEDED';
    const saved = await page.evaluate(async () => (await fetch('/api/admin/connections', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'apify', secret: 'good-key-1234' }) })).status);
    assert.equal(saved, 200, 'clave de Apify guardada');
    state.apifyItems = [{ id: 'u1', title: 'Appointment setter para infoproducto', url: 'https://www.upwork.com/jobs/~u1', company: 'Cliente A', projectid: 'u1' }, { id: 'u2', title: 'Closer high ticket (comisión)', url: 'https://www.upwork.com/jobs/~u2', company: 'Cliente B', projectid: 'u2' }];
    await page.reload(); await openTab(page, 'sources'); await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
    // Las tarjetas viven en grupos plegados: se abre el que contiene Upwork.
    const card = page.locator('article.source-route-card', { hasText: 'Upwork' }).first();
    await page.locator('button.source-group-head').first().waitFor(); // los grupos llegan con el catálogo
    for (const head of await page.locator('button.source-group-head').all()) { if (await card.count()) break; await head.click(); }
    await card.waitFor();
    const button = card.getByRole('button', { name: 'Probar ruta' });
    await page.waitForFunction(element => !element.disabled, await button.elementHandle(), { timeout: 15000 }).catch(() => undefined);
    assert.equal(await button.isEnabled(), true, 'Upwork tiene su vía de Apify lista');
    const calls = state.apifyCalls.length; await button.click();
    const follow = card.getByTestId('follow-upwork'); await follow.waitFor({ timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="follow-upwork"]')?.getAttribute('data-state') === 'collected', null, { timeout: 40000 });
    assert.equal(state.apifyCalls.length, calls + 1, 'se lanzó UNA ejecución, la del actor de Upwork');
    assert.match(state.apifyCalls.at(-1).actor, /upwork/i, 'y es el actor de Upwork, no una búsqueda en Google');
    const text = await follow.innerText();
    assert.match(text, /Resultado de Apify:\s+Recogió 2 oferta\(s\)/); assert.match(text, /Appointment setter para infoproducto/); assert.match(text, /Closer high ticket/);
    // Una prueba que acaba mal enseña el motivo real; una que acaba sin ofertas, el aviso de la plantilla.
    state.apifyRuns = []; state.apifyItems = []; state.apifyStatus = 'SUCCEEDED';
    await card.getByRole('button', { name: 'Probar ruta' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="follow-upwork"]')?.getAttribute('data-state') === 'empty', null, { timeout: 120000 });
    assert.match(await card.getByTestId('follow-upwork').innerText(), /sin ofertas[\s\S]*plantilla de entrada/);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'sin scroll horizontal de página');
  } finally { state.apifyRuns = []; state.apifyActors = []; state.apifyItems = []; state.connections.delete('apify'); } // el resto de pasos parte sin clave de Apify
  });

  await step('Fuentes: «Probar ruta» del Unlocker pide una URL y la usa en la petición', async () => {
    // El orden por coste pone Google Jobs antes que el Unlocker; para ejercitar el botón del Unlocker
    // se sube esa vía en la propia fuente y se restaura al terminar.
    const setOrder = await page.evaluate(async () => (await fetch('/api/admin/source-routes', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source: 'company', order: ['company:unlocker', 'company:brightdata'] }),
    })).status);
    assert.equal(setOrder, 200);
    try {
      await page.reload();
      await openTab(page, 'sources');
      await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
      const group = page.getByRole('button', { name: /Google Jobs/ });
      await group.waitFor();
      if (await group.getAttribute('aria-expanded') !== 'true') await group.click();
      const card = page.locator('article.source-route-card', { hasText: 'Empresas · páginas de empleo / ATS' }).first();
      await card.waitFor();
      const button = card.getByRole('button', { name: 'Probar ruta' });
      assert.equal(await button.isEnabled(), true, 'con zona Unlocker la ruta debe estar lista');
      let prompted = false;
      page.once('dialog', async dialog => {
        prompted = dialog.type() === 'prompt';
        await dialog.accept('https://acme.test/careers');
      });
      const responsePromise = page.waitForResponse(response => response.url().includes('/api/admin/source-routes') && response.request().method() === 'POST');
      await button.click();
      const response = await responsePromise;
      assert.equal(response.status(), 200);
      const body = await response.json();
      assert.equal(prompted, true, 'el botón debe abrir un prompt, no usar la web del catálogo');
      assert.equal(body.received, 1);
      assert.equal(body.cost_usd, 0.0015);
      await card.getByText(/1 detectada\(s\) en el HTML/).waitFor({ timeout: 20000 });
      const summary = await page.evaluate(async () => (await fetch('/api/admin/source-routes?summary=1')).json());
      assert.ok(Math.abs(summary.spent.brightdata - 0.006) < 1e-9, 'la prueba del botón también descuenta el tope');
      const invalid = await page.request.post(BASE + '/api/admin/source-routes', {
        data: { action: 'test', source: 'company', route: 'company:unlocker', url: 'http://acme.test/careers' },
      });
      assert.equal(invalid.status(), 422, 'una URL no HTTPS se rechaza antes de llamar al proveedor');
      assert.match((await invalid.json()).detail, /HTTPS/);
    } finally {
      await page.evaluate(async () => fetch('/api/admin/source-routes', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'company', order: [] }),
      }));
    }
  });

  await step('Fuentes: el orden por fuente se guarda, se ve y se restaura al de coste', async () => {
    const custom = ['infojobs:serpapi', 'infojobs:official'];
    const patched = await page.evaluate(async order => {
      const response = await fetch('/api/admin/source-routes', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'infojobs', order }),
      });
      return { status: response.status, body: await response.json() };
    }, custom);
    assert.equal(patched.status, 200);
    assert.deepEqual(patched.body.order, custom);
    const summary = await page.evaluate(async () => (await fetch('/api/admin/source-routes?summary=1')).json());
    assert.deepEqual(summary.orders.infojobs, custom);
    await page.reload();
    await openTab(page, 'sources');
    await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
    const card = page.locator('article.source-route-card', { hasText: 'InfoJobs' }).first();
    await card.waitFor();
    // El orden guardado llega con el resumen, que se pide después de pintar la tarjeta: se espera a verlo en vez de leer a ciegas
    // (leerlo justo tras `card.waitFor()` era una carrera que solo fallaba con el resumen algo lento).
    await page.waitForFunction(() => {
      const found = [...document.querySelectorAll('article.source-route-card')].find(element => element.textContent?.includes('InfoJobs'));
      const text = found?.querySelector('ol.route-list')?.textContent ?? '';
      return text.indexOf('SerpApi') >= 0 && text.indexOf('SerpApi') < text.indexOf('API oficial');
    }, undefined, { timeout: 15000 }).catch(() => undefined);
    const routeList = await card.locator('ol.route-list').first().innerText();
    assert.ok(routeList.indexOf('SerpApi') >= 0 && routeList.indexOf('SerpApi') < routeList.indexOf('API oficial'), 'el panel enseña el orden guardado');
    const reset = await page.evaluate(async () => {
      const response = await fetch('/api/admin/source-routes', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source: 'infojobs', order: [] }),
      });
      return response.status;
    });
    assert.equal(reset, 200);
    const after = await page.evaluate(async () => (await fetch('/api/admin/source-routes?summary=1')).json());
    assert.deepEqual(after.orders.infojobs, [], 'volver al orden por coste borra el override');
  });

  await step('Fuentes: «Cómo conectarla» abre la guía paso a paso', async () => {
    const card = page.locator('article.source-route-card', { hasText: 'InfoJobs' }).first();
    await card.getByRole('button', { name: 'Cómo conectarla' }).click();
    const dialog = page.locator('dialog.setup-guide');
    await dialog.waitFor();
    try {
      const text = await dialog.innerText();
      assert.match(text, /INFOJOBS · CÓMO CONECTARLA/);
      assert.match(text, /Qué falta/);
      assert.match(text, /Entra en developers\.infojobs\.net/);
      assert.ok(await dialog.locator('ol.setup-guide-steps li').count() >= 3);
      assert.match(text, /Los tres fallos que verás/);
    } finally {
      // Si una aserción falla, el diálogo no puede quedarse abierto y bloquear los pasos siguientes.
      if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Cerrar la guía' }).click();
    }
    await dialog.waitFor({ state: 'hidden' });
  });

  await step('Empresas: ordena por puestos buenos, y «Revisar ahora» guarda la oferta sin duplicarla', async () => {
    const at = days => new Date(Date.now() - days * 864e5).toISOString();
    const add = (id, company, title, source, extra = {}) => state.external.set(id, { id, org_id: 'cloud-wdc', source, external_id: id, title, company, url: `https://empresa.test/${id}`, role: 'closer', market: 'ES', editorial_status: 'approved', first_seen_at: at(2), last_seen_at: at(0), expires_at: at(-9), ...extra });
    add('emp-1', 'Ventas Norte S.L.', 'Closer remoto', 'linkedin'); add('emp-2', 'Ventas Norte', 'closer remoto', 'infojobs'); add('emp-3', 'Ventas Norte', 'Setter remoto', 'linkedin', { role: 'setter' }); add('emp-4', 'Confidential', 'Closer', 'linkedin');
    await openTab(page, 'companies'); await page.getByRole('heading', { name: 'Empresas', exact: true }).waitFor();
    await page.getByLabel('Actualizar empresas').click(); await page.getByLabel('Buscar empresa').fill('ventas norte');
    const row = page.locator('[data-company="ventas norte"]'); await row.waitFor();
    assert.deepEqual((await row.locator('td').allInnerTexts()).slice(0, 2), ['2', '2'], 'el mismo puesto en dos portales cuenta una vez');
    await row.click(); assert.match(await page.getByTestId('company-detail').innerText(), /2 puestos buenos en 30 días[\s\S]*Closer remoto/i);
    await page.getByLabel('Buscar empresa').fill('confidential'); await page.getByText('Ninguna empresa con estos filtros').waitFor(); await page.getByLabel('Buscar empresa').fill('');
    await page.getByRole('button', { name: /^Vigiladas/ }).click();
    const watched = page.locator('[data-company="bastida farina"]'); await watched.click();
    const detail = page.getByTestId('company-detail'), result = detail.getByTestId('company-result');
    await detail.getByRole('button', { name: 'Revisar ahora' }).click(); await result.filter({ hasText: '1 guardada(s)' }).waitFor({ timeout: 15000 });
    assert.match(await result.innerText(), /1 en la página · 1 nueva\(s\)[\s\S]*fixture local/); await detail.getByTestId('company-review-bastida-farina').filter({ hasNotText: /Todavía no|No se pudo leer/ }).waitFor();
    const saved = () => page.evaluate(async () => (await fetch('/api/admin/external?source=company&page_size=10')).json());
    const offers = await saved(); assert.equal(offers.total, 1); assert.match(offers.offers[0].title, /Closer de ventas \(Bastida\)/); assert.equal(offers.offers[0].editorial_status, 'draft');
    await detail.getByRole('button', { name: 'Revisar ahora' }).click(); await result.filter({ hasText: '0 guardada(s)' }).waitFor({ timeout: 15000 });
    assert.equal((await saved()).total, 1, 'la huella impide duplicar la misma oferta');
    for (const id of ['emp-1', 'emp-2', 'emp-3', 'emp-4']) state.external.delete(id);
  });

  await step('Fuentes: «Probar ruta» con 0 resultados en la primera vía no se da por buena: lo dice y no finge que recogió', async () => {
    state.brightEmpty = 'infojobs';
    try {
      await openTab(page, 'sources');
      await page.getByRole('heading', { name: 'Fuentes', exact: true }).waitFor();
      const card = page.locator('article.source-route-card', { hasText: 'InfoJobs' }).first();
      await card.waitFor();
      const button = card.getByRole('button', { name: 'Probar ruta' });
      await page.waitForFunction(element => !element.disabled, await button.elementHandle(), { timeout: 15000 }).catch(() => undefined);
      assert.equal(await button.isEnabled(), true, 'con Bright Data listo, la prueba debe poder lanzarse');
      await button.click();
      await card.getByText(/Ninguna vía lista recogió ofertas ahora/).waitFor({ timeout: 20000 });
      const text = await card.innerText();
      assert.match(text, /0 guardada\(s\)/, 'dice cuántas guardó');
      assert.match(text, /Sin ofertas nuevas/, 'no lo presenta como éxito');
      assert.match(text, /Coste: 0,0015\sUS\$/, 'y declara lo que costó el intento');
    } finally { state.brightEmpty = undefined; }
  });

  await step('Alumnas → Accesos: conectar enseña a quién afectaría y no cambia nada hasta encenderlo', async () => {
    const saved = state.students, row = (name, status = 'active') => ({ id: crypto.randomUUID(), org_id: 'cloud-wdc', email: `${name}@ejemplo.test`, user_id: null, status, access_by: null, created_at: new Date().toISOString() });
    state.students = [row('alba'), row('berta'), row('carla')]; state.sales = [['alba', 'al_dia', 0], ['berta', 'devolucion', 0], ['dora', 'al_dia', 0]].map(([n, estado, dias_impago]) => ({ email: `${n}@ejemplo.test`, estado, dias_impago, acceso_retirado: false }));
    try {
      await gotoTab(page, 'students'); await page.getByRole('button', { name: 'Accesos', exact: true }).click(); const view = page.getByTestId('access-sync');
      await view.getByLabel('Dirección de API').fill(`http://127.0.0.1:${process.env.MOCK_ENGINE_PORT ?? 8792}/ventas/clientes`); await view.getByLabel('Clave').fill('clave-de-ventas-0123456789'); await view.getByRole('button', { name: 'Probar y conectar' }).click();
      await view.getByRole('heading', { name: 'En simulación: no cambia ningún acceso' }).waitFor(); await view.getByTestId('as-changes').getByText('dora@ejemplo.test').waitFor();
      assert.match(await view.getByTestId('as-changes').innerText(), /berta@ejemplo\.test\s+Se pausa\s+Devolución/); assert.ok(state.students.every(s => s.status === 'active')); assert.equal(state.students.length, 3);
      page.once('dialog', d => { assert.match(d.message(), /1 alumna entra, 1 se pausa/); void d.accept(); }); await view.getByRole('button', { name: 'Encender' }).click(); await view.getByRole('heading', { name: 'Los accesos siguen a Scalix' }).waitFor(); assert.equal(state.students.length, 3, 'encender no aplica sin pedirlo');
      await view.getByRole('button', { name: 'Aplicar ahora' }).click(); await view.getByText('2 cambios hechos.').waitFor(); assert.match(await view.getByTestId('as-log').innerText(), /Pausada/); assert.equal(state.students.find(s => s.email.startsWith('berta')).status, 'paused');
    } finally { state.students = saved; state.sales = []; state.access = null; state.accessLog = []; }
  });

  await step('sin errores de consola ni respuestas 4xx/5xx en los dos flujos', async () => {
    assert.deepEqual(consoleErrors, []);
    assert.deepEqual(serverErrors, []);
  });
} finally {
  await browser.close();
  close();
  for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? '\n      ' + message : ''}`);
  const failed = results.filter(result => result[0] === 'FAIL').length;
  console.log(`\n${results.length - failed}/${results.length} flujos interactivos OK`);
  process.exit(failed ? 1 : 0);
}
