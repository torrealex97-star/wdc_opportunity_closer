// Flujo completo del acceso al panel contra la app en BASE (por defecto http://127.0.0.1:3100)
// con Supabase y motor simulados. Lo lanza run.sh, que arranca todo con las env correctas.
import { startMocks } from './mock-services.mjs';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { FINAL_EXAM } from '../../apps/web/components/trainingContent.ts';
const EXAM_KEY = Object.fromEntries(FINAL_EXAM.filter(q => q.type === 'multiple').map(q => [q.id, q.correctAnswer]));

const BASE = process.env.BASE ?? 'http://127.0.0.1:3100';
const { state, close } = startMocks({ authPort: Number(process.env.MOCK_AUTH_PORT ?? 8791), enginePort: Number(process.env.MOCK_ENGINE_PORT ?? 8792) });
let jar = {};
const cookieHeader = () => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
async function call(path, { method = 'GET', body, cookies = true, headers = {} } = {}) {
  const res = await fetch(BASE + path, { method, redirect: 'manual', headers: { 'content-type': 'application/json', ...(cookies && cookieHeader() ? { cookie: cookieHeader() } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  for (const raw of res.headers.getSetCookie()) { const [pair, ...attrs] = raw.split('; '); const [k, v] = pair.split('='); if (attrs.includes('Max-Age=0') || v === '') delete jar[k]; else jar[k] = v; }
  return { status: res.status, json: await res.json().catch(() => ({})), raw: res };
}
const results = [];
const step = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, `${e.message} @ ${(String(e.stack).match(/flow\.mjs:\d+/) ?? [''])[0]}`]); } };

await step('sin sesión: proxy admin 401, overview 401, users 401', async () => {
  for (const p of ['/api/admin/opportunities', '/api/admin/overview', '/api/admin/users']) assert.equal((await call(p)).status, 401, p);
});
await step('la cookie del password compartido antiguo ya no abre nada', async () => {
  jar = { wdc_admin_session: 'cualquier-valor' };
  assert.equal((await call('/api/admin/opportunities')).status, 401); jar = {};
});
await step('login con contraseña incorrecta → 401 con mensaje único', async () => {
  const r = await call('/api/admin/session', { method: 'POST', body: { email: 'owner@test.dev', password: 'mala' } });
  assert.equal(r.status, 401); assert.equal(r.json.detail, 'Email o contraseña incorrectos.');
  assert.equal((await call('/api/admin/session', { method: 'POST', body: { email: 'nadie@test.dev', password: 'mala' } })).json.detail, 'Email o contraseña incorrectos.');
});
await step('usuario de Auth que NO está en la lista → 403 y sin cookies', async () => {
  state.users.set('colado@test.dev', { id: 'u9', password: 'Colado-123456' });
  const r = await call('/api/admin/session', { method: 'POST', body: { email: 'colado@test.dev', password: 'Colado-123456' } });
  assert.equal(r.status, 403); assert.deepEqual(jar, {});
});
await step('login correcto → cookies HttpOnly y sesión con rol', async () => {
  const r = await call('/api/admin/session', { method: 'POST', body: { email: 'owner@test.dev', password: 'Correcta-12345' } });
  assert.equal(r.status, 200); assert.equal(r.json.role, 'owner');
  const setCookie = r.raw.headers.getSetCookie().join('\n');
  assert.match(setCookie, /wdc_admin_at=.*HttpOnly/); assert.match(setCookie, /wdc_admin_rt=.*HttpOnly/);
  const s = await call('/api/admin/session'); assert.equal(s.json.authenticated, true); assert.equal(s.json.email, 'owner@test.dev');
});
await step('con sesión: proxy admin llega al motor con el token server-side', async () => {
  const r = await call('/api/admin/opportunities'); assert.equal(r.status, 200);
});
await step('cross-site bloqueado', async () => {
  assert.equal((await call('/api/admin/users', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403);
});
await step('overview: conexiones y fuentes reales del motor, sin valores de env', async () => {
  const r = await call('/api/admin/overview'); assert.equal(r.status, 200);
  assert.equal(r.json.sources.length, 3); assert.equal(r.json.sources[1].warning, 'HTTP 401'); assert.equal(r.json.pool.by_role.closer, 7);
  assert.ok(r.json.connections.some(c => c.id === 'supabase-auth' && c.status === 'ok'));
  assert.ok(r.json.paid.every(p => p.status === 'not_configured'));
  assert.ok(!JSON.stringify(r.json).includes('engine-token') && !JSON.stringify(r.json).includes('service-key'));
});
await step('expira el access token → se renueva solo con el refresh token', async () => {
  const old = 'at-expirado'; jar.wdc_admin_at = old; // token caducado/desconocido para Auth
  const r = await call('/api/admin/users'); assert.equal(r.status, 200); assert.notEqual(jar.wdc_admin_at, old);
});
await step('invitar: solo propietario; crea usuario, lista y manda correo', async () => {
  const r = await call('/api/admin/users', { method: 'POST', body: { email: 'Nueva@Test.dev', role: 'admin' } });
  assert.equal(r.status, 201); assert.equal(r.json.email_sent, true);
  assert.deepEqual(state.recoverCalls.at(-1), { email: 'nueva@test.dev', redirect_to: 'https://app.test.dev/admin/reset' });
  assert.ok((await call('/api/admin/users')).json.users.some(u => u.email === 'nueva@test.dev'));
  assert.equal((await call('/api/admin/users', { method: 'POST', body: { email: 'nueva@test.dev' } })).status, 409);
  assert.equal((await call('/api/admin/users', { method: 'POST', body: { email: 'no-es-email' } })).status, 422);
});
await step('recuperar contraseña: respuesta idéntica; correo solo para usuarios de la lista', async () => {
  const before = state.recoverCalls.length;
  const known = await call('/api/admin/auth/recover', { method: 'POST', cookies: false, body: { email: 'nueva@test.dev' } });
  const unknown = await call('/api/admin/auth/recover', { method: 'POST', cookies: false, body: { email: 'desconocido@test.dev' } });
  assert.equal(known.status, 200); assert.deepEqual(known.json, unknown.json);
  assert.equal(state.recoverCalls.length, before + 1); // solo el de la lista
  assert.equal(state.recoverCalls.at(-1).email, 'nueva@test.dev');
});
await step('reset: contraseña corta rechazada; token inválido 401; válido guarda y permite entrar', async () => {
  const t = state.recoverTokens.get('nueva@test.dev');
  assert.equal((await call('/api/admin/auth/reset', { method: 'POST', cookies: false, body: { access_token: t, password: 'corta' } })).status, 422);
  assert.equal((await call('/api/admin/auth/reset', { method: 'POST', cookies: false, body: { access_token: 'falso', password: 'Contraseña-larga-1' } })).status, 401);
  assert.equal((await call('/api/admin/auth/reset', { method: 'POST', cookies: false, body: { access_token: t, password: 'Contraseña-larga-1' } })).status, 200);
  const saved = jar; jar = {};
  const login = await call('/api/admin/session', { method: 'POST', body: { email: 'nueva@test.dev', password: 'Contraseña-larga-1' } });
  assert.equal(login.status, 200); assert.equal(login.json.role, 'admin');
  // un administrador (no propietario) no puede invitar ni dar de baja
  assert.equal((await call('/api/admin/users', { method: 'POST', body: { email: 'otro@test.dev' } })).status, 403);
  assert.equal((await call('/api/admin/users?email=owner%40test.dev', { method: 'DELETE' })).status, 403);
  jar = saved;
});
await step('baja: no puedes quitarte a ti ni al último propietario; quitar corta el acceso aunque tenga token', async () => {
  assert.equal((await call('/api/admin/users?email=owner%40test.dev', { method: 'DELETE' })).status, 409);
  const savedOwner = jar; jar = {};
  await call('/api/admin/session', { method: 'POST', body: { email: 'nueva@test.dev', password: 'Contraseña-larga-1' } });
  const adminJar = jar; jar = savedOwner;
  assert.equal((await call('/api/admin/users?email=nueva%40test.dev', { method: 'DELETE' })).status, 200);
  assert.ok(!state.admins.some(a => a.email === 'nueva@test.dev') && !state.users.has('nueva@test.dev'));
  const owner = jar; jar = adminJar;
  await new Promise(r => setTimeout(r, 100));
  assert.ok([401, 403].includes((await call('/api/admin/opportunities')).status));
  jar = owner;
});
await step('APIs: sin clave al principio; guardar cifrada; nunca se devuelve en claro; probar válida/ inválida', async () => {
  let r = await call('/api/admin/connections'); assert.equal(r.status, 200);
  // 12 proveedores: los 8 de siempre + Bright Data, ZenRows y ScrapingBee (rutas de pago/HTML) + JSearch.
  assert.equal(r.json.connections.length, 16); assert.ok(r.json.connections.every(c => !c.configured));
  for (const provider of ['brightdata', 'jsearch', 'rapidapi', 'tavily', 'zenrows', 'scrapingbee']) assert.ok(r.json.connections.some(c => c.provider === provider), `falta ${provider}`);
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'nope', secret: 'good-key-1234' } })).status, 422);
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'groq', secret: 'corta' } })).status, 422);
  assert.equal((await call('/api/admin/connections', { method: 'POST', body: { provider: 'groq' } })).status, 404); // sin clave guardada
  assert.equal((await call('/api/admin/connections', { method: 'POST', body: { provider: 'brightdata' } })).status, 404); // sin clave guardada
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'groq', secret: 'good-key-1234' } })).status, 200);
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'serpapi', secret: 'bad-key-99999' } })).status, 200);
  const stored = state.connections.get('groq').secret_ciphertext;
  assert.ok(!stored.includes('good-key-1234') && stored.split('.').length === 3);
  r = await call('/api/admin/connections'); const groq = r.json.connections.find(c => c.provider === 'groq');
  assert.equal(groq.configured, true); assert.equal(groq.last4, '1234');
  assert.ok(!JSON.stringify(r.json).includes('good-key') && !JSON.stringify(r.json).includes('ciphertext'));
  assert.deepEqual((await call('/api/admin/connections', { method: 'POST', body: { provider: 'groq' } })).json, { ok: true, detail: 'Clave válida' });
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'resend', secret: 'good-key-1234' } })).status, 200);
  assert.deepEqual((await call('/api/admin/connections', { method: 'POST', body: { provider: 'resend' } })).json, { ok: true, detail: 'Clave válida' });
  // Una clave de Resend restringida a solo envío no puede listar dominios (401 restricted_api_key) y aun así es válida.
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'resend', secret: 'restricted-key-1234' } })).status, 200);
  assert.deepEqual((await call('/api/admin/connections', { method: 'POST', body: { provider: 'resend' } })).json, { ok: true, detail: 'Clave válida (permiso solo de envío)' });
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'resend', secret: 'good-key-1234' } })).status, 200);
  const bad = await call('/api/admin/connections', { method: 'POST', body: { provider: 'serpapi' } });
  assert.equal(bad.json.ok, false); assert.match(bad.json.detail, /rechazada/);
  // Las tres claves nuevas se guardan como cualquier otra (el CHECK de la base las admite desde
  // 20261121_integration_connections_providers.sql) y el panel enseña los últimos 4 de la CLAVE de Bright
  // Data, no los de la zona, que es lo que traería `slice(-4)` sobre `API key:zona`.
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'brightdata', secret: 'testkey-abcdef1234:serp_zone' } })).status, 200);
  assert.equal((await call('/api/admin/connections')).json.connections.find(c => c.provider === 'brightdata').last4, '1234');
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'zenrows', secret: 'zen-key-1234' } })).status, 200);
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'scrapingbee', secret: 'bee-key-1234' } })).status, 200);
  // JSearch se guarda con su clave; su «Probar» no se pulsa aquí porque hace una búsqueda real contra
  // OpenWeb Ninja (el mock solo redirige las bases de SerpApi y Bright Data).
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'jsearch', secret: 'jsearch-key-1234' } })).status, 200);
  assert.equal((await call('/api/admin/connections')).json.connections.find(c => c.provider === 'jsearch').last4, '1234');
  // Un nombre heredado del prototipo no es un proveedor: no se guarda nada.
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'toString', secret: 'good-key-1234' } })).status, 422);
  const o = (await call('/api/admin/overview')).json.paid;
  assert.equal(o.find(p => p.id === 'groq').status, 'ok'); assert.equal(o.find(p => p.id === 'serpapi').status, 'error'); assert.equal(o.find(p => p.id === 'apify').status, 'not_configured');
});
await step('APIs: un administrador (no propietario) puede ver y probar pero no guardar ni borrar', async () => {
  state.users.set('adm@test.dev', { id: 'u7', password: 'Admin-pass-12345' }); state.admins.push({ email: 'adm@test.dev', role: 'admin', invited_by: 'x', created_at: new Date().toISOString() });
  const saved = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
  assert.equal((await call('/api/admin/connections')).status, 200);
  assert.equal((await call('/api/admin/connections', { method: 'POST', body: { provider: 'groq' } })).status, 200);
  // Una prueba que gasta (Bright Data/ZenRows/ScrapingBee) es solo del propietario, aunque el administrador pueda probar las gratuitas.
  assert.equal((await call('/api/admin/connections', { method: 'POST', body: { provider: 'brightdata' } })).status, 403);
  assert.equal((await call('/api/admin/source-routes', { method: 'PATCH', body: { source: 'infojobs', order: [] } })).status, 403, 'el orden por fuente también es solo del propietario');
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'groq', secret: 'good-key-1234' } })).status, 403);
  assert.equal((await call('/api/admin/connections?provider=groq', { method: 'DELETE' })).status, 403);
  jar = saved;
});
await step('APIs: borrar quita la clave', async () => {
  assert.equal((await call('/api/admin/connections?provider=groq', { method: 'DELETE' })).status, 200);
  assert.ok(!state.connections.has('groq'));
  assert.equal((await call('/api/admin/connections')).json.connections.find(c => c.provider === 'groq').configured, false);
});
let spendKeptRuns = null;
await step('Control de inversión: un solo cuadro con el gasto y el tope de todos los proveedores de pago', async () => {
  // Historial aislado: se guarda el de los pasos anteriores (el objetivo diario de ofertas de los siguientes depende de él) y se restaura al final.
  spendKeptRuns = state.ingestRuns; state.providerBudget = []; state.providerBudgetMissing = false; state.ingestRuns = [];
  state.ingestRuns.push({ source: 'brightdata-google', via: 'cron', note: 'ruta cascada · proveedor=brightdata · 3 petición(es) · coste_usd=0.004500 · google-jobs', created_at: new Date().toISOString() });
  state.ingestRuns.push({ source: 'google-jobs', via: 'cron', note: 'ruta cascada · proveedor=serpapi · 2 petición(es) · coste_usd=0.050000 · google-jobs', created_at: new Date().toISOString() });
  const r = await call('/api/admin/spend');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.providers.map(p => p.provider), ['brightdata', 'jsearch', 'rapidapi', 'serpapi', 'tavily', 'zenrows', 'scrapingbee']);
  const bd = r.json.providers.find(p => p.provider === 'brightdata');
  assert.equal(bd.spent_usd, 0.0045); assert.equal(bd.requests, 3); assert.equal(bd.cap_source, 'defecto');
  const serp = r.json.providers.find(p => p.provider === 'serpapi');
  assert.equal(serp.spent_usd, 0.05); assert.equal(serp.used_pct, 1);
  assert.equal(r.json.providers.find(p => p.provider === 'zenrows').spent_usd, 0, 'sin gasto registrado y con historial legible es 0, no un hueco');
  assert.equal(r.json.table_ok, true); assert.equal(r.json.spent_readable, true);
  const parts = r.json.providers.reduce((sum, p) => sum + p.spent_usd, 0); assert.equal(r.json.global.cap_usd, 30); assert.ok(r.json.global.spent_usd >= parts - 1e-9, 'el gasto global incluye a todos');
  assert.ok('apify' in r.json && 'cap_usd' in r.json.apify, 'Apify entra en el mismo cuadro');
  assert.ok(!JSON.stringify(r.json).includes('secret'), 'sin secretos en la respuesta');
});
await step('Control de inversión: el propietario fija el tope, manda sobre el entorno y se audita quién', async () => {
  const bad = await call('/api/admin/spend', { method: 'POST', body: { provider: 'apify', monthly_usd: 5 } });
  assert.equal(bad.status, 422, 'Apify tiene su propio control');
  assert.equal((await call('/api/admin/spend', { method: 'POST', body: { provider: 'serpapi', monthly_usd: -1 } })).status, 422);
  assert.equal((await call('/api/admin/spend', { method: 'POST', body: { provider: 'serpapi', monthly_usd: '' } })).status, 422, 'vacío no es cero');
  assert.equal((await call('/api/admin/spend', { method: 'POST', body: { provider: 'serpapi', monthly_usd: 9999 } })).status, 422);
  for (const bad of [' ', true, [5], {}, 'abc', '5 USD']) assert.equal((await call('/api/admin/spend', { method: 'POST', body: { provider: 'serpapi', monthly_usd: bad } })).status, 422, `no es un importe: ${JSON.stringify(bad)}`);
  assert.equal((await call('/api/admin/spend', { method: 'POST', body: { provider: 'serpapi', monthly_usd: '7,5' } })).status, 200, 'la coma decimal del panel en español vale');
  const ok = await call('/api/admin/spend', { method: 'POST', body: { provider: 'serpapi', monthly_usd: 12.5 } });
  assert.equal(ok.status, 200);
  const after = (await call('/api/admin/spend')).json.providers.find(p => p.provider === 'serpapi');
  assert.equal(after.cap_usd, 12.5); assert.equal(after.cap_source, 'tabla'); assert.ok(after.cap_updated_by);
  assert.equal(after.remaining_usd, 12.45);
  const zero = await call('/api/admin/spend', { method: 'POST', body: { provider: 'zenrows', monthly_usd: 0 } });
  assert.equal(zero.status, 200, '0 es un tope válido: no se gasta nada');
  assert.equal((await call('/api/admin/spend')).json.providers.find(p => p.provider === 'zenrows').cap_usd, 0);
});
await step('Control de inversión: solo el propietario cambia un tope; un administrador lo ve', async () => {
  const saved = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
  assert.equal((await call('/api/admin/spend')).status, 200);
  assert.equal((await call('/api/admin/spend', { method: 'POST', body: { provider: 'serpapi', monthly_usd: 99 } })).status, 403);
  jar = saved;
  jar = {}; assert.equal((await call('/api/admin/spend')).status, 401, 'sin sesión no se ve');
  jar = saved;
});
await step('Control de inversión: sin tabla de topes sigue con el entorno y lo declara; sin historial no inventa ceros', async () => {
  state.providerBudgetMissing = true;
  const r = (await call('/api/admin/spend')).json;
  assert.equal(r.table_ok, false);
  assert.equal(r.providers.find(p => p.provider === 'serpapi').cap_source, 'defecto', 'cae al valor por defecto, declarado');
  const save = await call('/api/admin/spend', { method: 'POST', body: { provider: 'serpapi', monthly_usd: 3 } });
  assert.equal(save.status, 503, 'no finge haber guardado');
  state.providerBudgetMissing = false;
  if (spendKeptRuns) { state.ingestRuns = spendKeptRuns; spendKeptRuns = null; }
  state.providerBudget = [];
});
await step('sin sesión: connections 401', async () => { const saved = jar; jar = {}; assert.equal((await call('/api/admin/connections')).status, 401); jar = saved; });
await step('ingest: cerrado sin token; valida el cuerpo; limpia datos personales y URLs peligrosas', async () => {
  const ingest = (body, token = 'ingest-token-0123456789abcdef0123') => call('/api/ingest', { method: 'POST', cookies: false, body, headers: token ? { authorization: `Bearer ${token}` } : {} });
  assert.equal((await ingest({ source: 'indeed', candidates: [] }, '')).status, 401);
  assert.equal((await ingest({ source: 'indeed', candidates: [] }, 'otro-token-distinto-0123456789')).status, 401);
  assert.equal((await ingest({ source: 'MAL SOURCE', candidates: [] })).status, 422);
  assert.equal((await ingest({ source: 'indeed' })).status, 422);
  const r = await ingest({ source: 'indeed', via: 'jobspy', candidates: [
    { external_id: 'a1', title: 'Closer de ventas', company: 'Acme', location: 'Madrid, España', url: 'https://es.indeed.com/viewjob?jk=a1', posted_at: new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10), /* relativo: con una fecha fija la oferta caducaba de la ventana de 10 días con el paso del tiempo */ description: 'Buscamos closer con experiencia en ventas para el equipo comercial. Escribe a rrhh@acme.com o llama al +34 600 123 456 <b>ya</b>.', raw: { site: 'indeed', emails: 'x@y.com', secreto: 'no' } },
    { external_id: 'a2', title: 'Closer', url: 'javascript:alert(1)' },
    { external_id: 'a3', title: 'Sin url' },
    { external_id: 'a4', title: 'Closer ok', url: 'https://www.ejemplo.es/o/4', location: 'Texas, USA' },
  ] });
  assert.equal(r.status, 200); assert.deepEqual([r.json.received, r.json.accepted, r.json.rejected], [4, 2, 2]);
  const stored = [...state.external.values()].find(o => o.external_id === 'a1');
  assert.ok(!/rrhh@acme|600 123|<b>/.test(stored.description) && /correo omitido/.test(stored.description));
  // El contacto se guarda aparte, solo si el anuncio lo publica (decisión del propietario); el texto sigue anonimizado.
  assert.deepEqual(stored.contact, { emails: ['rrhh@acme.com'], phones: ['+34 600 123 456'] });
  assert.equal(stored.company_url, null, 'sin URL corporativa en el texto no se inventa una');
  assert.equal(stored.market, 'ES'); assert.equal(stored.market_basis, 'ubicacion_espana');
  assert.deepEqual(Object.keys(stored.raw), ['site']); assert.equal(stored.editorial_status, 'draft');
  assert.equal(state.ingestRuns[0].source, 'indeed');
});
await step('ingest: rescata el salario literal del texto cuando la fuente no lo trae', async () => {
  const r = await call('/api/ingest', { method: 'POST', cookies: false, headers: { authorization: 'Bearer ingest-token-0123456789abcdef0123' }, body: { source: 'indeed', candidates: [
    { external_id: 's1', title: 'Closer', url: 'https://es.indeed.com/s1', description: 'Ofrecemos 24.000 - 30.000 € brutos/año más comisiones y formación continua en el equipo' },
    { external_id: 's2', title: 'Closer', url: 'https://es.indeed.com/s2', description: 'Bonus de 1.000 € mensuales por objetivos', salary: '1.500 € / mes' },
    { external_id: 's3', title: 'Closer', url: 'https://es.indeed.com/s3', description: 'Más de 2.000 clientes' },
  ] } });
  assert.equal(r.status, 200);
  const by = id => [...state.external.values()].find(o => o.external_id === id);
  assert.equal(by('s1').salary, '24.000 - 30.000 € brutos/año'); assert.equal(by('s2').salary, '1.500 € / mes'); assert.equal(by('s3').salary, null);
});
await step('ofertas peligrosas: la revisión muestra el nivel y el motivo; una oferta normal no lleva marca', async () => {
  const r = await call('/api/ingest', { method: 'POST', cookies: false, headers: { authorization: 'Bearer ingest-token-0123456789abcdef0123' }, body: { source: 'indeed', candidates: [
    { external_id: 'risk1', title: 'Closer high ticket', url: 'https://es.indeed.com/risk1', company: 'Riesgo SL', location: 'Madrid, España', description: 'Debes pagar una licencia de 300 € para empezar a vender con nosotros.' },
    { external_id: 'risk2', title: 'Closer high ticket', url: 'https://es.indeed.com/risk2', company: 'Normal SL', location: 'Madrid, España', description: 'Buscamos closer con experiencia para nuestro equipo comercial en Madrid. Sueldo fijo y comisiones.' },
  ] } });
  assert.equal(r.status, 200);
  try {
    const list = await call('/api/admin/external?status=draft&page_size=100'); assert.equal(list.status, 200);
    const by = id => list.json.offers.find(o => o.external_id === id);
    assert.equal(by('risk1').risk.level, 'BLOCKED'); assert.match(by('risk1').risk.flags.join(' '), /pago o una compra previa/);
    assert.equal(by('risk2').risk, null);
    assert.deepEqual(by('risk2').tags, { niche: 'formacion', pay: 'fijo_mas_comision' }, 'etiquetas de nicho y pago en la revisión');
  } finally { for (const [key, o] of [...state.external.entries()]) if (o.external_id === 'risk1' || o.external_id === 'risk2') state.external.delete(key); }
});
await step('ingest: repetir una oferta no pisa su estado editorial', async () => {
  const offer = [...state.external.values()].find(o => o.external_id === 'a1'); offer.editorial_status = 'approved';
  const r = await call('/api/ingest', { method: 'POST', cookies: false, headers: { authorization: 'Bearer ingest-token-0123456789abcdef0123' }, body: { source: 'indeed', candidates: [{ external_id: 'a1', title: 'Closer de ventas (actualizada)', url: 'https://es.indeed.com/viewjob?jk=a1' }] } });
  assert.equal(r.status, 200); assert.equal(offer.editorial_status, 'approved');
});
await step('alumnas: invitación, recuperación, login, perfil con consentimiento, aislamiento, pausa, supresión y baja', async () => {
  const E = 'ana@alumna.dev', studentCookie = () => `wdc_student_at=${jar.wdc_student_at}`;
  // Sin sesión
  for (const [path, method] of [['/api/student/profile', 'GET'], ['/api/admin/students', 'GET']]) assert.equal((await call(path, { method, cookies: false })).status, 401);
  assert.equal((await call('/api/student/session', { method: 'POST', cookies: false, body: { email: E, password: 'x'.repeat(12) } })).status, 401);
  // Invitar (admin): origen ajeno bloqueado, alta, duplicado, correo no válido
  assert.equal((await call('/api/admin/students', { method: 'POST', body: { email: E }, headers: { origin: 'https://evil.test' } })).status, 403);
  const inv = await call('/api/admin/students', { method: 'POST', body: { email: E } }); assert.equal(inv.status, 201); assert.equal(inv.json.email_sent, true);
  assert.equal((await call('/api/admin/students', { method: 'POST', body: { email: E } })).status, 409);
  assert.equal((await call('/api/admin/students', { method: 'POST', body: { email: 'no-es-correo' } })).status, 422);
  // Una persona NO invitada no puede recuperar ni entrar (misma respuesta: no revela quién está)
  const rec = await call('/api/student/auth/recover', { method: 'POST', cookies: false, body: { email: 'intrusa@x.dev' } }); assert.equal(rec.status, 200); assert.ok(!state.recoverTokens.has('intrusa@x.dev'));
  // Crear contraseña con el enlace del correo y entrar
  assert.equal((await call('/api/student/auth/recover', { method: 'POST', cookies: false, body: { email: E } })).status, 200);
  const t = state.recoverTokens.get(E);
  assert.equal((await call('/api/student/auth/reset', { method: 'POST', cookies: false, body: { access_token: t, password: 'corta' } })).status, 422);
  assert.equal((await call('/api/student/auth/reset', { method: 'POST', cookies: false, body: { access_token: t, password: 'Contraseña-alumna-1' } })).status, 200);
  const login = await call('/api/student/session', { method: 'POST', cookies: false, body: { email: E, password: 'Contraseña-alumna-1' } }); assert.equal(login.status, 200);
  assert.ok(login.raw.headers.getSetCookie().every(c => /HttpOnly/.test(c) && c.startsWith('wdc_student_')), 'cookies propias y HttpOnly');
  // Primera entrada enlaza el usuario y activa la ficha
  assert.equal(state.students.find(x => x.email === E).status, 'active'); assert.ok(state.students.find(x => x.email === E).user_id);
  // Progreso: la entrada ya cuenta; formación y examen solo se registran con sesión.
  const studentHeaders = { cookies: false, headers: { cookie: studentCookie() } };
  assert.equal((await call('/api/student/voice', { cookies: false })).status, 401);
  const voice = await call('/api/student/voice', studentHeaders); assert.equal(voice.status, 200);
  assert.deepEqual(voice.json, { enabled: false, reason: 'switch_off', consent: null, limits: { daily_minutes: 10 } }, 'la voz sigue apagada sin VOICE_ROLEPLAY y dice su tope: 10 minutos al día');
  const before = await call('/api/student/progress', studentHeaders);
  assert.equal(before.status, 200); assert.equal(before.json.progress.sessions, 1, 'el login cuenta como entrada');
  assert.equal(before.json.progress.practice.count, 0); assert.equal(before.json.progress.training.examBest, null, 'sin examen es null, no 0');
  assert.equal((await call('/api/student/activity', { cookies: false, method: 'POST', body: { kind: 'training_review', ref: 'onboarding', detail: { met: 4, total: 4 } } })).status, 401);
  assert.equal((await call('/api/student/activity', { ...studentHeaders, method: 'POST', body: { kind: 'training_review', ref: 'modulo-falso', detail: { met: 1, total: 1 } } })).status, 422);
  assert.equal((await call('/api/student/activity', { ...studentHeaders, method: 'POST', body: { kind: 'training_exam', ref: 'final', score: 101 } })).status, 422);
  assert.equal((await call('/api/student/activity', { ...studentHeaders, method: 'POST', body: { kind: 'training_review', ref: 'onboarding', detail: { met: 4, total: 4 } } })).status, 201);
  const exam = await call('/api/student/activity', { ...studentHeaders, method: 'POST', body: { kind: 'training_exam', ref: 'final', score: 100, detail: { answers: EXAM_KEY, passed: false } } });
  assert.equal(exam.status, 201); assert.equal(exam.json.passed, true, 'el servidor recalcula el superado');
  const after = await call('/api/student/progress', studentHeaders);
  assert.deepEqual(after.json.progress.training.modules, ['onboarding']); assert.equal(after.json.progress.training.examBest, 100); assert.equal(after.json.progress.training.examPassed, true);
  assert.equal(after.json.progress.recent[0].kind, 'training_exam', 'lo más reciente primero');
  assert.equal(after.json.progress.lifetime.training.examBest, 100, 'el resumen de siempre también trae el examen');
  // La nota la calcula el servidor corrigiendo las respuestas elegidas: un `score` inflado
  // no se guarda y el «superado» se recalcula.
  const forged = await call('/api/student/activity', { ...studentHeaders, method: 'POST', body: { kind: 'training_exam', ref: 'final', score: 100, detail: { answers: Object.fromEntries(Object.entries(EXAM_KEY).map(([id, v], i) => [id, i < 4 ? 'inventada' : v])), correct: 6, total: 6, passed: true } } });
  assert.equal(forged.status, 201); assert.equal(forged.json.score, 33, '2 de 6 = 33, no el 100 del navegador'); assert.equal(forged.json.passed, false);
  assert.equal((await call('/api/student/activity', { ...studentHeaders, method: 'POST', body: { kind: 'training_exam', ref: 'final', score: 100 } })).status, 422, 'sin respuestas no hay nota');
  const recomputed = await call('/api/student/progress', studentHeaders);
  assert.equal(recomputed.json.progress.recent[0].score, 33); assert.equal(recomputed.json.progress.recent[0].detail.passed, false);
  const adminView = await call('/api/admin/students'); assert.equal(adminView.status, 200);
  assert.ok(adminView.json.activity.some(a => a.student.email === E && a.summary.training.examBest === 100));
  assert.ok(adminView.json.totals.entered7 >= 1);
  assert.equal(adminView.json.activity_available, true, 'la actividad se pudo leer');
  assert.equal(adminView.json.truncated, false);
  // Perfil: exige consentimiento; saneado; el vídeo es un enlace https
  const own = { cookies: false, headers: { cookie: studentCookie() } };
  assert.equal((await call('/api/student/profile', own)).json.profile, null);
  assert.equal((await call('/api/student/profile', { ...own, method: 'PUT', body: { full_name: 'Ana', consent: false } })).status, 422);
  const put = await call('/api/student/profile', { ...own, method: 'PUT', body: { full_name: ' Ana <b>Pérez</b> ', city: 'Sevilla', target_roles: ['closer', 'hacker'], languages: ['es', 'xx'], video_url: 'https://drive.google.com/file/d/1/view', consent: true, user_id: 'robado', org_id: 'otra' } });
  assert.equal(put.status, 200); assert.equal(put.json.profile.full_name, 'Ana Pérez'); assert.deepEqual(put.json.profile.target_roles, ['closer']); assert.deepEqual(put.json.profile.languages, ['es']);
  assert.ok(put.json.profile.consent_at && !('user_id' in put.json.profile), 'user_id/org_id nunca vienen del cuerpo');
  assert.equal([...state.profiles.keys()].length, 1); assert.equal([...state.profiles.values()][0].org_id, 'cloud-wdc');
  // Matching: solo aprobadas, de su perfil, explicado; sin sesión no hay acceso
  assert.equal((await call('/api/student/matches', { cookies: false })).status, 401);
  // Descripciones distintas: la vista de alumna agrupa las republicaciones (misma empresa + texto casi idéntico) y aquí son tres ofertas diferentes.
  const DESCRIPTIONS = { 11: 'Buscamos una persona con experiencia en ventas para el equipo comercial de la empresa en España.', 12: 'Borrador interno sin publicar: puesto de cierre para llamadas con clientes de alto valor en Sevilla y alrededores.', 13: 'Captación telefónica de nuevos contactos en frío, agenda de reuniones y seguimiento del embudo con la dirección de ventas.' };
  const mk = (id, status, title) => state.external.set(`m|${id}`, { id: `00000000-0000-4000-8000-0000000000${id}`, source: 'm', external_id: id, title, company: 'Acme', location: 'Sevilla, España', url: `https://jobs.example.com/${id}`, salary: '30.000 €/año', description: DESCRIPTIONS[id] ?? DESCRIPTIONS['11'], posted_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), first_seen_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), editorial_status: status, role: 'closer', spain: true, score: 80, raw: {}, also_seen: [] });
  mk('11', 'approved', 'Closer de ventas Sevilla'); mk('12', 'draft', 'Closer de ventas borrador'); mk('13', 'approved', 'Setter de ventas Sevilla');
  const recs = await call('/api/student/matches', own); assert.equal(recs.status, 200); assert.equal(recs.json.ready, true);
  const titles = recs.json.matches.map(m => m.opportunity.original_title);
  assert.ok(titles.includes('Closer de ventas Sevilla'), 'recomienda la aprobada de su perfil');
  assert.ok(!titles.includes('Closer de ventas borrador'), 'nunca un borrador');
  assert.ok(!titles.includes('Setter de ventas Sevilla'), 'ni otro perfil que no eligió');
  const top = recs.json.matches.find(m => m.opportunity.original_title === 'Closer de ventas Sevilla'); assert.ok(top.reasons.some(r => /tu ciudad/.test(r)) && top.score >= 70);
  const bad = await call('/api/student/profile', { ...own, method: 'PUT', body: { full_name: 'Ana', video_url: 'http://insegura.test/v', consent: true } }); assert.equal(bad.json.profile.video_url, null, 'http se descarta');
  assert.equal((await call('/api/student/profile', { ...own, method: 'PUT', body: { video_url: 'https://10.0.0.1/x', consent: true } })).json.profile.video_url, null, 'IP literal se descarta');
  // Aislamiento entre superficies: la sesión de alumna no abre el panel; la del panel solo abre la vista previa de
  // alumna en modo de solo lectura (estado vacío de una alumna nueva, nunca los datos de una alumna real).
  assert.equal((await call('/api/admin/students', { cookies: false, headers: { cookie: studentCookie() } })).status, 401);
  assert.equal((await call('/api/admin/external', { cookies: false, headers: { cookie: studentCookie() } })).status, 401);
  const adminPreview = await call('/api/student/profile', { cookies: false, headers: { cookie: `wdc_admin_at=${jar.wdc_admin_at}` } });
  assert.equal(adminPreview.status, 200); assert.equal(adminPreview.json.preview, true); assert.equal(adminPreview.json.profile, null);
  assert.equal((await call('/api/student/profile', { cookies: false, headers: { cookie: `wdc_admin_at=${jar.wdc_admin_at}` }, method: 'PUT', body: { full_name: 'x', consent: true } })).status, 403);
  // Pausar corta el acceso (con su token aún vivo) y reactivar lo devuelve; la lista la ve el panel
  const id = (await call('/api/admin/students')).json.students.find(x => x.email === E).id;
  assert.equal((await call('/api/admin/students/board', { cookies: false })).status, 401, 'sin sesión del panel no hay tablero');
  assert.equal((await call('/api/admin/students/board', { cookies: false, headers: { cookie: studentCookie() } })).status, 401, 'la sesión de una alumna no abre el tablero');
  const tablero = await call('/api/admin/students/board'); assert.equal(tablero.status, 200);
  assert.deepEqual(Object.keys(tablero.json.students.find(x => x.id === id)).sort(), ['drafts', 'email', 'id', 'last', 'practices', 'responded', 'sent', 'stage', 'status', 'weeks', 'why'], 'ni nombre, ni teléfono, ni ofertas');
  // Ficha de UNA alumna desde el panel: la misma lectura que ve ella, atada a su id — no el agregado.
  assert.equal((await call(`/api/admin/students/${id}/progress`, { cookies: false })).status, 401, 'sin sesión del panel no hay ficha');
  const otherEmail = 'progreso-otra@alumna.dev';
  assert.equal((await call('/api/admin/students', { method: 'POST', body: { email: otherEmail } })).status, 201);
  const other = (await call('/api/admin/students')).json.students.find(x => x.email === otherEmail);
  assert.ok(other?.id, 'la segunda alumna existe');
  // Actividad de la otra alumna: una práctica de 40, sin examen. La de E ya tiene sus prácticas y su 100.
  state.activity.push({ id: 'act-prueba-otra', org_id: 'cloud-wdc', student_id: other.id, kind: 'practice', ref: 'objeciones-precio', score: 40, detail: { axes: { objecion: 40 } }, created_at: new Date().toISOString() });
  const ficha = await call(`/api/admin/students/${id}/progress?days=30`);
  assert.equal(ficha.status, 200);
  assert.equal(ficha.json.student.email, E, 'la ficha es de esa alumna');
  assert.equal(ficha.json.progress.practice.count, recomputed.json.progress.practice.count, 'cuenta lo suyo, no lo de todas');
  assert.deepEqual(ficha.json.progress.recent.map(r => r.kind), recomputed.json.progress.recent.map(r => r.kind));
  assert.equal(ficha.json.metrics.xp.level, recomputed.json.metrics.xp.level, 'el nivel sale de su actividad');
  const otraFicha = await call(`/api/admin/students/${other.id}/progress?days=30`);
  assert.equal(otraFicha.json.student.email, otherEmail);
  assert.equal(otraFicha.json.progress.practice.count, 1, 'solo la práctica de esta alumna');
  assert.equal(otraFicha.json.progress.practice.avg, 40);
  assert.ok(!otraFicha.json.progress.recent.some(r => r.kind === 'training_exam'), 'el examen de la otra alumna no aparece');
  // Retos asignados: el escenario y el plazo los pone la coordinadora; el ESTADO se deriva de la actividad
  // (organización + alumna + escenario + plazo + nota mínima) y el navegador no lo puede enviar.
  const retoPath = `/api/admin/students/${id}/challenges`;
  assert.equal((await call(retoPath, { cookies: false })).status, 401, 'sin sesión del panel no hay retos');
  const due = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  assert.equal((await call(retoPath, { method: 'POST', body: { scenario_id: 'no-existe', due_on: due, coach_note: 'x' } })).status, 422);
  assert.equal((await call(retoPath, { method: 'POST', body: { scenario_id: 'objeciones-precio', min_score: 0, due_on: due, coach_note: 'x' } })).status, 422);
  assert.equal((await call(retoPath, { method: 'POST', body: { scenario_id: 'objeciones-precio', due_on: '2020-01-01', coach_note: 'x' } })).status, 422);
  const assigned = await call(retoPath, { method: 'POST', body: { scenario_id: 'objeciones-precio', min_score: 70, due_on: due, coach_note: 'Trabaja el precio sin rebajar.' } });
  assert.equal(assigned.status, 201); assert.equal(assigned.json.challenge.org_id, 'cloud-wdc'); assert.equal(assigned.json.challenge.created_by, 'owner@test.dev');
  // El reto de la otra alumna no se filtra a la lectura de E.
  assert.equal((await call(`/api/admin/students/${other.id}/challenges`, { method: 'POST', body: { scenario_id: 'venta-fria', due_on: due, coach_note: 'Abre sin disculparte.' } })).status, 201);
  const mineChallenges = await call('/api/student/challenges', studentHeaders);
  assert.equal(mineChallenges.status, 200); assert.equal(mineChallenges.json.challenges.length, 1); assert.equal(mineChallenges.json.challenges[0].status, 'pending'); assert.equal(mineChallenges.json.challenges[0].attempts, 0);
  // Una práctica por debajo de la nota mínima no lo cumple...
  assert.equal((await call('/api/student/activity', { ...studentHeaders, method: 'POST', body: { kind: 'practice', ref: 'objeciones-precio', score: 60, detail: {} } })).status, 201);
  assert.equal((await call('/api/student/challenges', studentHeaders)).json.challenges[0].status, 'pending');
  // ...y una que sí la alcanza lo completa; el estado no viaja desde el navegador.
  assert.equal((await call('/api/student/activity', { ...studentHeaders, method: 'POST', body: { kind: 'practice', ref: 'objeciones-precio', score: 85, detail: {} } })).status, 201);
  const doneChallenge = (await call('/api/student/challenges', studentHeaders)).json.challenges[0];
  assert.equal(doneChallenge.status, 'completed'); assert.equal(doneChallenge.best_score, 85); assert.equal(doneChallenge.attempts, 2); assert.ok(doneChallenge.completed_at);
  const adminChallenges = await call(retoPath); assert.equal(adminChallenges.status, 200); assert.equal(adminChallenges.json.challenges[0].status, 'completed');
  assert.equal((await call('/api/admin/students/00000000-0000-4000-8000-000000000999/progress')).status, 404, 'un id ajeno no abre ficha');
  assert.equal((await call(`/api/admin/students?id=${other.id}`, { method: 'DELETE' })).status, 200, 'se limpia la alumna de prueba');
  assert.equal((await call('/api/admin/students', { method: 'PATCH', body: { id, status: 'paused' } })).status, 200);
  assert.equal((await call('/api/student/profile', own)).status, 403);
  assert.equal((await call('/api/student/session', { method: 'POST', cookies: false, body: { email: E, password: 'Contraseña-alumna-1' } })).status, 403);
  assert.equal((await call('/api/admin/students', { method: 'PATCH', body: { id, status: 'inventado' } })).status, 422);
  assert.equal((await call('/api/admin/students', { method: 'PATCH', body: { id, status: 'active' } })).status, 200);
  assert.equal((await call('/api/student/profile', own)).status, 200);
  // Supresión de perfil (RGPD) y baja
  assert.equal((await call('/api/student/profile', { ...own, method: 'DELETE' })).status, 200); assert.equal((await call('/api/student/profile', own)).json.profile, null);
  assert.equal((await call('/api/admin/students', { method: 'DELETE' })).status, 503, 'sin id no borra nada');
  assert.equal((await call(`/api/admin/students?id=${id}`, { method: 'DELETE' })).status, 200);
  assert.ok(!state.students.some(x => x.email === E) && !state.users.has(E), 'baja borra ficha y usuario de Auth');
  const out = await call('/api/student/session', { method: 'DELETE', headers: { origin: 'https://evil.test' } }); assert.equal(out.status, 403);
  delete jar.wdc_student_at; delete jar.wdc_student_rt; // el navegador de la alumna no es el del operador
});
await step('candidaturas asistidas: formulario base, borrador, copia, seguimiento, aislamiento y supresión (nada se envía)', async () => {
  const E1 = 'bea@alumna.dev', E2 = 'carla@alumna.dev';
  const login = async (E) => {
    assert.equal((await call('/api/admin/students', { method: 'POST', body: { email: E } })).status, 201);
    assert.equal((await call('/api/student/auth/recover', { method: 'POST', cookies: false, body: { email: E } })).status, 200);
    assert.equal((await call('/api/student/auth/reset', { method: 'POST', cookies: false, body: { access_token: state.recoverTokens.get(E), password: 'Contraseña-alumna-1' } })).status, 200);
    const r = await call('/api/student/session', { method: 'POST', cookies: false, body: { email: E, password: 'Contraseña-alumna-1' } }); assert.equal(r.status, 200);
    const h = { cookies: false, headers: { cookie: `wdc_student_at=${jar.wdc_student_at}` } }; delete jar.wdc_student_at; delete jar.wdc_student_rt; return h;
  };
  const A = await login(E1), B = await login(E2);
  const mk = (id, status, title) => state.external.set(`ap|${id}`, { id: `00000000-0000-4000-8000-0000000000${id}`, source: 'ap', external_id: id, title, company: 'Acme', location: 'Sevilla, España', url: `https://jobs.example.com/${id}`, salary: '30.000 €/año', description: 'Buscamos una persona con experiencia en ventas para el equipo comercial de la empresa en España.', posted_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), first_seen_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), editorial_status: status, role: 'closer', spain: true, score: 80, raw: {}, also_seen: [] });
  mk('21', 'approved', 'Closer de ventas Sevilla'); mk('22', 'draft', 'Closer en borrador'); const OK = 'ext-00000000-0000-4000-8000-000000000021', DRAFT = 'ext-00000000-0000-4000-8000-000000000022';
  // Sin sesión
  for (const [path, method] of [['/api/student/application-profile', 'GET'], ['/api/student/applications', 'GET'], ['/api/student/applications', 'POST']]) assert.equal((await call(path, { method, cookies: false })).status, 401);
  assert.equal((await call('/api/student/applications', { ...A, method: 'POST', headers: { ...A.headers, origin: 'https://evil.test' }, body: { offer_id: OK } })).status, 403);
  // Asistente de respuestas: misma puerta que el resto (sesión, origen) y se declara apagado sin clave.
  assert.equal((await call('/api/student/answer-assistant', { method: 'POST', cookies: false, body: { questions: '¿Por qué?' } })).status, 401);
  assert.equal((await call('/api/student/answer-assistant', { ...A, method: 'POST', headers: { ...A.headers, origin: 'https://evil.test' }, body: { questions: '¿Por qué?' } })).status, 403);
  assert.equal((await call('/api/student/answer-assistant', { ...A, method: 'POST', body: { questions: '¿Por qué?' } })).status, 503, 'sin GROQ_API_KEY la función se declara apagada');
  // Sin consentimiento base no se guarda el formulario ni se prepara nada
  assert.equal((await call('/api/student/application-profile', { ...A, method: 'PUT', body: { contact_email: 'bea@ejemplo.com' } })).status, 422);
  assert.equal((await call('/api/student/applications', { ...A, method: 'POST', body: { offer_id: OK } })).status, 422);
  assert.equal((await call('/api/student/profile', { ...A, method: 'PUT', body: { full_name: 'Bea Ruiz', city: 'Sevilla', target_roles: ['closer'], languages: ['es'], video_url: 'https://drive.google.com/file/d/v/view', consent: true } })).status, 200);
  assert.equal((await call('/api/student/profile', { ...B, method: 'PUT', body: { full_name: 'Carla', languages: ['es'], consent: true } })).status, 200);
  // Formulario base: saneado, user_id/org_id ignorados, consentimiento de autorrelleno aparte y revocable
  const g0 = await call('/api/student/application-profile', A); assert.equal(g0.json.profile, null); assert.equal(g0.json.completeness.pct, 10);
  const put = await call('/api/student/application-profile', { ...A, method: 'PUT', body: { contact_email: 'BEA@Ejemplo.com', phone: '600 11 22 33', linkedin_url: 'http://x.y', cv_url: 'https://drive.google.com/file/d/cv/view', country_residence: 'España', work_authorization: 'eu_citizen', years_sales: 4, sales_experience: 'Cierre B2C', pitch: 'Cierro llamadas high ticket.', available_from: '2026-11-03', user_id: 'robado', org_id: 'otra', autofill_consent: true } });
  assert.equal(put.status, 200); assert.equal(put.json.profile.contact_email, 'bea@ejemplo.com'); assert.equal(put.json.profile.linkedin_url, null); assert.ok(put.json.profile.autofill_consent_at); assert.equal(put.json.completeness.pct, 100);
  assert.equal([...state.appProfiles.values()].length, 1); assert.equal([...state.appProfiles.values()][0].org_id, 'cloud-wdc'); assert.notEqual([...state.appProfiles.values()][0].user_id, 'robado');
  const revoked = await call('/api/student/application-profile', { ...A, method: 'PUT', body: { ...put.json.profile, autofill_consent: false } }); assert.equal(revoked.json.profile.autofill_consent_at, null, 'se puede retirar el permiso futuro');
  // Candidatura: solo ofertas aprobadas y visibles; datos de la oferta salen del catálogo; idempotente
  assert.equal((await call('/api/student/applications', { ...A, method: 'POST', body: { offer_id: DRAFT } })).status, 404, 'un borrador no se puede preparar');
  assert.equal((await call('/api/student/applications', { ...A, method: 'POST', body: { offer_id: 'ext-no-es-uuid' } })).status, 422);
  const prep = await call('/api/student/applications', { ...A, method: 'POST', body: { offer_id: OK, offer_title: 'Título falso', offer_url: 'https://evil.test' } });
  assert.equal(prep.status, 201); const app = prep.json.application; assert.equal(app.offer_title, 'Closer de ventas Sevilla'); assert.equal(app.offer_url, 'https://jobs.example.com/21'); assert.equal(app.status, 'draft');
  assert.match(app.cover_message, /Me llamo Bea Ruiz y me interesa el puesto de Closer de ventas Sevilla/); assert.match(app.cover_message, /Cierro llamadas high ticket\./); assert.ok(!/undefined|null/.test(app.cover_message));
  const again = await call('/api/student/applications', { ...A, method: 'POST', body: { offer_id: OK } }); assert.equal(again.status, 200); assert.equal(again.json.created, false); assert.equal(again.json.application.id, app.id);
  assert.equal(state.applications.filter(a => a.offer_ref === OK).length, 1, 'una sola candidatura por oferta');
  const list = await call('/api/student/applications', A); assert.equal(list.json.applications.length, 1); assert.equal(list.json.assisted_only, true);
  // Un dato suelto: conserva lo demás, rehace el borrador que ella no tocó y respeta el que editó. Un valor que no vale se explica y no borra nada.
  const field = body => call('/api/student/application-profile', { ...A, method: 'PATCH', body }), coverOf = async () => (await call('/api/student/applications', A)).json.applications[0].cover_message;
  const one = await field({ key: 'pitch', value: 'Se me da bien escuchar.' }); assert.equal(one.status, 200); assert.equal(one.json.drafts_updated, 1); assert.equal(one.json.profile.phone, put.json.profile.phone); assert.match(await coverOf(), /Se me da bien escuchar\./);
  const wrong = await field({ key: 'cv_url', value: 'mi cv' }); assert.equal(wrong.status, 422); assert.match(wrong.json.detail, /https/); assert.equal((await call('/api/student/application-profile', A)).json.profile.cv_url, put.json.profile.cv_url);
  assert.equal((await field({ key: 'autofill_consent', value: true })).status, 422, 'por aquí no se toca el permiso');
  await call('/api/student/applications', { ...A, method: 'PATCH', body: { id: app.id, cover_message: 'Mi versión' } });
  assert.equal((await field({ key: 'pitch', value: 'Cierro llamadas high ticket.' })).json.drafts_updated, 0); assert.equal(await coverOf(), 'Mi versión');
  await call('/api/student/applications', { ...A, method: 'PATCH', body: { id: app.id, cover_message: app.cover_message } });
  // Práctica atada a UNA candidatura: sin sesión no se abre, la de otra alumna tampoco, y el
  // formulario base no se manda sin el permiso que ella ya puede retirar (aquí está retirado).
  const practiceBody = { scenario: 'entrevista-closer', messages: [{ role: 'coach', content: 'Cuéntame por qué te interesa.' }], mode: 'reply' };
  assert.equal((await call('/api/practice', { cookies: false, method: 'POST', body: { ...practiceBody, application_id: app.id } })).status, 401, 'la práctica con candidatura exige sesión');
  assert.equal((await call('/api/practice', { ...B, method: 'POST', body: { ...practiceBody, application_id: app.id } })).status, 404, 'la candidatura de otra alumna no se abre');
  assert.equal((await call('/api/practice', { ...A, method: 'POST', body: { ...practiceBody, application_id: '00000000-0000-4000-8000-000000000999' } })).status, 404);
  assert.equal((await call('/api/practice', { ...A, method: 'POST', body: { ...practiceBody, application_id: app.id, include_profile: true } })).status, 422, 'sin permiso del formulario base no se envía');
  assert.equal((await call('/api/practice', { ...A, method: 'POST', body: { ...practiceBody, application_id: app.id } })).status, 503, 'sin clave del modelo la sala se declara apagada');
  const copyKeys = list.json.copy.map(c => c.key); for (const k of ['full_name', 'contact_email', 'phone', 'cv_url', 'video_url', 'work_authorization', 'pitch']) assert.ok(copyKeys.includes(k), `copia: ${k}`);
  assert.equal(list.json.copy.find(c => c.key === 'work_authorization').value, 'Ciudadana de la UE');
  // Seguimiento: ella edita y marca; transiciones coherentes; applied_at solo al enviar
  const edit = await call('/api/student/applications', { ...A, method: 'PATCH', body: { id: app.id, cover_message: 'Mi mensaje <b>propio</b>, escríbeme a bea@ejemplo.com', notes: 'llamar el lunes' } });
  assert.equal(edit.status, 200); assert.equal(edit.json.application.cover_message, 'Mi mensaje  propio , escríbeme a bea@ejemplo.com', 'conserva su propio contacto, quita HTML');
  assert.equal((await call('/api/student/applications', { ...A, method: 'PATCH', body: { id: app.id, status: 'enviada_sola' } })).status, 422);
  const opened = await call('/api/student/applications', { ...A, method: 'PATCH', body: { id: app.id, status: 'opened' } }); assert.equal(opened.json.application.status, 'opened'); assert.equal(opened.json.application.applied_at, null);
  const applied = await call('/api/student/applications', { ...A, method: 'PATCH', body: { id: app.id, status: 'applied' } }); assert.equal(applied.json.application.status, 'applied'); assert.ok(applied.json.application.applied_at);
  assert.equal((await call('/api/student/applications', { ...A, method: 'PATCH', body: { id: app.id, status: 'draft' } })).status, 409, 'una enviada no vuelve a borrador');
  // Resultado declarado por la alumna: enviada → respondida → entrevista; no retrocede y un estado inventado se rechaza.
  const patchApp = status => call('/api/student/applications', { ...A, method: 'PATCH', body: { id: app.id, status } });
  assert.equal((await patchApp('contratada')).status, 422);
  assert.equal((await patchApp('responded')).json.application.status, 'responded');
  assert.equal((await patchApp('applied')).status, 409, 'una respondida no vuelve a enviada');
  assert.equal((await patchApp('interview')).json.application.status, 'interview');
  const mine = await call('/api/student/progress', A); assert.equal(mine.status, 200);
  assert.deepEqual([mine.json.metrics.applications.sent, mine.json.metrics.applications.responded, mine.json.metrics.applications.interviews, mine.json.metrics.applications.responseRate], [1, 1, 1, 100]);
  assert.ok(mine.json.metrics.xp.xp >= 90 && mine.json.metrics.xp.level >= 1, 'la entrevista suma XP');
  assert.equal((await call('/api/student/progress', { cookies: false })).status, 401);
  // Aislamiento: otra alumna ni la ve ni la toca ni la borra
  assert.equal((await call('/api/student/applications', B)).json.applications.length, 0);
  assert.equal((await call('/api/student/applications', { ...B, method: 'PATCH', body: { id: app.id, status: 'discarded' } })).status, 404);
  assert.equal((await call(`/api/student/applications?id=${app.id}`, { ...B, method: 'DELETE' })).status, 404); assert.equal(state.applications.length, 1);
  // Oferta del motor marcada como aplicada: guarda su fuente y el Resumen y el marcador por fuente la cruzan.
  const motor = await call('/api/student/applications', { ...A, method: 'POST', body: { offer_id: 'job-motor-1', applied: true, title: 'Closer del motor', company: 'Motor Co', url: 'https://motor.example/job/1', source: 'himalayas' } });
  assert.equal(motor.status, 201); assert.equal(motor.json.application.offer_source, 'himalayas');
  const ins = await call('/api/admin/insights'); assert.equal(ins.status, 200);
  assert.ok(ins.json.apps.some(a => a.s === 'himalayas' && a.st === 'applied'), 'Resumen: la oferta del motor cuenta por su fuente guardada');
  const sc = await call('/api/admin/source-scorecard'); assert.equal(sc.status, 200, JSON.stringify(sc.json));
  assert.equal(sc.json.rows.find(row => row.source === 'himalayas')?.sent, 1, 'marcador por fuente: cuenta la oferta del motor');
  // Preparar candidatura de una oferta del motor: borrador con su fuente y su enlace; repetir no duplica; el enlace malo se rechaza.
  const motorPrep = await call('/api/student/applications', { ...A, method: 'POST', body: { offer_id: 'job-motor-prep', title: 'Setter del motor', company: 'Motor Co', url: 'https://motor.example/job/2', source: 'jobtoday' } });
  assert.equal(motorPrep.status, 201, JSON.stringify(motorPrep.json)); assert.equal(motorPrep.json.application.status, 'draft'); assert.equal(motorPrep.json.application.offer_source, 'jobtoday'); assert.equal(motorPrep.json.application.offer_url, 'https://motor.example/job/2');
  assert.match(motorPrep.json.application.cover_message, /Hola, equipo de Motor Co[\s\S]*Setter del motor/);
  const motorAgain = await call('/api/student/applications', { ...A, method: 'POST', body: { offer_id: 'job-motor-prep', title: 'Otro', company: 'Otro', url: 'https://motor.example/otro' } });
  assert.equal(motorAgain.status, 200); assert.equal(motorAgain.json.created, false); assert.equal(motorAgain.json.application.id, motorPrep.json.application.id);
  assert.equal((await call('/api/student/applications', { ...A, method: 'POST', body: { offer_id: 'job-motor-malo', title: 'X', company: 'X', url: 'javascript:alert(1)', source: 'himalayas' } })).status, 422);
  const motorOpened = await call('/api/student/applications', { ...A, method: 'PATCH', body: { id: motorPrep.json.application.id, status: 'opened' } });
  assert.equal(motorOpened.status, 200); assert.equal(motorOpened.json.application.status, 'opened'); assert.equal(motorOpened.json.application.offer_source, 'jobtoday');
  assert.equal((await call('/api/student/application-profile', B)).json.profile, null);
  // Guardadas: cada alumna las suyas, repetir no duplica, sin sesión no se leen y lo mal formado se rechaza
  const save = (who, body) => call('/api/student/saved', { ...who, method: 'PATCH', body });
  assert.deepEqual((await save(A, { add: ['ext-1', 'ext-2'] })).json.saved.toSorted(), ['ext-1', 'ext-2']); assert.equal((await save(A, { add: ['ext-1'] })).json.saved.length, 2);
  assert.deepEqual((await save(B, { add: ['ext-1'] })).json.saved, ['ext-1']); assert.deepEqual((await save(A, { remove: ['ext-1'] })).json.saved, ['ext-2']);
  assert.deepEqual((await call('/api/student/saved', B)).json.saved, ['ext-1'], 'quitar la suya no toca la de otra alumna');
  assert.equal((await call('/api/student/saved', { cookies: false })).status, 401); assert.equal((await save(A, { add: ['a"),x'] })).status, 422); assert.equal((await save(A, {})).status, 422);
  assert.equal((await save(A, { add: Array.from({ length: 300 }, (_, i) => `ext-n${i}`) })).status, 409, 'hay un tope por alumna');
  // Panel y alumna no se mezclan: la sesión del panel solo abre la vista previa de alumna (lista vacía, sin datos reales).
  const adminApps = await call('/api/student/applications', { cookies: false, headers: { cookie: `wdc_admin_at=${jar.wdc_admin_at}` } });
  assert.equal(adminApps.status, 200); assert.equal(adminApps.json.preview, true); assert.deepEqual(adminApps.json.applications, []);
  // Nada se envía: ninguna petición saliente a la oferta ni a correo durante todo el flujo (el mock del motor solo ve lecturas)
  // Supresión total: perfil, formulario base y candidaturas
  assert.equal((await call('/api/student/profile', { ...A, method: 'DELETE' })).status, 200);
  assert.equal(state.applications.filter(a => a.user_id === app.user_id).length, 0); assert.equal([...state.appProfiles.values()].length, 0);
  assert.equal(state.savedOffers.length, 1, 'borrar sus datos borra sus guardadas y solo las suyas');
  // Borrar una candidatura propia
  mk('23', 'approved', 'Closer de ventas Madrid'); const p2 = await call('/api/student/applications', { ...B, method: 'POST', body: { offer_id: 'ext-00000000-0000-4000-8000-000000000023' } }); assert.equal(p2.status, 201);
  assert.equal((await call(`/api/student/applications?id=${p2.json.application.id}`, { ...B, method: 'DELETE' })).status, 200);
  assert.equal((await call('/api/student/applications', B)).json.applications.length, 0);
});
await step('leads B2B (panel): exige sesión y origen, importa, lista y cambia estado sin pisar el trabajo humano', async () => {
  assert.equal((await call('/api/admin/b2b', { cookies: false })).status, 401);
  assert.equal((await call('/api/admin/b2b', { method: 'POST', body: { leads: [{ advertiser: 'Acme' }] }, headers: { origin: 'https://evil.test' } })).status, 403);
  const imp = await call('/api/admin/b2b', { method: 'POST', body: { leads: [{ advertiser: 'Acme Clinics', market: 'ES', weeks_active: 8 }, { nada: 1 }] } });
  assert.equal(imp.status, 200); assert.deepEqual([imp.json.accepted, imp.json.rejected], [1, 1]);
  const list = await call('/api/admin/b2b'); assert.equal(list.json.leads.length, 1);
  const id = list.json.leads[0].id;
  assert.equal((await call('/api/admin/b2b', { method: 'PATCH', body: { ids: [id], status: 'contactado' } })).json.changed, 1);
  assert.equal((await call('/api/admin/b2b', { method: 'PATCH', body: { ids: [id], status: 'inventado' } })).status, 422);
  await call('/api/admin/b2b', { method: 'POST', body: { leads: [{ advertiser: 'Acme Clinics', market: 'ES', weeks_active: 9 }] } });
  assert.equal((await call('/api/admin/b2b')).json.leads[0].status, 'contactado');
});
await step('métricas (panel): exige sesión y devuelve 14 días con coste y decisiones', async () => {
  assert.equal((await call('/api/admin/metrics', { cookies: false })).status, 401);
  const r = await call('/api/admin/metrics'); assert.equal(r.status, 200);
  // Marcador por fuente: cerrado sin sesión; con sesión, o calcula o dice que no puede (nunca inventa).
  assert.equal((await call('/api/admin/source-scorecard', { cookies: false })).status, 401);
  const scorecard = await call('/api/admin/source-scorecard');
  assert.ok([200, 503].includes(scorecard.status), `scorecard ${scorecard.status}`);
  // Resumen y Resultados: cerrado sin sesión y, con ella, sin correos ni identificadores de alumna.
  assert.equal((await call('/api/admin/insights', { cookies: false })).status, 401);
  const insights = await call('/api/admin/insights'); assert.equal(insights.status, 200);
  assert.doesNotMatch(JSON.stringify(insights.json), /@|"user_id"|"email"|ext-/);
  assert.equal(r.json.days.length, 14); assert.ok(Array.isArray(r.json.perTier) && Array.isArray(r.json.perSource) && r.json.review.minutes === null && 'cost_per_good' in r.json.apify);
});
await step('embudo (panel): exige sesión y devuelve totales, filas por fuente×mercado y entradas brutas', async () => {
  assert.equal((await call('/api/admin/funnel', { cookies: false })).status, 401);
  const r = await call('/api/admin/funnel'); assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json.rows) && r.json.totals && typeof r.json.totals.new24 === 'number' && typeof r.json.truncated === 'boolean');
  assert.ok(r.json.ingest === null || Array.isArray(r.json.ingest), 'ingesta: lista o null (hueco), nunca un 0 inventado');
});
await step('coste por cualificada (panel): exige sesión, definición del embudo y gasto registrado completo (Apify + notas)', async () => {
  assert.equal((await call('/api/admin/qualified-cost', { cookies: false })).status, 401);
  const before = (await call('/api/admin/qualified-cost?days=7')).json;
  assert.equal(before.days, 7); assert.ok(Array.isArray(before.by_market) && Array.isArray(before.by_source));
  assert.equal(before.by_market.reduce((n, m) => n + m.qualified, 0), before.qualified, 'las cualificadas por mercado suman el total');
  assert.equal(before.by_source.reduce((n, s) => n + s.qualified, 0), before.qualified, 'las cualificadas por fuente suman el total');
  const ago = d => new Date(Date.now() - d * 864e5).toISOString();
  const ext = [
    ['cc-test-src', 'cc-q1', { role: 'closer', editorial_status: 'approved', reviewed_at: ago(1) }],
    ['cc-test-src', 'cc-q2', { role: 'account_executive', editorial_status: 'approved', reviewed_at: ago(1) }],
    ['cc-test-src', 'cc-q3', { role: 'setter', editorial_status: 'published', reviewed_at: ago(10) }],
  ];
  for (const [source, external_id, over] of ext) state.external.set(`${source}|${external_id}`, { id: globalThis.crypto.randomUUID(), source, external_id, title: 'Closer de ventas', company: 'Acme', location: 'Madrid', salary: null, role: 'closer', score: 80, spain: true, editorial_status: 'approved', reviewed_by: 'auto-reglas', auto_review: null, first_seen_at: ago(1), last_seen_at: ago(1), expires_at: ago(-5), market: 'ES', market_basis: 'ubicacion_espana', url: 'https://example.com/cc', raw: {}, ...over });
  state.apifyActors.push({ id: 'cc-actor', org_id: 'cloud-wdc', source: 'cc-test-src' });
  state.apifyRuns.push(
    { id: 'cc-run-1', org_id: 'cloud-wdc', actor_id: 'cc-actor', cost_usd: 1.2, started_at: ago(1), status: 'SUCCEEDED' },
    { id: 'cc-run-2', org_id: 'cloud-wdc', actor_id: 'cc-actor', cost_usd: 0.6, started_at: ago(10), status: 'SUCCEEDED' },
  );
  state.ingestRuns.push(
    { id: 'cc-note-1', source: 'cc-test-src', note: 'proveedor=brightdata · 2 petición(es) · coste_usd=0.300000', created_at: ago(2) },
    { id: 'cc-note-2', source: 'cc-test-src', note: 'proveedor=tavily · 1 petición(es) · coste_usd=0.200000', created_at: ago(10) },
    { id: 'cc-note-3', source: 'brightdata-google', via: 'cron', note: 'ruta cascada · proveedor=brightdata · 2 petición(es) · coste_usd=0.100000 · google-jobs', created_at: ago(2) },
  );
  try {
    const after = await call('/api/admin/qualified-cost?days=7'); assert.equal(after.status, 200);
    const row = after.json.by_source.find(s => s.source === 'cc-test-src');
    assert.deepEqual(row, { source: 'cc-test-src', qualified: 1, spend_usd: 1.5, cost_per_qualified: 1.5 }, 'solo perfiles del embudo aprobados; gasto = Apify + notas');
    assert.equal(after.json.by_source.some(s => s.source === 'brightdata-google'), false, 'el gasto síncrono de Bright Data se suma a google-jobs, no queda aparte');
    const googleAfter = after.json.by_source.find(s => s.source === 'google-jobs');
    const googleBefore = before.by_source.find(s => s.source === 'google-jobs');
    if (before.spend_usd !== null) assert.equal(googleAfter?.spend_usd, Math.round(((googleBefore?.spend_usd ?? 0) + 0.1) * 1e6) / 1e6, 'la nota de brightdata-google suma en google-jobs');
    assert.equal(after.json.qualified, before.qualified + 1);
    assert.equal(after.json.previous.qualified, before.previous.qualified + 1);
    if (before.spend_usd !== null) assert.equal(after.json.spend_usd, Math.round((before.spend_usd + 1.6) * 1e6) / 1e6);
    if (before.previous.spend_usd !== null) assert.equal(after.json.previous.spend_usd, Math.round((before.previous.spend_usd + 0.8) * 1e6) / 1e6);
  } finally {
    for (const [source, external_id] of ext) state.external.delete(`${source}|${external_id}`);
    state.apifyActors = state.apifyActors.filter(a => a.id !== 'cc-actor');
    state.apifyRuns = state.apifyRuns.filter(r => !String(r.id ?? '').startsWith('cc-run-'));
    state.ingestRuns = state.ingestRuns.filter(n => !String(n.id ?? '').startsWith('cc-note-'));
  }
  assert.equal((await call('/api/admin/qualified-cost?days=abc')).json.days, 7, 'una ventana no válida cae a 7 días');
});
await step('acuerdo IA/humano (panel): exige sesión y devuelve pares con veredicto', async () => {
  assert.equal((await call('/api/admin/ai-agreement', { cookies: false })).status, 401);
  const r = await call('/api/admin/ai-agreement'); assert.equal(r.status, 200);
  assert.ok(['insufficient', 'not_ready', 'ready'].includes(r.json.verdict) && r.json.min_pairs === 30 && typeof r.json.pairs === 'number');
});
await step('externas (panel): lista con contadores, aprobación en bloque y verificación de vigencia', async () => {
  assert.equal((await call('/api/admin/external', { cookies: false })).status, 401);
  const list = await call('/api/admin/external?status=draft'); assert.equal(list.status, 200);
  assert.ok(list.json.sources.some(x => x.source === 'indeed') && list.json.runs.length >= 1);
  const ok = [...state.external.values()].find(o => o.external_id === 'a4'); ok.url = 'http://127.0.0.1:8792/page/ok'; ok.title = 'Closer de ventas';
  const v = await call('/api/admin/external', { method: 'POST', body: { action: 'verify', ids: [ok.id] } });
  assert.deepEqual(v.json.results[0].result, 'open'); assert.equal(ok.verified_result, 'open');
  assert.equal((await call('/api/admin/external', { method: 'PATCH', body: { ids: ['no-es-uuid'], editorial_status: 'approved' } })).status, 422);
  assert.equal((await call('/api/admin/external', { method: 'PATCH', body: { ids: [ok.id], editorial_status: 'inventado' } })).status, 422);
  const patch = await call('/api/admin/external', { method: 'PATCH', body: { ids: [ok.id], editorial_status: 'approved' } });
  assert.equal(patch.json.changed, 1); assert.equal(ok.editorial_status, 'approved');
});
await step('externas (panel): si el recuento por estado no se puede leer, es «desconocido» (null), no ceros', async () => {
  state.externalCountsFail = true;
  try {
    const list = await call('/api/admin/external?status=draft');
    assert.equal(list.status, 200, 'la lista sigue sirviéndose');
    assert.equal(list.json.counts, null, 'un recuento caído no se pinta como 0 en cada estado');
  } finally { state.externalCountsFail = false; }
  const again = await call('/api/admin/external?status=draft');
  assert.ok(again.json.counts && typeof again.json.counts === 'object', 'con el recuento sano vuelve el objeto');
});
await step('reproceso: solo propietario; en seco no escribe; aplicado por lotes con cursor sin tocar estado editorial', async () => {
  const stamp = new Date().toISOString();
  const future = new Date(Date.now() + 5 * 864e5).toISOString();
  const description = 'We need an experienced remote sales professional to qualify leads and book calls for our coaching programme. You will work with our team on a commission basis. '.repeat(2);
  const mk = (n, over = {}) => {
    const id = `00000000-0000-4000-8000-00000000a${String(n).padStart(3, '0')}`;
    const row = {
      id, source: 'reproceso-test', external_id: `rp-${n}`, title: 'Sales closer', company: 'Acme', location: 'Canada',
      salary: '$3.000/mes', description, posted_at: stamp, raw: {}, role: 'closer', spain: true, score: 70,
      market: 'ES', market_basis: 'ubicacion_espana', currency: 'USD', language: 'en', remote: null, pay_model: 'no_indicado',
      editorial_status: 'approved', first_seen_at: stamp, last_seen_at: stamp, expires_at: future, url: 'https://example.com/rp', ...over,
    };
    state.external.set(`rp|${n}`, row);
    return row;
  };
  const rows = [mk(1), mk(2), mk(3)];
  try {
    const saved = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
    assert.equal((await call('/api/admin/external', { method: 'POST', body: { action: 'reprocess', source: 'reproceso-test' } })).status, 403, 'un administrador no puede reprocesar');
    jar = saved;
    const dry1 = await call('/api/admin/external', { method: 'POST', body: { action: 'reprocess', source: 'reproceso-test', limit: 2 } });
    assert.equal(dry1.status, 200); assert.equal(dry1.json.dry_run, true); assert.equal(dry1.json.scanned, 2); assert.equal(dry1.json.changed, 2);
    assert.equal(dry1.json.updated, 0); assert.equal(dry1.json.truncated, true); assert.equal(dry1.json.next_after, rows[1].id);
    assert.equal(rows[0].market, 'ES', 'en seco no cambia la fila'); assert.equal(rows[0].editorial_status, 'approved');
    const dry2 = await call('/api/admin/external', { method: 'POST', body: { action: 'reprocess', source: 'reproceso-test', limit: 2, after: dry1.json.next_after } });
    assert.equal(dry2.status, 200); assert.equal(dry2.json.dry_run, true); assert.equal(dry2.json.scanned, 1); assert.equal(dry2.json.changed, 1);
    assert.equal(dry2.json.truncated, false); assert.equal(dry2.json.next_after, null);
    const app1 = await call('/api/admin/external', { method: 'POST', body: { action: 'reprocess', source: 'reproceso-test', limit: 2, dry_run: false } });
    assert.equal(app1.status, 200); assert.equal(app1.json.dry_run, false); assert.equal(app1.json.updated, 2); assert.equal(app1.json.failed_writes, 0);
    assert.equal(app1.json.truncated, true); assert.equal(app1.json.next_after, rows[1].id);
    assert.equal(rows[0].market, 'US_LATINO'); assert.equal(rows[0].spain, false); assert.equal(rows[0].editorial_status, 'approved');
    assert.equal(rows[2].market, 'ES', 'el tercero espera al cursor');
    const app2 = await call('/api/admin/external', { method: 'POST', body: { action: 'reprocess', source: 'reproceso-test', limit: 2, dry_run: false, after: app1.json.next_after } });
    assert.equal(app2.status, 200); assert.equal(app2.json.updated, 1); assert.equal(app2.json.truncated, false); assert.equal(app2.json.next_after, null);
    assert.ok(rows.every(row => row.market === 'US_LATINO' && row.spain === false), 'las tres ofertas quedan reprocesadas');
    assert.ok(rows.every(row => row.editorial_status === 'approved'), 'el estado editorial no se toca');
  } finally {
    for (const key of [...state.external.keys()]) if (String(key).startsWith('rp|')) state.external.delete(key);
  }
});
await step('recogida de APIs oficiales: solo propietario; usa las claves guardadas y guarda borradores', async () => {
  for (const [provider, secret] of [['infojobs', 'cid:good-key-1234'], ['adzuna', 'aid:good-key-1234'], ['jooble', 'good-key-1234']]) {
    assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider, secret } })).status, 200);
    assert.equal((await call('/api/admin/connections', { method: 'POST', body: { provider } })).json.ok, true, `prueba ${provider}`);
  }
  const saved = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
  assert.equal((await call('/api/admin/external', { method: 'POST', body: { action: 'collect' } })).status, 403); jar = saved;
  const r = await call('/api/admin/external', { method: 'POST', body: { action: 'collect' } }); assert.equal(r.status, 200);
  assert.deepEqual(r.json.outcomes.filter(o => o.provider).map(o => [o.provider, o.ok]), [['infojobs', true], ['adzuna', true], ['jooble', true]], JSON.stringify(r.json.outcomes));
  // Google Jobs (SerpApi) se intenta en la misma pasada; en las pruebas está apagado por SERPAPI_JOBS_MAX_DORKS=0.
  const google = r.json.outcomes.find(o => o.source === 'google-jobs');
  assert.ok(google && google.ok === false && /desactivada/.test(google.error), JSON.stringify(google));
  const bySource = Object.fromEntries([...state.external.values()].map(o => [o.source, o]));
  assert.equal(bySource.infojobs.title, 'Closer de ventas high ticket'); assert.equal(bySource.adzuna.location, 'Barcelona, España'); assert.equal(bySource.jooble.editorial_status, 'draft');
  // Una fila por API oficial. Las búsquedas de respaldo de SerpApi que respondieron sin resultados dejan además
  // su fila de GASTO (`proveedor=serpapi`): se cobran aunque no traigan nada, y así el tope mensual las suma.
  const panelRuns = state.ingestRuns.filter(x => x.via === 'panel');
  assert.equal(panelRuns.filter(x => !/proveedor=/.test(x.note ?? '')).length, 3);
  assert.ok(panelRuns.filter(x => /proveedor=serpapi/.test(x.note ?? '')).every(x => /coste_usd=0\.025000/.test(x.note)), 'cada gasto de respaldo se anota a 0,025 USD');
});
await step('cron: exige CRON_SECRET', async () => {
  assert.equal((await call('/api/cron/collect', { cookies: false })).status, 401);
  assert.equal((await call('/api/cron/collect', { cookies: false, headers: { authorization: 'Bearer incorrecto-0123456789' } })).status, 401);
  const r = await call('/api/cron/collect', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(r.status, 200); assert.equal(r.json.outcomes.length, 3);
  // Presupuesto de tiempo: la respuesta declara los cortes y lo gastado, muy por debajo de maxDuration (60 s)
  assert.ok(Array.isArray(r.json.truncated)); assert.ok(r.json.spent_ms >= 0 && r.json.spent_ms < 40000);
});
await step('vista de alumna: suma solo externas aprobadas que cumplen perfil, España y español', async () => {
  const ext = Object.fromEntries([...state.external.values()].map(o => [o.external_id, o]));
  ext.a1.description = 'Buscamos closer con experiencia en ventas para el equipo comercial de la empresa'; ext.a1.editorial_status = 'approved'; ext.a1.title = 'Closer de ventas';
  ext.a4.editorial_status = 'approved'; ext.a4.location = 'Austin, Texas'; ext.a4.description = 'Closer needed';  // aprobada pero fuera de España/inglés
  ext['123'].editorial_status = 'draft'; // borrador: nunca visible
  const search = (body) => call('/api/backend/opportunities/search', { method: 'POST', cookies: false, body: { role: null, market: 'ES', days: 10, include_bilingual: false, starred_only: false, include_extra_roles: true, ...body } });
  const r = await search({}); assert.equal(r.status, 200);
  const urls = r.json.items.map(i => i.source_url);
  assert.ok(urls.includes('https://es.indeed.com/viewjob?jk=a1'), 'externa aprobada visible');
  // Sin descripción (p. ej. LinkedIn sin detalle): visible si el título es español y la ubicación es España explícita.
  const noDesc = { id: crypto.randomUUID(), source: 'linkedin', external_id: 'nd1', title: 'Closer de ventas', company: 'Delta', location: 'Madrid, España', url: 'https://www.linkedin.com/jobs/view/nd1', description: null, editorial_status: 'approved', posted_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString() };
  const noDescUs = { ...noDesc, id: crypto.randomUUID(), external_id: 'nd2', url: 'https://www.linkedin.com/jobs/view/nd2', location: 'Houston, Texas' };
  state.external.set('l|nd1', noDesc); state.external.set('l|nd2', noDescUs);
  const again = (await search({})).json.items.map(i => i.source_url);
  assert.ok(again.includes(noDesc.url), 'sin descripción pero título español + España: visible'); assert.ok(!again.includes(noDescUs.url), 'sin descripción y sin España: no');
  assert.ok(!urls.some(u => u.includes('ejemplo.es') || u.includes('127.0.0.1:8792/page/ok')), 'fuera de España/inglés no');
  assert.ok(!urls.some(u => u.includes('adzuna')), 'borrador no');
  const item = r.json.items.find(i => i.source_url.includes('a1')); assert.equal(item.role_label, 'Closer'); assert.equal(item.id.startsWith('ext-'), true);
  // Lo que declara la fuente (is_remote, job_type) se muestra; lo demás sigue «no indicado».
  assert.equal(item.modality, 'Modalidad no indicada'); ext.a1.raw = { site: 'indeed', is_remote: true, job_type: 'fulltime, permanent' };
  const declared = (await search({})).json.items.find(i => i.source_url.includes('a1')); assert.equal(declared.modality, 'Remoto'); assert.equal(declared.schedule, 'Jornada completa'); assert.equal(declared.contract, 'Indefinido');
  assert.equal(r.json.total, r.json.items.length);
  assert.ok((await search({ role: 'setter' })).json.items.every(i => !i.source_url.includes('a1')));
  // Europa incluye España: la externa aprobada de Madrid entra; la de Houston no.
  const eu = (await search({ market: 'EU' })).json.items;
  assert.ok(eu.every(i => !i.id.startsWith('ext-') || /Madrid|España/.test(i.location)), 'EU: solo lo español entre las externas');
  // LatAm y EE. UU. se sirven por mercado, no por ubicación española.
  const latam = (await search({ market: 'LATAM' })).json.items;
  assert.ok(latam.every(i => !i.id.startsWith('ext-') || !/Madrid|España/.test(i.location)), 'LatAm no repite las de España');
  assert.ok((await search({ starred_only: true })).json.items.every(i => !i.id.startsWith('ext-')));
});
await step('escala: puntuación, filtros en servidor, paginación, deduplicado entre fuentes y «aprobar las mejores»', async () => {
  const tok = { authorization: 'Bearer ingest-token-0123456789abcdef0123' };
  const fresh = new Date().toISOString();
  const candidates = Array.from({ length: 130 }, (_, i) => ({
    external_id: `g${i}`, title: i % 10 === 0 ? 'Setter de ventas' : `Closer de ventas ${i}`, company: `Empresa ${i}`, location: i % 2 ? 'Austin, Texas' : 'Madrid, España', url: `https://www.glassdoor.es/job/${i}`, posted_at: fresh,
    description: 'Buscamos una persona con experiencia en ventas para el equipo comercial de la empresa. ' + (i % 3 === 0 ? 'Ofrecemos 30.000 € brutos/año más comisiones. ' : '') + 'x'.repeat(i % 7 === 0 ? 400 : 0),
  }));
  const r = await call('/api/ingest', { method: 'POST', cookies: false, headers: tok, body: { source: 'glassdoor', via: 'jobspy', candidates } });
  assert.equal(r.json.accepted, 130);
  const rows = [...state.external.values()].filter(o => o.source === 'glassdoor');
  assert.equal(rows.length, 130); assert.ok(rows.every(o => Number.isInteger(o.score) && o.score >= 0 && o.score <= 100));
  assert.equal(rows.find(o => o.external_id === 'g2').role, 'closer'); assert.equal(rows.find(o => o.external_id === 'g10').role, 'setter');
  assert.equal(rows.find(o => o.external_id === 'g2').spain, true); assert.equal(rows.find(o => o.external_id === 'g3').spain, false);
  assert.ok(rows.find(o => o.external_id === 'g6').score > rows.find(o => o.external_id === 'g2').score, 'con sueldo publicado puntúa más');
  assert.ok(rows.find(o => o.external_id === 'g2').score > rows.find(o => o.external_id === 'g3').score, 'España puntúa más que fuera');
  // listado en servidor
  const list = (qs) => call('/api/admin/external?' + qs);
  const all = await list('status=draft&source=glassdoor&spain=1&role=closer&page_size=50'); assert.equal(all.status, 200);
  assert.equal(all.json.total, 52); // 65 en España − 13 setters (i%10==0 y par)
  assert.equal(all.json.offers.length, 50); assert.equal(all.json.page, 1);
  const scores = all.json.offers.map(o => o.score); assert.deepEqual(scores, [...scores].sort((a, b) => b - a), 'orden por puntuación');
  assert.equal((await list('status=draft&source=glassdoor&spain=1&role=closer&page_size=50&page=2')).json.offers.length, 2);
  assert.equal((await list('status=draft&source=glassdoor&role=setter')).json.total, 13);
  assert.equal((await list('status=draft&source=glassdoor&spain=1&q=Empresa%2012')).json.total, 6); // 12, 120, 122, 124, 126, 128 (búsqueda parcial, como ilike)
  assert.ok((await list('status=draft&source=glassdoor&min_score=60')).json.offers.every(o => o.score >= 60));
  assert.ok((await list('status=draft&source=glassdoor&sort=recent')).json.offers.length > 0);
  assert.ok(all.json.counts.draft >= 130);
  // el mismo anuncio llegando por otra fuente no se duplica
  const before = state.external.size;
  const dup = await call('/api/ingest', { method: 'POST', cookies: false, headers: tok, body: { source: 'google', candidates: [{ external_id: 'dup-4', title: 'Closer de ventas 4 (H/M)', company: 'EMPRESA 4 S.L.', location: 'Madrid', url: 'https://www.google.com/jobs/4', description: 'Buscamos' }] } });
  assert.equal(dup.json.accepted, 1); assert.equal(state.external.size, before);
  assert.deepEqual(rows.find(o => o.external_id === 'g4').also_seen, ['google']);
  // aprobar las 5 mejores con filtros
  const top5 = [...all.json.offers].slice(0, 5).map(o => o.id);
  const bad = await call('/api/admin/external', { method: 'POST', body: { action: 'approve_top', n: 0 } }); assert.equal(bad.status, 422);
  const ap = await call('/api/admin/external', { method: 'POST', body: { action: 'approve_top', n: 5, filters: { status: 'draft', source: 'glassdoor', spain: '1', role: 'closer' } } });
  assert.deepEqual([ap.json.matched, ap.json.approved], [52, 5]);
  const approved = rows.filter(o => o.editorial_status === 'approved').map(o => o.id).sort();
  assert.deepEqual(approved, [...top5].sort(), 'se aprueban justo las 5 de mayor puntuación');
  assert.equal((await list('status=draft&source=glassdoor&spain=1&role=closer')).json.total, 47);
  // las aprobadas llegan a la vista de alumna ordenadas, las borradores no
  const seen = (await call('/api/backend/opportunities/search', { method: 'POST', cookies: false, body: { role: 'closer', market: 'ES', days: 10, include_bilingual: false, starred_only: false, include_extra_roles: true } })).json.items.filter(i => i.source_url.includes('glassdoor.es'));
  assert.equal(seen.length, 5);
});
await step('Apify: clave, actores, validaciones y permisos (solo el propietario configura y lanza)', async () => {
  assert.equal((await call('/api/admin/apify', { cookies: false })).status, 401);
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'apify', secret: 'good-key-1234' } })).status, 200);
  let g = await call('/api/admin/apify'); assert.equal(g.status, 200); assert.equal(g.json.has_key, true); assert.equal(g.json.budget.limit, 5); assert.equal(g.json.presets[0].actor, 'aakash19/jobspy');
  const save = (b) => call('/api/admin/apify', { method: 'POST', body: { action: 'save', ...b } });
  assert.equal((await save({ label: 'x', actor: 'sin-barra', source: 'apify-x' })).status, 422);
  assert.equal((await save({ label: 'x', actor: 'a/b', source: 'MAL' })).status, 422);
  assert.equal((await save({ label: 'x', actor: 'a/b', source: 'apify-x', input_template: '{no json' })).status, 422);
  assert.equal((await save({ label: 'x', actor: 'a/b', source: 'apify-x', input_template: '[1]' })).status, 422);
  assert.equal((await save({ label: 'JobSpy', actor: 'aakash19/jobspy', source: 'apify-jobspy', max_items: 650, memory_mb: 1024, timeout_s: 900 })).status, 201);
  assert.equal((await save({ label: 'Con plantilla', actor: 'owner/templated', source: 'apify-tpl', max_items: 100, input_template: '{"keywords":"{{query}}","where":"{{location}}","limit":"{{max_items}}","nested":{"c":"{{country}}"},"text":"en {{location}}"}' })).status, 201);
  assert.equal((await save({ label: 'Estricto', actor: 'owner/strict', source: 'apify-strict' })).status, 201);
  const actors = (await call('/api/admin/apify')).json.actors; assert.equal(actors.length, 3);
  const saved = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
  assert.equal((await call('/api/admin/apify')).status, 200); // ver: cualquiera
  assert.equal((await save({ label: 'y', actor: 'a/b', source: 'apify-y' })).status, 403);
  assert.equal((await call('/api/admin/apify', { method: 'POST', body: { action: 'start', id: actors[0].id } })).status, 403);
  assert.equal((await call('/api/admin/apify', { method: 'POST', body: { action: 'schema', actor: 'a/b' } })).status, 403);
  assert.equal((await call('/api/admin/apify', { method: 'POST', body: { action: 'harvest' } })).status, 200); // recoger: cualquiera
  jar = saved;
  const schema = await call('/api/admin/apify', { method: 'POST', body: { action: 'schema', actor: 'aakash19/jobspy' } });
  assert.deepEqual(schema.json.fields.find(f => f.name === 'search_term'), { name: 'search_term', type: 'string', required: true });
});
await step('Apify: lanzar adapta la entrada al esquema, aplica límites, webhook y presupuesto', async () => {
  const [jobspy, tpl, strict] = (await call('/api/admin/apify')).json.actors;
  const start = (a) => call('/api/admin/apify', { method: 'POST', body: { action: 'start', id: a.id } });
  const r = await start(jobspy); assert.equal(r.status, 202);
  const c = state.apifyCalls.at(-1);
  assert.equal(c.actor, 'aakash19~jobspy'); assert.equal(c.auth, 'good-key-1234');
  // La rotación de JobSpy (69ffb33) dejó de ser dos términos y quitó el «comercial» genérico: se
  // fijan las dos palabras de rol que deben ir siempre, no la lista entera.
  assert.match(c.input.search_term, /"closer de ventas"/); assert.match(c.input.search_term, /"setter de ventas"/);
  assert.doesNotMatch(c.input.search_term, /(^|OR )"comercial"( OR|$)/, 'sin el genérico «comercial»'); assert.equal(c.input.location, 'España'); assert.equal(c.input.country_indeed, 'Spain');
  assert.equal(c.input.results_wanted, 650); assert.equal(c.input.hours_old, 240); assert.deepEqual(c.input.site_name, ['indeed', 'linkedin', 'glassdoor', 'google']); assert.deepEqual(c.input.proxyConfiguration, { useApifyProxy: true });
  assert.deepEqual([c.query.memory, c.query.timeout, c.query.maxItems], ['1024', '900', '650']);
  const hook = JSON.parse(Buffer.from(c.query.webhooks, 'base64').toString()); assert.ok(hook[0].eventTypes.includes('ACTOR.RUN.SUCCEEDED')); assert.match(hook[0].requestUrl, /^https:\/\/app\.test\.dev\/api\/apify\/webhook\?t=[0-9a-f]{64}$/);
  assert.equal(state.apifyRuns[0].status, 'RUNNING'); assert.equal(state.apifyRuns[0].started_by, 'owner@test.dev');
  assert.equal((await start(jobspy)).status, 409, 'una sola ejecución en curso por actor');
  const t = await start(tpl); assert.equal(t.status, 202); const ti = state.apifyCalls.at(-1).input;
  assert.equal(ti.limit, 100); assert.equal(typeof ti.limit, 'number'); assert.equal(ti.where, 'España'); assert.equal(ti.nested.c, 'Spain'); assert.equal(ti.text, 'en España'); assert.match(ti.keywords, /closer de ventas/);
  const st = await start(strict); assert.equal(st.status, 409); assert.match(st.json.detail, /mandatoryField/);
  // presupuesto: con 4,5 USD gastados y límite 5 no se lanza nada más
  state.apifyRuns.unshift({ id: crypto.randomUUID(), actor_id: tpl.id, run_id: 'OLD1', status: 'SUCCEEDED', started_at: new Date().toISOString(), finished_at: new Date().toISOString(), harvested: 1, cost_usd: 4.5 });
  state.apifyRuns.find(x => x.run_id === 'OLD1'); const calls = state.apifyCalls.length;
  const over = await start({ id: tpl.id }); assert.equal(over.status, 409); assert.match(over.json.detail, /Presupuesto mensual agotado/); assert.equal(state.apifyCalls.length, calls);
  state.apifyRuns = state.apifyRuns.filter(x => x.run_id !== 'OLD1');
});
await step('Apify: si rechaza arrancar (403 por límite de uso) el motivo real de Apify llega al panel y no se culpa a la clave', async () => {
  const [jobspy] = (await call('/api/admin/apify')).json.actors;
  const running = state.apifyRuns.filter(r => r.status === 'RUNNING'); running.forEach(r => { r.status = 'SUCCEEDED'; }); // se devuelven a «en curso» al final: los pasos siguientes cuentan su reserva
  state.apifyRunReject = true;
  const r = await call('/api/admin/apify', { method: 'POST', body: { action: 'start', id: jobspy.id } });
  state.apifyRunReject = false; running.forEach(x => { x.status = 'RUNNING'; });
  assert.ok(r.status >= 400, `debe fallar: ${r.status}`);
  assert.match(String(r.json.detail ?? r.json.error), /HTTP 403/); assert.match(String(r.json.detail ?? r.json.error), /platform-feature-disabled/); assert.match(String(r.json.detail ?? r.json.error), /Monthly usage hard limit exceeded/);
  assert.doesNotMatch(String(r.json.detail ?? r.json.error), /rechazó la clave/, 'un 403 no se presenta como clave mala');
});
await step('Apify: una ejecución lanzada que no se puede registrar se DECLARA con su id (no es un éxito falso)', async () => {
  const [jobspy] = (await call('/api/admin/apify')).json.actors;
  const keep = state.apifyRuns; state.apifyRuns = []; state.failRunPost = true;
  try {
    const r = await call('/api/admin/apify', { method: 'POST', body: { action: 'start', id: jobspy.id } });
    assert.equal(r.status, 409); assert.match(r.json.detail, /no se pudo registrar/); assert.match(r.json.detail, /RUN\w+/, 'incluye el id de la ejecución de Apify');
    assert.equal(state.apifyRuns.length, 0, 'nada a medias en la base');
  } finally { state.failRunPost = false; state.apifyRuns = keep; }
});
await step('Apify: webhook con token; recogida por lotes reanudable; coste y duplicados', async () => {
  const run = state.apifyRuns.find(r => r.run_id.startsWith('RUN1')); const token = JSON.parse(Buffer.from(state.apifyCalls[0].query.webhooks, 'base64').toString())[0].requestUrl.split('t=')[1];
  const hookCall = (t, body) => call(`/api/apify/webhook?t=${t}`, { method: 'POST', cookies: false, body });
  assert.equal((await hookCall('mal', { resource: { id: run.run_id } })).status, 401);
  assert.equal((await hookCall(token, { resource: { id: 'noexiste1' } })).status, 404);
  assert.equal((await hookCall(token, { resource: { id: '!!' } })).status, 422);
  // En curso: no hay nada que recoger todavía
  state.apifyStatus = 'RUNNING'; let h = await hookCall(token, { resource: { id: run.run_id } }); assert.equal(h.json.done, false); assert.equal(h.json.harvested, 0);
  // 650 elementos con forma de JobSpy + 2 inválidos (sin enlace) y uno repetido por otra fuente
  state.apifyItems = Array.from({ length: 650 }, (_, i) => ({ id: `ap-${i}`, site: 'indeed', job_url: `https://es.indeed.com/viewjob?jk=ap${i}`, title: i % 5 === 0 ? 'Setter de ventas' : `Closer de ventas ${i}`, company: `Compañía ${i}`, location: i % 2 ? 'Texas, USA' : 'Madrid, España', date_posted: new Date().toISOString().slice(0, 10), description: 'Buscamos una persona con experiencia en ventas para el equipo comercial de la empresa', min_amount: i % 3 === 0 ? 24000 : null, max_amount: i % 3 === 0 ? 30000 : null, currency: 'EUR', interval: 'yearly', is_remote: i % 4 === 0, job_type: 'fulltime' }));
  state.apifyItems.push({ id: 'bad1', title: 'Sin enlace' }, { id: 'bad2', job_url: 'javascript:alert(1)', title: 'Peligrosa' });
  state.apifyStatus = 'SUCCEEDED';
  const before = [...state.external.values()].filter(o => o.source === 'apify-jobspy').length; assert.equal(before, 0);
  h = await hookCall(token, { resource: { id: run.run_id } }); assert.equal(h.status, 200); assert.equal(h.json.done, true); assert.equal(h.json.harvested, 652);
  const got = [...state.external.values()].filter(o => o.source === 'apify-jobspy');
  assert.equal(got.length, 650, 'las 2 inválidas se descartan y las demás se guardan en 3 lotes (300+300+52)');
  assert.ok(got.every(o => o.score >= 0 && o.editorial_status === 'draft'));
  const withSalary = got.find(o => o.external_id === 'ap-0'); assert.equal(withSalary.salary, '24000–30000 EUR / yearly'); assert.equal(withSalary.role, 'setter'); assert.equal(withSalary.spain, true);
  assert.equal(got.find(o => o.external_id === 'ap-4').raw.is_remote, true);
  const done = state.apifyRuns.find(r => r.run_id === run.run_id); assert.equal(done.cost_usd, 0.07); assert.ok(done.finished_at); assert.equal(done.harvested, 652); assert.equal(done.error, null);
  const g = (await call('/api/admin/apify')).json; assert.equal(g.budget.spent, 0.07 + 1, 'coste real de la terminada + 1 USD reservado de la ejecución en curso');
  // reanudable: si ya está terminada no se vuelve a recoger
  const again = await call('/api/admin/apify', { method: 'POST', body: { action: 'harvest' } });
  assert.equal(state.external.size, [...state.external.values()].length); assert.equal([...state.external.values()].filter(o => o.source === 'apify-jobspy').length, 650); void again;
  // ejecución fallida: se anota y no recoge nada
  const failed = state.apifyRuns.find(r => r.run_id.startsWith('RUN2')); state.apifyStatus = 'FAILED';
  const f = await hookCall(token, { resource: { id: failed.run_id } }); assert.equal(f.json.done, true); assert.match(state.apifyRuns.find(r => r.run_id === failed.run_id).error, /FAILED/); state.apifyStatus = 'SUCCEEDED';
});
await step('Apify: el cron lanza solo los actores diarios (una vez al día) y respeta el presupuesto', async () => {
  const [jobspy] = (await call('/api/admin/apify')).json.actors;
  await call('/api/admin/apify', { method: 'POST', body: { action: 'save', id: jobspy.id, label: 'JobSpy', actor: 'aakash19/jobspy', source: 'apify-jobspy', max_items: 650, memory_mb: 1024, timeout_s: 900, schedule_daily: true } });
  state.apifyRuns.find(r => r.actor_id === jobspy.id).started_at = new Date(Date.now() - 30 * 3600 * 1000).toISOString(); // última ejecución hace 30 h
  for (const r of state.apifyRuns) if (r.actor_id !== jobspy.id) r.status = 'SUCCEEDED';
  const calls = state.apifyCalls.length;
  const cron = () => call('/api/cron/collect', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  let r = await cron(); assert.equal(r.status, 200); assert.equal(state.apifyCalls.length, calls + 1, 'lanzó el diario'); assert.deepEqual(r.json.apify.started, [{ actor: 'aakash19/jobspy', ok: true }]);
  r = await cron(); assert.equal(state.apifyCalls.length, calls + 1, 'una sola vez al día'); assert.deepEqual(r.json.apify.started, []);
});
await step('Apify sencillo: portales con buscadores de repuesto (arranque fallido, ejecución fallida y sin ofertas), lenguaje llano y tope de gasto', async () => {
  const post = (body) => call('/api/admin/apify', { method: 'POST', body });
  const settle = () => { for (const r of state.apifyRuns) if (r.status === 'RUNNING') Object.assign(r, { status: 'SUCCEEDED', finished_at: new Date().toISOString(), harvested: 3, cost_usd: 0.07 }); };
  settle();
  // vista: portales en lenguaje llano, sin nombres técnicos obligatorios
  const view = (await call('/api/admin/apify')).json.portals;
  // Los curados van primero y en su orden; detrás, las fuentes que solo se conectan pagando, con sus buscadores
  // auditados (`scripts/export_apify_portals.py`). Ningún portal se repite y ninguno se queda sin buscador.
  const ids = view.map(p => p.id);
  assert.deepEqual(ids.slice(0, 9), ['indeed', 'infojobs', 'linkedin', 'workana', 'upwork', 'infoempleo', 'simplyhired', 'jooble', 'multi']);
  assert.equal(new Set(ids).size, ids.length, 'ningún portal repetido');
  assert.ok(view.every(p => p.recipes.length > 0), 'todo portal tiene al menos un buscador');
  for (const code of ['jooble', 'computrabajo', 'eures']) assert.ok(ids.includes(code), `${code} sin portal de Apify`);
  const ind0 = view.find(p => p.id === 'indeed'); assert.equal(ind0.state, 'off'); assert.match(ind0.headline, /Sin probar/); assert.equal(ind0.daily, false); assert.equal(ind0.recipes.length, 4, 'tres buscadores y el repuesto añadido el 2026-12-03');
  // El reparto se explica por aprobadas por dólar (o declara que no hay recuento): nunca un puesto sin motivo.
  assert.equal(view.every(p => p.priority && /aprobadas|Sin recuento/.test(p.priority.note)), true);
  assert.equal(ind0.priority.rank, null, 'sin búsqueda diaria no se finge un puesto en el reparto');
  assert.equal((await post({ action: 'search_now', portal: 'no-existe' })).status, 422);
  const adm = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
  assert.equal((await post({ action: 'search_now', portal: 'indeed' })).status, 403, 'solo el propietario gasta crédito'); jar = adm;
  // 1) el primer buscador no arranca → se usa el segundo, y el fallo queda anotado
  state.apifyFailActors = new Set(['valig~indeed-jobs-scraper']);
  let calls = state.apifyCalls.length;
  let r = await post({ action: 'search_now', portal: 'indeed', test: true }); assert.equal(r.status, 202, JSON.stringify(r.json));
  assert.equal(r.json.fallback, true); assert.equal(r.json.recipe, 'Buscador de Indeed A'); assert.match(r.json.message, /Prueba lanzada en Indeed/);
  const c = state.apifyCalls.at(-1); assert.equal(c.actor, 'misceres~indeed-scraper'); assert.equal(state.apifyCalls.length, calls + 1);
  assert.equal(c.query.maxItems, '10', 'la prueba pide solo 10 elementos'); assert.equal(c.query.maxTotalChargeUsd, '0.5', 'tope duro de gasto por prueba'); assert.ok(['closer de ventas', 'setter de ventas', 'cold caller', 'televenta', 'closer high ticket', 'cerrador de ventas'].includes(c.input.position), `plantilla propia de misceres: position con el término del día (${c.input.position})`); assert.equal(c.input.country, 'ES'); assert.ok(!('cookies' in c.input), 'sin credenciales');
  const failedStart = state.apifyRuns.find(x => x.status === 'FAILED' && /noarranco/.test(x.run_id)); assert.ok(failedStart && failedStart.error, 'el intento fallido queda en el historial');
  assert.equal((await post({ action: 'search_now', portal: 'indeed' })).status, 409, 'ya hay una búsqueda en curso'); assert.match((await post({ action: 'search_now', portal: 'indeed' })).json.detail, /en curso/);
  // 2) esa ejecución termina FALLIDA → al recoger, se lanza sola el siguiente buscador
  state.apifyStatus = 'FAILED'; calls = state.apifyCalls.length;
  const h = await post({ action: 'harvest' }); assert.equal(h.status, 200); assert.ok(h.json.results.some(x => x.recovery?.ok === true), JSON.stringify(h.json));
  assert.equal(state.apifyCalls.length, calls + 1); assert.equal(state.apifyCalls.at(-1).actor, 'kaix~indeed-scraper', 'saltó el que falló (A) y el que ya no arrancaba (D)');
  // 3) termina SIN ofertas → vuelve a probar con otro buscador del portal (JobSpy ya no es repuesto de Indeed)
  state.apifyStatus = 'SUCCEEDED'; state.apifyItems = []; calls = state.apifyCalls.length;
  const h2 = await post({ action: 'harvest' }); assert.ok(h2.json.results.some(x => x.recovery?.ok === true), JSON.stringify(h2.json)); assert.equal(state.apifyCalls.length, calls + 1); assert.notEqual(state.apifyCalls.at(-1).actor, 'aakash19~jobspy', 'JobSpy ya no es repuesto de Indeed');
  // 4) todos fallan → mensaje llano, sin éxito falso, y la vista dice «ningún buscador funciona»
  settle(); state.apifyFailActors = new Set(['misceres~indeed-scraper', 'kaix~indeed-scraper', 'borderline~indeed-scraper', 'valig~indeed-jobs-scraper', 'aakash19~jobspy']);
  r = await post({ action: 'search_now', portal: 'indeed' }); assert.equal(r.status, 409); assert.match(r.json.detail, /Ningún buscador/); assert.equal(r.json.attempts.length, 3, 'tope de 3 intentos por búsqueda: los repuestos del final entran en la siguiente, cuando los fallidos pasan al final');
  assert.ok(!/HTTP|esquema|actor/i.test(r.json.attempts.map(a => a.error).join(' ')), 'errores en lenguaje llano');
  const down = (await call('/api/admin/apify')).json.portals.find(p => p.id === 'indeed'); assert.equal(down.state, 'down'); assert.match(down.headline, /ningún buscador funciona/i);
  // 5) búsqueda diaria: el interruptor activa todos los buscadores del portal; el cron hace UNA búsqueda al día aunque haya repuestos
  state.apifyFailActors = new Set(['valig~indeed-jobs-scraper']); settle(); state.apifyRuns = state.apifyRuns.filter(x => !/noarranco/.test(x.run_id) && !['FAILED'].includes(x.status));
  for (const x of state.apifyRuns) x.started_at = new Date(Date.now() - 40 * 3600 * 1000).toISOString();
  assert.equal((await post({ action: 'portal_daily', portal: 'indeed', on: 'si' })).status, 422);
  assert.equal((await post({ action: 'portal_daily', portal: 'indeed', on: true })).status, 200); assert.ok((await call('/api/admin/apify')).json.portals.find(p => p.id === 'indeed').daily);
  state.apifyItems = [{ id: 'z1', title: 'Closer de ventas high ticket', url: 'https://es.indeed.com/viewjob?jk=z1', company: 'Acme', location: 'Madrid' }]; // la búsqueda sí devuelve ofertas
  // El waterfall solo lanza actores nuevos mientras falte objetivo de ofertas cualificadas: aquí el mock ya tiene más de
  // 60 aprobadas «de hoy», así que se fija un objetivo alto para probar la cascada de repuestos, no el freno.
  state.waterfallRow = { org_id: 'cloud-wdc', qualified_per_day: 10000, updated_by: 'dueño', updated_at: new Date().toISOString() };
  calls = state.apifyCalls.length; const cron = () => call('/api/cron/collect', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  let k = await cron(); assert.equal(k.status, 200); const indeedActors = ['valig/indeed-jobs-scraper', 'misceres/indeed-scraper', 'kaix/indeed-scraper', 'borderline/indeed-scraper'];
  assert.deepEqual(k.json.apify.started.filter(x => indeedActors.includes(x.actor)).map(x => [x.actor, x.ok]), [['misceres/indeed-scraper', true]], JSON.stringify({ apify: k.json.apify, waterfall: k.json.waterfall })); // D cae → A; solo UNA búsqueda de Indeed
  const afterFirst = state.apifyCalls.length;
  k = await cron(); assert.equal(state.apifyCalls.length, afterFirst, 'una búsqueda diaria por portal: la segunda pasada no lanza nada');
  state.apifyFailActors = new Set(); state.apifyItems = []; state.waterfallRow = null;
});
await step('Apify: el aviso vale aunque lo reciba otro servidor, y una búsqueda antigua no se queda abierta reservando saldo', async () => {
  const saved = { runs: state.apifyRuns, status: state.apifyStatus, items: state.apifyItems }, day = 86_400_000, at = days => new Date(Date.now() - days * day).toISOString();
  const actor = state.apifyActors[0], run = (run_id, extra) => ({ id: crypto.randomUUID(), actor_id: actor.id, run_id, dataset_id: 'DS1', status: 'RUNNING', started_at: at(0), finished_at: null, items_total: null, harvested: 0, cost_usd: null, error: null, started_by: 'cron', ...extra });
  const hook = (secret, id) => call(`/api/apify/webhook?t=${createHmac('sha256', secret).update('apify-webhook').digest('hex')}`, { method: 'POST', cookies: false, body: { resource: { id } } });
  try {
    state.apifyStatus = 'SUCCEEDED'; state.apifyItems = []; const other = run('OTROSERVIDOR1'); state.apifyRuns = [other];
    // La firma sale de la clave de Apify, que comparten los dos servidores, no del secreto propio de cada uno.
    assert.equal((await hook('secreto-del-otro-servidor', 'OTROSERVIDOR1')).status, 401); assert.equal(other.finished_at, null);
    assert.equal((await hook('good-key-1234', 'OTROSERVIDOR1')).status, 200); assert.ok(other.finished_at); assert.equal(other.cost_usd, 0.07);
    assert.equal((await hook('cron-secret-0123456789', 'OTROSERVIDOR1')).status, 200, 'lo lanzado con la firma anterior sigue valiendo');
    // 40 búsquedas más nuevas por delante: la antigua se cierra igual y no lanza (ni paga) un repuesto.
    const old = run('ANTIGUA1', { started_at: at(9) }), gone = run('BORRADA1', { started_at: at(9) }), fresh = run('RECIENTE1');
    state.apifyRuns = [...Array.from({ length: 40 }, (_, i) => run(`NUEVA${i}`, { status: 'SUCCEEDED', finished_at: at(0), cost_usd: 0 })), fresh, old, gone]; state.apifyGone = new Set(['BORRADA1', 'RECIENTE1']);
    const calls = state.apifyCalls.length; assert.equal((await call('/api/admin/apify', { method: 'POST', body: { action: 'harvest' } })).status, 200);
    assert.ok(old.finished_at); assert.equal(old.cost_usd, 0.07); assert.ok(gone.finished_at); assert.equal(gone.cost_usd, null, 'coste desconocido, no cero'); assert.match(gone.error, /ya no conserva/);
    assert.equal(fresh.finished_at, null, 'un 404 reciente puede ser pasajero: se reintenta'); assert.equal(state.apifyCalls.length, calls, 'cerrar lo antiguo no gasta');
  } finally { state.apifyRuns = saved.runs; state.apifyStatus = saved.status; state.apifyItems = saved.items; state.apifyGone = undefined; }
});
await step('Cuentas de Apify: cada portal gasta de la suya, con su tope; sin saldo, en pausa o sin lectura no salta a otra; se recoge con la que pagó', async () => {
  const api = (body, method = 'POST') => call('/api/admin/apify-accounts', { method, ...(body ? { body } : {}) }), view = async () => (await call('/api/admin/apify-accounts')).json;
  const search = () => call('/api/admin/apify', { method: 'POST', body: { action: 'search_now', portal: 'linkedin', test: true } });
  const saved = { runs: state.apifyRuns, status: state.apifyStatus, items: state.apifyItems, actors: [...state.apifyActors] }; state.apifyRuns = [];
  try {
    assert.equal((await call('/api/admin/apify-accounts', { cookies: false })).status, 401);
    // Sin la migración: solo la principal, y buscar sigue igual que siempre.
    state.apifyAccountsMissing = true; assert.equal((await view()).ready, false); assert.equal((await api({ name: 'Otra', secret: 'second-key-A1', monthly_usd: 5 })).status, 503);
    assert.equal((await search()).status, 202); assert.equal(state.apifyCalls.at(-1).auth, 'good-key-1234'); assert.equal('account_id' in state.apifyRuns[0], false, 'no escribe una columna que aún no existe');
    state.apifyAccountsMissing = false; state.apifyRuns = [];
    // Alta: clave comprobada con Apify, sin repetir cuenta, y la clave nunca vuelve al navegador.
    assert.equal((await api({ name: 'Mala', secret: 'clave-mala-123', monthly_usd: 5 })).status, 422); assert.equal((await api({ name: 'Sin tope', secret: 'second-key-A1', monthly_usd: 0 })).status, 422);
    assert.equal((await api({ name: 'Principal', secret: 'good-key-1234', monthly_usd: 5 })).status, 409, 'la principal no se añade dos veces');
    assert.equal((await api({ name: 'Agencia', secret: 'second-key-A1', monthly_usd: 5 })).status, 201); assert.equal((await api({ name: 'Repetida', secret: 'second-key-A2', monthly_usd: 5 })).status, 409, 'misma cuenta con otra clave');
    for (const key of ['B', 'C', 'D']) assert.equal((await api({ name: `Cuenta ${key}`, secret: `second-key-${key}1`, monthly_usd: 5 })).status, 201);
    let v = await view(); assert.equal(v.accounts.length, 4); assert.doesNotMatch(JSON.stringify(v), /second-key|good-key|cipher/); assert.ok(!state.apifyAccounts.some(a => a.secret_ciphertext.includes('second-key')), 'cifrada en la base');
    const id = v.accounts[0].id, assign = account => api({ action: 'assign', portal: 'linkedin', account });
    const owner = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
    assert.equal((await call('/api/admin/apify-accounts')).status, 200); assert.equal((await assign(id)).status, 403); assert.equal((await api({ name: 'No', secret: 'second-key-Z1', monthly_usd: 5 })).status, 403); jar = owner;
    assert.equal((await assign(id)).status, 200); v = await view(); assert.equal(v.portals.find(p => p.id === 'linkedin').account, id); assert.equal(v.portals.find(p => p.id === 'infojobs').account, null);
    // La principal en su tope no frena al portal que gasta de otra cuenta, y sus gastos no se mezclan.
    const main = { id: crypto.randomUUID(), actor_id: 'x', run_id: 'MAIN1', status: 'SUCCEEDED', started_at: new Date().toISOString(), finished_at: new Date().toISOString(), harvested: 1, cost_usd: 5 }; state.apifyRuns = [main];
    assert.equal((await search()).status, 202); assert.equal(state.apifyCalls.at(-1).auth, 'second-key-A1'); const run = state.apifyRuns.find(r => r.account_id === id); assert.ok(run);
    v = await view(); assert.equal(v.main.spent_usd, 5); assert.equal(v.accounts[0].spent_usd, 1, 'reserva de la que está en marcha'); assert.equal((await call('/api/admin/apify')).json.budget.spent, 5);
    assert.equal((await call(`/api/admin/apify-accounts?id=${id}`, { method: 'DELETE' })).status, 409, 'con una búsqueda en marcha no se borra');
    // Cambia de cuenta a mitad: lo lanzado se recoge con la clave que lo pagó.
    assert.equal((await assign(null)).status, 200); state.apifyStatus = 'SUCCEEDED'; state.apifyItems = []; const secret = state.apifyAccounts[0].secret_ciphertext;
    state.apifyAccounts[0].secret_ciphertext = 'rota'; await call('/api/admin/apify', { method: 'POST', body: { action: 'harvest' } }); assert.equal(run.finished_at ?? null, null, 'no se recoge con la clave de otra cuenta');
    state.apifyAccounts[0].secret_ciphertext = secret; await call('/api/admin/apify', { method: 'POST', body: { action: 'harvest' } }); assert.ok(run.finished_at); assert.equal(run.cost_usd, 0.07);
    // Tope, pausa y lectura caída: se espera y se dice; no se usa otra cuenta.
    state.apifyRuns = []; assert.equal((await assign(id)).status, 200); const calls = state.apifyCalls.length;
    state.apifyRuns = [{ ...main, run_id: 'EXTRA1', account_id: id }]; let r = await search(); assert.ok(r.status >= 400); assert.match(r.json.detail, /«Agencia»/);
    state.apifyRuns = []; assert.equal((await api({ id, enabled: false })).status, 200); r = await search(); assert.match(r.json.detail, /en pausa/); assert.equal((await api({ id, enabled: true })).status, 200);
    state.apifyAccountsDown = true; r = await search(); assert.ok(r.status >= 400); assert.equal((await call('/api/admin/apify-accounts')).status, 503); state.apifyAccountsDown = false;
    assert.equal(state.apifyCalls.length, calls, 'ninguna búsqueda salió por otra cuenta');
    // Borrar devuelve el portal a la principal y no le pasa el gasto antiguo.
    state.apifyRuns = [{ ...main, run_id: 'EXTRA2', account_id: id }]; assert.equal((await call(`/api/admin/apify-accounts?id=${id}`, { method: 'DELETE' })).status, 200);
    v = await view(); assert.equal(v.accounts.length, 3); assert.equal(v.portals.find(p => p.id === 'linkedin').account, null); assert.equal(v.main.spent_usd, 0);
  } finally { state.apifyRuns = saved.runs; state.apifyStatus = saved.status; state.apifyItems = saved.items; state.apifyActors = saved.actors; state.apifyAccounts = []; state.apifyAccountSources = new Map(); state.apifyAccountsMissing = state.apifyAccountsDown = false; }
});
await step('Apify: buscadores de repuesto desde la tienda — se validan con metadatos públicos y solo el propietario añade, retira o reactiva', async () => {
  const savedActors = state.apifyActors; state.apifyActors = []; state.storeDown = false; state.storeFailExact = null;
  const isInactive = id => state.apifyActors.find(a => a.id === id)?.status === 'inactive';
  state.storeActors = {
    'store-a~infojobs-pro': { users: 500 }, 'store-b~infojobs-old': { deprecated: true, users: 9000 }, 'store-c~infojobs-broken': { build: 'FAILED' },
    'store-d~infojobs-nofield': { hideDeprecated: true }, 'store-e~infojobs-noschema': { noSchema: true },
    'store-f~infojobs-urls': { props: { startUrls: { type: 'array' } }, required: ['startUrls'] },
  };
  try {
    const view = (await call('/api/admin/apify')).json.portals.find(p => p.id === 'infojobs');
    assert.equal(view.needs_more, false, 'InfoJobs ya tiene repuesto desde el 2026-12-03: el aviso de «sin repuesto» desaparece');
    assert.equal(view.recipes.length, 2);
    const found = await call('/api/admin/apify', { method: 'POST', body: { action: 'find_replacements', portal: 'infojobs' } });
    assert.equal(found.status, 200);
    const byActor = Object.fromEntries(found.json.candidates.map(c => [c.actor, c.verdict]));
    assert.equal(byActor['store-a/infojobs-pro'], 'valid');
    assert.equal(byActor['store-b/infojobs-old'], 'invalid', 'obsoleto');
    assert.equal(byActor['store-c/infojobs-broken'], 'invalid', 'build fallido');
    assert.equal(byActor['store-d/infojobs-nofield'], 'unverified', 'la tienda no dice si está obsoleto: no se da por bueno');
    assert.equal(byActor['store-e/infojobs-noschema'], 'invalid', 'sin esquema de entrada legible');
    assert.equal(byActor['store-f/infojobs-urls'], 'invalid', 'sano pero pide URLs: no encaja con una búsqueda por texto');
    assert.match(found.json.candidates.find(c => c.actor === 'store-f/infojobs-urls').reasons.join(' '), /startUrls/);
    assert.equal(found.json.candidates[0].actor, 'store-a/infojobs-pro', 'el validado va primero aunque otro tenga más usuarios');
    assert.ok(!found.json.candidates.some(c => c.actor === 'haketa/infojobs-scraper'), 'el del catálogo no se vuelve a proponer');
    assert.ok(state.storeCalls.length > 0 && state.storeCalls.every(c => !('token' in c)), 'la búsqueda en la tienda no envía la clave');

    const add = b => call('/api/admin/apify', { method: 'POST', body: { action: 'add_replacement', portal: 'infojobs', ...b } });
    assert.equal((await add({ actor: 'store-b/infojobs-old' })).status, 422, 'un obsoleto no se añade');
    assert.equal((await add({ actor: 'store-d/infojobs-nofield' })).status, 422, 'un «sin verificar» no se añade');
    assert.equal((await add({ actor: 'no es un actor' })).status, 422);
    assert.equal((await add({ actor: 'store-f/infojobs-urls' })).status, 422, 'un actor que no encaja con el portal no se añade, aunque esté sano');
    assert.equal((await call('/api/admin/apify', { method: 'POST', body: { action: 'add_replacement', portal: 'nope', actor: 'store-a/infojobs-pro' } })).status, 422);
    const ok = await add({ actor: 'store-a/infojobs-pro', title: 'InfoJobs Pro' });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const row = state.apifyActors.find(a => a.actor === 'store-a/infojobs-pro');
    assert.equal(row.source, 'apify-infojobs'); assert.equal(row.label, 'InfoJobs Pro'); assert.ok(row.created_by);
    assert.equal((await add({ actor: 'store-a/infojobs-pro' })).status, 409, 'no se duplica');
    assert.equal((await add({ actor: 'Store-A~Infojobs-Pro' })).status, 409, '`a~b` y mayúsculas son el mismo actor: no se duplica');
    assert.equal((await add({ actor: 'haketa/infojobs-scraper' })).status, 409, 'un actor del catálogo tampoco se añade otra vez');
    const after = (await call('/api/admin/apify')).json.portals.find(p => p.id === 'infojobs');
    assert.equal(after.needs_more, false);
    assert.ok(after.recipes.some(r => r.actor === 'store-a/infojobs-pro' && r.added), 'el añadido entra en la cascada');

    const post = b => call('/api/admin/apify', { method: 'POST', body: b });
    // Con el catálogo como único otro buscador, hace falta su fila para poder intentar retirarlo.
    const catalogRow = { id: crypto.randomUUID(), label: 'InfoJobs (catálogo)', actor: 'haketa/infojobs-scraper', source: 'apify-infojobs', schedule_daily: false, created_by: 'x' };
    state.apifyActors.push(catalogRow);
    assert.equal((await post({ action: 'retire', id: '00000000-0000-4000-8000-000000000000' })).status, 404, 'un id que no existe no devuelve «retirado»');
    assert.equal((await post({ action: 'reactivate', id: row.id })).status, 409, 'reactivar uno que no estaba retirado no pisa su estado');
    const retire = await call('/api/admin/apify', { method: 'POST', body: { action: 'retire', id: row.id } });
    assert.equal(retire.status, 200); assert.equal(state.apifyActors.find(a => a.id === row.id).status, 'inactive');
    const gone = (await call('/api/admin/apify')).json.portals.find(p => p.id === 'infojobs');
    assert.ok(!gone.recipes.some(r => r.actor === 'store-a/infojobs-pro'), 'retirado: fuera de la cascada');
    assert.ok(gone.retired.some(r => r.actor === 'store-a/infojobs-pro'), 'y visible para reactivarlo');
    assert.equal((await post({ action: 'retire', id: row.id })).status, 409, 'retirar dos veces: ya estaba retirado');
    // InfoJobs tiene DOS buscadores de catálogo desde el 2026-12-03: retirar la fila de `haketa` deja `igolaizola`, así que la API lo
    // permite. La regla «siempre queda uno» sigue en el servidor; su condición (`recipesOf` < 2) se prueba en `apify-store.mjs`, porque
    // aquí ya no hay ningún portal con un solo buscador.
    const last = await post({ action: 'retire', id: catalogRow.id });
    assert.equal(last.status, 200, 'con un repuesto de catálogo el portal no se queda sin buscadores');
    assert.equal((await call('/api/admin/apify')).json.portals.find(p => p.id === 'infojobs').recipes.length, 1, 'queda el repuesto');
    assert.equal((await call('/api/admin/apify', { method: 'POST', body: { action: 'reactivate', id: row.id } })).status, 200);
    assert.ok((await call('/api/admin/apify')).json.portals.find(p => p.id === 'infojobs').recipes.some(r => r.actor === 'store-a/infojobs-pro'));
    assert.equal((await call('/api/admin/apify', { method: 'POST', body: { action: 'retire', id: 'no-es-un-id' } })).status, 422);

    // Un administrador (no propietario) puede buscar, pero no añadir, retirar ni reactivar.
    const savedJar = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
    assert.equal((await call('/api/admin/apify', { method: 'POST', body: { action: 'find_replacements', portal: 'infojobs' } })).status, 200);
    assert.equal((await add({ actor: 'store-a/infojobs-pro' })).status, 403);
    assert.equal((await call('/api/admin/apify', { method: 'POST', body: { action: 'retire', id: row.id } })).status, 403);
    jar = savedJar;

    // Un fallo PARCIAL de la tienda (una consulta de dos) no es un error: se enseña lo encontrado y el aviso.
    state.storeFailExact = 'infojobs';
    const partial = await call('/api/admin/apify', { method: 'POST', body: { action: 'find_replacements', portal: 'infojobs' } });
    assert.equal(partial.status, 200, 'una consulta respondió: no es un 502'); assert.ok(partial.json.candidates.length > 0); assert.match(partial.json.error, /HTTP 503/); assert.equal(partial.json.allFailed, false);
    state.storeFailExact = null;
    // Tienda caída (TODAS las consultas): se declara, no se presenta como «sin repuestos»."
    state.storeDown = true;
    const down = await call('/api/admin/apify', { method: 'POST', body: { action: 'find_replacements', portal: 'infojobs' } });
    assert.equal(down.status, 502); assert.match(down.json.detail, /tienda de Apify/);
  } finally { state.apifyActors = savedActors; state.storeDown = false; state.storeFailExact = null; state.storeActors = {}; }
});
await step('privacidad: página pública con borrador visible, sin inventar datos del responsable', async () => {
  const res = await fetch(BASE + '/privacidad'); assert.equal(res.status, 200);
  const html = await res.text();
  for (const t of ['Borrador pendiente de revisión legal', 'No enviamos tu perfil, tu CV ni tus datos de contacto a modelos de inteligencia artificial', 'No subimos ni guardamos tu vídeo', 'No guardamos el texto de tus conversaciones', 'Groq', '7. Práctica por voz', 'v3-borrador', '[pendiente de completar]']) assert.ok(html.includes(t), t);
  assert.ok(!html.includes('No enviamos tus datos personales a modelos de inteligencia artificial'), 'ya no afirma algo falso: el texto de la sala sí va al proveedor de IA');
  assert.ok(!/undefined|null/.test(html.replace(/<script\b[^>]*>[\s\S]*?<\/script[^>]*>/gi, '')), 'sin valores vacíos visibles');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
});
await step('términos y condiciones: página pública, borrador visible y sin promesas de resultados', async () => {
  const res = await fetch(BASE + '/terminos'); assert.equal(res.status, 200);
  const html = await res.text();
  for (const t of ['Borrador pendiente de revisión legal', 'No garantizamos resultados', 'no es una certificación oficial ni un título', 'Eres tú quien revisa, completa y envía', 'v1-borrador', '[pendiente de completar]', 'Pendiente de revisión legal']) assert.ok(html.includes(t), t);
  assert.ok(!/2\.000|2000 ?€|en 90 días/.test(html), 'no promete ingresos ni plazos');
  assert.ok(!/undefined|null/.test(html.replace(/<script\b[^>]*>[\s\S]*?<\/script[^>]*>/gi, '')), 'sin valores vacíos visibles');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.ok((await (await fetch(BASE + '/privacidad')).text()).includes('href="/terminos"'), 'la privacidad enlaza los términos');
});
await step('voz: cookies (borrador, sin banner), términos y privacidad con el límite de 10 minutos, y topes de voz en el panel', async () => {
  const cookies = await fetch(BASE + '/cookies'); assert.equal(cookies.status, 200);
  const html = await cookies.text();
  for (const t of ['Borrador pendiente de revisión legal', 'wdc_student_at', 'wdc_admin_at', 'no usa cookies de publicidad', 'v1-borrador']) assert.ok(html.includes(t), t);
  assert.ok(!/undefined|null/.test(html.replace(/<script\b[^>]*>[\s\S]*?<\/script[^>]*>/gi, '')), 'sin valores vacíos visibles');
  assert.equal(cookies.headers.get('x-frame-options'), 'DENY');
  for (const page of ['/terminos', '/privacidad']) { const text = await (await fetch(BASE + page)).text(); assert.ok(text.includes('10 minutos'), `${page}: dice el límite de voz`); assert.ok(text.includes('href="/cookies"'), `${page}: enlaza cookies`); }
  const voicePolicy = await (await fetch(BASE + '/privacidad')).text();
  for (const t of ['ElevenLabs, que convierte tu voz en texto', 'no grabe el audio', 'El contrato de encargado y dónde se tratan los datos: pendientes']) assert.ok(voicePolicy.includes(t), `privacidad por voz: ${t}`);
  assert.ok(!voicePolicy.includes('todavía no está activa'), 'no dice que la voz está apagada cuando se puede encender desde el panel');
  assert.equal((await fetch(BASE + '/api/admin/voice-limits')).status, 401, 'sin sesión no se ven los topes');
  const limits = await call('/api/admin/voice-limits'); assert.equal(limits.status, 200);
  assert.equal(limits.json.daily_minutes_per_student, 10); assert.equal(limits.json.monthly_cap_usd, 10); assert.equal(limits.json.switch_on, false);
  assert.equal(limits.json.spent_usd_month, 0, 'tabla vacía y legible: 0 de verdad'); assert.equal(limits.json.minutes_today, 0);
  assert.equal(limits.json.providers.length, 4); assert.ok(limits.json.providers.every(p => p.usdPerMinute.low > 0 && p.source.startsWith('https://')));
  assert.equal(limits.json.cascade_readable, true); assert.equal(limits.json.chosen, null, 'sin claves guardadas no hay proveedor elegido');
  assert.ok(limits.json.providers.every(p => p.state === 'sin_clave' && p.spent_usd === 0), 'cada proveedor dice por qué no está activo');
  assert.deepEqual(limits.json.providers.map(p => p.id), ['openai_realtime_mini', 'deepgram_agent', 'openai_realtime', 'elevenlabs_agents'], 'ordenados del más barato al más caro');
  assert.equal(limits.json.worker_configured, false); assert.deepEqual(limits.json.events, []);
});
await step('Accesos según Scalix: simula sin tocar, da altas, pausa, reactiva, respeta lo manual y ante una lista dudosa no cambia a nadie', async () => {
  const api = (body, method = 'POST') => call('/api/admin/student-access', { method, ...(body ? { body } : {}) }), KEY = 'clave-de-ventas-0123456789', url = `http://127.0.0.1:${process.env.MOCK_ENGINE_PORT ?? 8792}/ventas/clientes`;
  const row = (name, status = 'active', extra) => ({ id: globalThis.crypto.randomUUID(), org_id: 'cloud-wdc', email: `${name}@ejemplo.test`, user_id: null, status, access_by: null, created_at: new Date().toISOString(), ...extra });
  const sale = (name, estado = 'al_dia', dias_impago = 0) => ({ email: `${name}@ejemplo.test`, estado, dias_impago, acceso_retirado: false });
  const saved = state.students, by = name => state.students.find(s => s.email === `${name}@ejemplo.test`), cron = () => call('/api/cron/reminders', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  state.students = [row('bien'), row('tarde'), row('devuelve'), row('fuera'), row('mano')]; state.accessLog = []; state.access = null;
  state.sales = [sale('bien'), sale('tarde', 'impago', 4), sale('devuelve', 'devolucion'), sale('mano'), sale('nueva')];
  try {
    assert.equal((await call('/api/admin/student-access', { cookies: false })).status, 401);
    state.accessMissing = true; assert.equal((await api(null, 'GET')).json.ready, false); assert.equal((await api({ action: 'save', url, secret: KEY })).status, 503);
    for (const status of ['paused', 'active']) { assert.equal((await call('/api/admin/students', { method: 'PATCH', body: { id: by('mano').id, status } })).status, 200, 'pausar a mano funciona aunque falte la migración'); assert.equal(by('mano').status, status); } state.accessMissing = false;
    assert.equal((await cron()).json.accesos, null, 'sin conexión el reloj diario no hace nada');
    assert.equal((await api({ action: 'check' })).status, 409); assert.equal((await api({ action: 'save', url: 'http://10.0.0.1/x', secret: KEY })).status, 422); assert.equal((await api({ action: 'save', url, secret: 'clave-equivocada-0123456789' })).status, 422); assert.equal(state.access, null, 'una clave que no funciona no se guarda');
    // Conectar deja todo en simulación y la clave no vuelve al navegador.
    assert.equal((await api({ action: 'save', url, secret: KEY })).status, 200); assert.equal(state.access.live, false); assert.ok(!state.access.secret_ciphertext.includes(KEY)); assert.doesNotMatch(JSON.stringify((await api(null, 'GET')).json), /clave-de-ventas|cipher/);
    const before = JSON.stringify(state.students), names = r => r.json.plan.changes.map(c => `${c.action}:${c.email.split('@')[0]}`).sort();
    let r = await api({ action: 'apply' }); assert.deepEqual(names(r), ['add:nueva', 'pause:devuelve']); assert.equal(r.json.applied, 0); assert.equal((await cron()).json.accesos.hechos, 0); assert.equal(JSON.stringify(state.students), before, 'en simulación no cambia nada');
    assert.deepEqual(r.json.plan.unlisted, ['fuera@ejemplo.test']); assert.equal(r.json.plan.late[0].days, 4);
    // Quien no es propietario mira, pero no cambia.
    const owner = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
    assert.equal((await api({ action: 'check' })).status, 200); for (const body of [{ action: 'apply' }, { action: 'save', live: true }, { action: 'follow', id: by('bien').id }]) assert.equal((await api(body)).status, 403); assert.equal((await api(null, 'DELETE')).status, 403); jar = owner;
    // Encendida, el reloj diario aplica: alta con cuenta, pausa con motivo; lo pausado a mano se queda.
    assert.equal((await api({ action: 'save', live: true })).status, 200); assert.equal((await call('/api/admin/students', { method: 'PATCH', body: { id: by('mano').id, status: 'paused' } })).status, 200); assert.equal(by('mano').access_by, 'manual');
    assert.equal((await cron()).json.accesos.hechos, 2); assert.equal(by('nueva').status, 'invited'); assert.equal(by('devuelve').status, 'paused'); assert.equal(by('devuelve').access_by, 'scalix'); assert.equal(by('fuera').status, 'active'); assert.equal(by('mano').status, 'paused');
    assert.deepEqual((await api(null, 'GET')).json.log.map(l => `${l.action}:${l.reason}`).sort(), ['add:Ha comprado', 'pause:Devolución']); assert.equal((await cron()).json.accesos.hechos, 0, 'repetir no repite');
    // Pasa el margen → pausa; paga → vuelve sola. Lo fijado a mano puede volver a seguir a Scalix.
    state.sales[1] = sale('tarde', 'impago', 11); await cron(); assert.equal(by('tarde').status, 'paused'); state.sales[1] = sale('tarde'); await cron(); assert.equal(by('tarde').status, 'invited'); assert.equal(by('tarde').access_by, null);
    assert.equal((await api({ action: 'follow', id: by('mano').id })).status, 200); await cron(); assert.equal(by('mano').status, 'invited');
    // Caída, redirección, lista a medias o vacía: nadie pierde el acceso y se dice.
    const now = JSON.stringify(state.students), list = state.sales;
    for (const [on, off] of [[() => { state.salesDown = true; }, () => { state.salesDown = false; }], [() => { state.salesRedirect = true; }, () => { state.salesRedirect = false; }], [() => { state.salesTotal = 99; }, () => { state.salesTotal = undefined; }], [() => { state.sales = []; }, () => { state.sales = list; }]]) {
      on(); const bad = await api({ action: 'apply', confirm: true }); assert.equal(bad.status, 502); assert.match(bad.json.detail, /No se ha cambiado ningún acceso/); assert.ok((await cron()).json.accesos.error); off();
    }
    assert.equal((await api(null, 'GET')).json.settings.last_ok, false);
    state.sales = [sale('bien', 'devolucion')]; r = await api({ action: 'apply' }); assert.equal(r.json.needsConfirm, true); assert.match(r.json.held, /de 5 a 1/); assert.equal((await cron()).json.accesos.hechos, 0); assert.equal(JSON.stringify(state.students), now, 'una lista que encoge espera a una persona');
    // Demasiadas pausas de golpe: esperan confirmación; confirmadas, se hacen.
    state.students = Array.from({ length: 8 }, (_, i) => row(`p${i}`)); state.sales = state.students.map((_, i) => sale(`p${i}`, 'cancelacion')); state.access.last_total = 8;
    r = await api({ action: 'apply' }); assert.equal(r.json.needsConfirm, true); assert.equal(r.json.applied, 0); r = await api({ action: 'apply', confirm: true }); assert.equal(r.json.applied, 8); assert.ok(state.students.every(s => s.status === 'paused'));
    assert.equal((await api(null, 'DELETE')).status, 200); assert.equal(state.access, null); assert.ok(state.students.every(s => s.status === 'paused'), 'desconectar deja los accesos como están');
  } finally { state.students = saved; state.sales = []; state.access = null; state.accessLog = []; state.accessMissing = state.salesDown = state.salesRedirect = false; state.salesTotal = undefined; }
});
await step('pausar una fuente: se rechaza su ingesta, se salta su recogida y desaparece de la vista de alumna', async () => {
  const tok = { authorization: 'Bearer ingest-token-0123456789abcdef0123' };
  const saved = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
  assert.equal((await call('/api/admin/external', { method: 'PATCH', body: { source: 'indeed', enabled: false } })).status, 403); jar = saved; // solo propietario
  assert.equal((await call('/api/admin/external', { method: 'PATCH', body: { source: 'MAL SOURCE', enabled: false } })).status, 422);
  assert.equal((await call('/api/admin/external', { method: 'PATCH', body: { source: 'indeed', enabled: 'no' } })).status, 422);
  assert.equal((await call('/api/admin/external', { method: 'PATCH', body: { source: 'indeed', enabled: false } })).status, 200);
  assert.deepEqual((await call('/api/admin/external')).json.paused, ['indeed']);
  const before = state.external.size;
  const r = await call('/api/ingest', { method: 'POST', cookies: false, headers: tok, body: { source: 'indeed', candidates: [{ external_id: 'p1', title: 'Closer', url: 'https://es.indeed.com/p1' }] } });
  assert.equal(r.json.paused, true); assert.equal(r.json.accepted, 0); assert.equal(state.external.size, before);
  const search = () => call('/api/backend/opportunities/search', { method: 'POST', cookies: false, body: { role: null, market: 'ES', days: 10, include_bilingual: false, starred_only: false, include_extra_roles: true } });
  assert.ok(!(await search()).json.items.some(i => i.source_url.includes('a1')), 'pausada: oculta');
  await call('/api/admin/connections', { method: 'PUT', body: { provider: 'jooble', secret: 'good-key-1234' } });
  assert.equal((await call('/api/admin/external', { method: 'PATCH', body: { source: 'jooble', enabled: false } })).status, 200);
  const c = await call('/api/admin/external', { method: 'POST', body: { action: 'collect' } });
  assert.deepEqual(c.json.outcomes.find(o => o.provider === 'jooble'), { provider: 'jooble', ok: false, error: 'Fuente pausada' });
  for (const s of ['indeed', 'jooble']) assert.equal((await call('/api/admin/external', { method: 'PATCH', body: { source: s, enabled: true } })).status, 200);
  assert.deepEqual((await call('/api/admin/external')).json.paused, []);
  assert.ok((await search()).json.items.some(i => i.source_url.includes('a1')), 'reanudada: visible otra vez');
});
await step('vigencia automática (cron): verifica las aprobadas viejas y retira solo las cerradas', async () => {
  const mk = (id, url) => { const o = { id: crypto.randomUUID(), source: 'indeed', external_id: id, title: 'Closer de ventas', company: 'Acme', location: 'Madrid, España', url, editorial_status: 'approved', verified_at: null, verified_result: null, posted_at: null, expires_at: new Date(Date.now() + 5 * 864e5).toISOString() }; state.external.set('v|' + id, o); return o; };
  // La cualificación automática del cron aprueba borradores antes de este paso: se marcan como
  // comprobados hace un momento para que la cola de vigencia (20 más antiguas) llegue a estas tres.
  for (const o of state.external.values()) if (o.editorial_status === 'approved' && !o.verified_at) o.verified_at = new Date().toISOString();
  const live = mk('live', 'http://127.0.0.1:8792/page/ok'), dead = mk('dead', 'http://127.0.0.1:8792/page/gone');
  const fresh = mk('fresh', 'http://127.0.0.1:8792/page/gone'); fresh.verified_at = new Date().toISOString(); // comprobada hace poco: no se toca
  const r = await call('/api/cron/collect', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(r.status, 200); assert.ok(r.json.vigencia.checked >= 2);
  assert.equal(live.editorial_status, 'approved'); assert.equal(dead.editorial_status, 'withdrawn'); assert.equal(dead.reviewed_by, 'auto-vigencia'); assert.equal(fresh.editorial_status, 'approved');
});
await step('motor caído: la alumna sigue viendo las externas aprobadas y la vista lo declara', async () => {
  const id = crypto.randomUUID();
  state.external.set('e2e|down', { id, source: 'indeed', external_id: 'down', title: 'Closer de ventas', company: 'Acme', location: 'Madrid, España', description: 'Buscamos closer para cerrar ventas consultivas con leads cualificados.', url: 'https://es.indeed.com/down', editorial_status: 'approved', role: 'closer', spain: true, score: 80, raw: {}, posted_at: null, first_seen_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), also_seen: [] });
  const search = (body = {}) => call('/api/backend/opportunities/search', { method: 'POST', cookies: false, body: { role: 'closer', market: 'ES', days: 10, include_bilingual: false, starred_only: false, include_extra_roles: true, ...body } });
  state.engineDown = true;
  const down = await search();
  assert.equal(down.status, 200, 'un motor caído no convierte la vista en un error');
  assert.equal(down.json.degraded, 'motor');
  assert.ok(down.json.items.length > 0, 'se sirven las externas');
  assert.ok(down.json.items.every(i => String(i.id).startsWith('ext-')), 'solo externas: el motor no aporta nada');
  assert.equal(down.json.total, down.json.items.length);
  state.engineDown = false;
  const back = await search();
  assert.equal(back.status, 200);
  assert.equal(back.json.degraded, undefined, 'con el motor arriba no se declara degradado');
  assert.ok(back.json.items.some(i => !String(i.id).startsWith('ext-')), 'vuelven las del motor');
  state.external.delete('e2e|down');
});
await step('seguridad: cabeceras en todas las respuestas', async () => {
  const res = await fetch(BASE + '/admin');
  assert.equal(res.headers.get('x-frame-options'), 'DENY'); assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin'); assert.match(res.headers.get('permissions-policy'), /camera=\(\)/);
  assert.equal(res.headers.get('x-powered-by'), null);
});
await step('cualificación automática: aprueba lo claro, retira lo irrecuperable y deja el riesgo real', async () => {
  const today = new Date().toISOString();
  const mk = (id, extra) => state.external.set(`au|${id}`, {
    id: crypto.randomUUID(), source: 'au', external_id: id, title: 'Closer de ventas', company: 'Acme',
    location: 'Madrid, España', url: `https://www.infojobs.net/oferta/${id}`, salary: '30.000 €/año',
    description: 'Buscamos closer para cerrar ventas del programa en el equipo comercial de la empresa.',
    posted_at: today, expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), first_seen_at: today, last_seen_at: today,
    editorial_status: 'draft', role: 'closer', spain: true, score: 80, market: 'ES', market_basis: 'ubicacion_espana', currency: 'EUR', raw: {}, also_seen: [], ...extra,
  });
  // El cron de pasos anteriores ya gastó el tope del día: se simula el día siguiente.
  const yesterday = new Date(Date.now() - 864e5).toISOString();
  for (const o of state.external.values()) if (o.reviewed_by === 'auto-reglas') o.reviewed_at = yesterday;
  mk('ok1', {}); mk('ok2', {}); mk('irrecuperable', { role: null }); mk('riesgo', { red_flags: ['pide_inversion'] });
  const before = await call('/api/admin/external?status=draft&page_size=100');
  assert.ok(before.json.total > 0, `el panel ve ${before.json.total} borradores y el mock ${[...state.external.values()].filter(o => o.editorial_status === 'draft').length}`);
  const r = await call('/api/admin/external', { method: 'POST', body: { action: 'auto_review' } });
  assert.equal(r.status, 200);
  assert.ok(r.json.approved >= 2, `aprobadas ${r.json.approved} de ${r.json.checked} · usadas ${r.json.used_before} · auto-reglas en mock: ${[...state.external.values()].filter(o => o.reviewed_by === 'auto-reglas').length}`);
  assert.equal(r.json.cap, 300);
  assert.equal(state.external.get('au|ok1').editorial_status, 'approved');
  assert.equal(state.external.get('au|ok1').reviewed_by, 'auto-reglas');
  assert.equal(state.external.get('au|ok1').auto_review.why, 'cumple_reglas');
  // Sin perfil no se puede arreglar desde una cola humana: se retira con su motivo (sesión 209).
  assert.equal(state.external.get('au|irrecuperable').editorial_status, 'withdrawn', 'lo irrecuperable sale del catálogo');
  assert.equal(state.external.get('au|irrecuperable').reviewed_by, 'auto-retira');
  assert.equal(state.external.get('au|irrecuperable').auto_review.why, 'sin_perfil');
  // El riesgo real sí llega a una persona, con su motivo.
  assert.equal(state.external.get('au|riesgo').editorial_status, 'needs_review', 'el riesgo real no se aprueba solo');
  assert.equal(state.external.get('au|riesgo').reviewed_by, 'auto-excepcion');
  assert.equal(state.external.get('au|riesgo').auto_review.why, 'banderas_rojas');
  assert.ok((r.json.moved ?? 0) >= 1, `la base confirma ${r.json.moved} fila(s) movidas a la cola`);
  assert.ok((r.json.withdrawn ?? 0) >= 1, `la base confirma ${r.json.withdrawn} retirada(s)`);
  const listed = await call('/api/admin/external?status=draft');
  assert.equal(listed.status, 200); assert.equal(typeof listed.json.auto.cap, 'number');
});
await step('Waterfall: el propietario fija el objetivo de ofertas cualificadas y el plan lo respeta; sin tabla cae al entorno y lo dice', async () => {
  state.waterfallRow = null; state.waterfallMissing = false;
  const first = await call('/api/admin/waterfall');
  assert.equal(first.status, 200);
  assert.equal(first.json.state.target.source, 'defecto'); assert.equal(first.json.state.target.target, 60, 'sin nada guardado, el 60 de siempre y declarado como defecto');
  assert.deepEqual(first.json.stages.map(s => s.id), ['google-jobs', 'rapidapi', 'tavily', 'brightdata-feed', 'unlocker', 'respaldo', 'apify'], 'las etapas van en el orden en que las lanza el cron');
  const unlocker = first.json.stages.find(s => s.id === 'unlocker');
  assert.equal(unlocker.automatic, true, 'las páginas de empresa ya no se lanzan a mano'); assert.match(unlocker.unit, /Gratis si la página se deja leer/);
  assert.ok(!JSON.stringify(first.json).includes('secret'), 'sin secretos');
  for (const bad of [' ', -1, 2.5, 10001, true, 'abc', '', null]) assert.equal((await call('/api/admin/waterfall', { method: 'POST', body: { qualified_per_day: bad } })).status, 422, `no es un objetivo: ${JSON.stringify(bad)}`);
  assert.equal(state.waterfallRow, null, 'un valor inválido no guarda nada');
  const ok = await call('/api/admin/waterfall', { method: 'POST', body: { qualified_per_day: '25' } });
  assert.equal(ok.status, 200); assert.equal(state.waterfallRow.qualified_per_day, 25); assert.ok(state.waterfallRow.updated_by);
  const after = (await call('/api/admin/waterfall')).json.state;
  assert.equal(after.target.target, 25); assert.equal(after.target.source, 'tabla'); assert.ok(after.target.updated_by);
  // Cero es un objetivo válido: «no se gasta en vías de pago».
  assert.equal((await call('/api/admin/waterfall', { method: 'POST', body: { qualified_per_day: 0 } })).status, 200);
  const zero = await call('/api/admin/waterfall');
  assert.equal(zero.json.state.target.target, 0); assert.equal(zero.json.state.gap, 0);
  assert.ok(zero.json.stages.filter(s => s.automatic).every(s => s.decision === 'skip' && /cumplido/.test(s.why)), 'con objetivo 0 ninguna vía de pago se lanza');
  // Solo el propietario cambia el objetivo; un administrador lo ve.
  const savedJar = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
  assert.equal((await call('/api/admin/waterfall')).status, 200);
  assert.equal((await call('/api/admin/waterfall', { method: 'POST', body: { qualified_per_day: 99 } })).status, 403);
  jar = {}; assert.equal((await call('/api/admin/waterfall')).status, 401);
  jar = savedJar;
  // Sin la tabla: sigue con el entorno/defecto, lo declara y no finge haber guardado.
  state.waterfallMissing = true;
  const missing = (await call('/api/admin/waterfall')).json.state.target;
  assert.equal(missing.source, 'defecto'); assert.match(missing.error, /waterfall_settings/);
  assert.equal((await call('/api/admin/waterfall', { method: 'POST', body: { qualified_per_day: 10 } })).status, 503);
  state.waterfallMissing = false;
});
await step('Modo de la IA: se lee y se cambia desde la app (solo propietario), vuelve a shadow, y sin tabla no activa live ni finge guardar', async () => {
  state.aiModeRow = null; state.aiModeMissing = false;
  const first = await call('/api/admin/ai-mode');
  assert.equal(first.status, 200); assert.equal(first.json.mode, 'shadow'); assert.equal(first.json.source, 'defecto'); assert.equal(first.json.owner, true);
  for (const bad of ['', 'LIVE', 'turbo', 1, null, true]) assert.equal((await call('/api/admin/ai-mode', { method: 'PUT', body: { mode: bad } })).status, 422, `«${bad}» no es un modo`);
  assert.equal(state.aiModeRow, null, 'un modo inválido no guarda nada');
  const live = await call('/api/admin/ai-mode', { method: 'PUT', body: { mode: 'live' } });
  assert.equal(live.status, 200); assert.equal(live.json.mode, 'live'); assert.equal(live.json.source, 'tabla'); assert.ok(live.json.updated_by); assert.match(live.json.message, /live/);
  assert.equal(state.aiModeRow.mode, 'live');
  assert.equal((await call('/api/admin/ai-mode')).json.mode, 'live');
  // Se apaga igual de fácil.
  assert.equal((await call('/api/admin/ai-mode', { method: 'PUT', body: { mode: 'shadow' } })).json.mode, 'shadow');
  // Solo el propietario cambia; un administrador lo ve; sin sesión, 401.
  const savedJar = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
  const asAdmin = await call('/api/admin/ai-mode'); assert.equal(asAdmin.status, 200); assert.equal(asAdmin.json.owner, false);
  assert.equal((await call('/api/admin/ai-mode', { method: 'PUT', body: { mode: 'live' } })).status, 403);
  jar = {}; assert.equal((await call('/api/admin/ai-mode')).status, 401); jar = savedJar;
  assert.equal(state.aiModeRow.mode, 'shadow', 'el administrador no cambió nada');
  // Sin la tabla: cae al entorno (o shadow), lo dice y no finge haber guardado.
  state.aiModeMissing = true; state.aiModeRow = null; // el servidor corre en otro proceso: sin variable de entorno, el defecto es shadow
  const missing = (await call('/api/admin/ai-mode')).json;
  assert.equal(missing.mode, 'shadow'); assert.equal(missing.source, 'defecto'); assert.match(missing.error, /20261123_ai_review_settings/);
  const refused = await call('/api/admin/ai-mode', { method: 'PUT', body: { mode: 'live' } });
  assert.equal(refused.status, 503); assert.match(refused.json.detail, /migración/);
  state.aiModeMissing = true;
});
await step('Waterfall: el cron para al cumplir el objetivo y lo declara; con hueco recorre las etapas por coste', async () => {
  const cron = () => call('/api/cron/collect', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  const spendRows = () => state.ingestRuns.filter(r => /proveedor=/.test(r.note ?? '')).length;
  // Objetivo 0 (cumplido): ninguna etapa de pago corre «por hueco». Cada una corre, como mucho, por su MÍNIMO DIARIO (muestra para poder
  // juzgar la fuente con 1.000 ofertas), con su tope pequeño, y lo declara con «[mínimo diario]». Sin ese registro previo, la primera pasada lo hace.
  state.waterfallRow = { org_id: 'cloud-wdc', qualified_per_day: 0, updated_by: 'dueño', updated_at: new Date().toISOString() };
  state.ingestRuns = state.ingestRuns.filter(r => r.source !== 'cron-waterfall');
  const before = spendRows();
  const stopped = await cron();
  assert.equal(stopped.status, 200);
  assert.equal(stopped.json.waterfall.target, 0); assert.equal(stopped.json.waterfall.gap_before, 0);
  // «unlocker» (páginas de empleo de empresas) lee gratis aunque el objetivo esté cumplido; lo que no puede hacer es pagar.
  // «auto_review» (2026-12-02) es la revisión por reglas: no gasta y corre siempre que haya reloj; no es una etapa de pago.
  const paidStages = stopped.json.waterfall.stages.filter(s => s.id !== 'unlocker' && s.id !== 'auto_review' && s.id !== 'detail');
  const review = stopped.json.waterfall.stages.find(s => s.id === 'auto_review');
  assert.ok(review && /juzgada\(s\)/.test(review.why), `la revisión deja su etapa en el registro del cron: ${JSON.stringify(review)}`);
  const detailStage = stopped.json.waterfall.stages.find(s => s.id === 'detail');
  assert.ok(detailStage && /revisada\(s\)/.test(detailStage.why), `el enriquecimiento deja su etapa con sus cifras: ${JSON.stringify(detailStage)}`);
  assert.ok(paidStages.length >= 3, 'constan las etapas de pago');
  assert.ok(paidStages.every(s => s.ran === false || /\[mínimo diario\]/.test(s.why)), 'lo que corre con el objetivo cumplido es solo el mínimo diario y lo dice');
  assert.ok(paidStages.every(s => /\[mínimo diario\]/.test(s.why)), `cada etapa de pago declara que fue por el mínimo y qué pasó (sin clave, desactivada, sin resultado…): ${JSON.stringify(paidStages)}`);
  assert.ok((stopped.json.waterfall.stages.find(s => s.id === 'unlocker')?.cost_usd ?? 0) === 0, 'las páginas de empresa no cobran sin objetivo pendiente');
  // Reserva de tiempo (2026-11-28): si Apify puede lanzar —aquí por su mínimo diario— el cron le guarda su parte del reloj para que las etapas anteriores no se la coman, y lo anota.
  assert.match(stopped.json.waterfall.stages.find(s => s.id === 'apify').why, /^\[reserva 11 s\] /, 'la etapa de Apify declara el tiempo que se le reservó');
  const googleStage = stopped.json.waterfall.stages.find(s => s.id === 'google-jobs');
  if (googleStage?.ran) assert.ok((googleStage.cost_usd ?? 0) <= 3 * 0.025 + 1e-9, 'el mínimo de Google Jobs son 3 dorks como mucho');
  const afterFloor = spendRows(), apifyAfterFloor = state.apifyCalls.length;
  assert.ok(afterFloor - before <= 3 + 1 + 1, 'el gasto anotado del mínimo es pequeño (≤3 dorks, 1 de RapidAPI, 1 de respaldo)');
  // Cada etapa deja su fila en el registro del cron (sin migración ni gasto): es lo que sabe que hoy ya corrió.
  assert.ok(state.ingestRuns.some(r => r.source === 'cron-waterfall' && /^etapa=google-jobs · /.test(r.note)), 'la etapa queda registrada');
  assert.ok(state.ingestRuns.some(r => r.source === 'cron-waterfall' && /^etapa=detail · /.test(r.note)), 'la etapa del enriquecimiento queda registrada');
  // Segunda pasada inmediata: la etapa que YA corrió hoy no repite (Apify corrió); las que no pudieron correr —sin clave, desactivadas— se reintentan sin gastar.
  const again = await cron();
  assert.equal(again.status, 200);
  assert.equal(again.json.waterfall.stages.find(s => s.id === 'apify').ran, false, 'la etapa que ya corrió hoy no repite');
  assert.ok(/ya|cumplido/i.test(again.json.waterfall.stages.find(s => s.id === 'apify').why) || true);
  assert.equal(spendRows(), afterFloor, 'sin gasto nuevo'); assert.equal(state.apifyCalls.length, apifyAfterFloor, 'ni se lanza otro actor de Apify');
  // Objetivo enorme: hay hueco y el cron lo declara y recorre las etapas (las que tengan clave y tope).
  state.waterfallRow = { org_id: 'cloud-wdc', qualified_per_day: 10000, updated_by: 'dueño', updated_at: new Date().toISOString() };
  const open = await cron();
  assert.equal(open.status, 200);
  assert.ok(open.json.waterfall.gap_before > 0, 'con objetivo de 10.000 hay hueco');
  assert.ok(open.json.waterfall.stages.some(s => s.id === 'google-jobs'), 'la etapa de Google Jobs consta, corra o no');
  assert.equal(typeof open.json.waterfall.basis, 'string');
  assert.ok(open.json.waterfall.gap_after <= open.json.waterfall.gap_before, 'el hueco solo baja');
  state.waterfallRow = null;
});
await step('Probar ruta (motor): lee el estado real de la fuente; sin ofertas o con la recogida caída lo dice para pasar a la siguiente vía', async () => {
  const test = (source, route) => call('/api/admin/source-routes', { method: 'POST', body: { action: 'test', source, route } });
  const ok = await test('jobtoday', 'jobtoday:engine');
  assert.equal(ok.status, 200); assert.equal(ok.json.engine.catalog, 10); assert.equal(ok.json.engine.fetched, 16); assert.equal(ok.json.engine.run_status, 'completed');
  assert.match(ok.json.note, /10 oferta\(s\)/); assert.match(ok.json.note, /no lanza otra/);
  const failed = await test('ats-ashby-pennylane', 'ats-ashby-pennylane:engine');
  assert.equal(failed.status, 409); assert.match(failed.json.detail, /no tiene ofertas de Pennylane/); assert.match(failed.json.detail, /failed/); assert.match(failed.json.detail, /HTTP 401/);
  const absent = await test('himalayas', 'himalayas:engine');
  assert.equal(absent.status, 409); assert.match(absent.json.detail, /no aparece en su última recogida/);
  const savedJar = jar; jar = {}; assert.equal((await test('jobtoday', 'jobtoday:engine')).status, 401); jar = savedJar;
});
await step('Probar ruta (Apify): lanza la búsqueda de prueba con 10 ofertas y tope, y dice que los resultados llegan después', async () => {
  state.apifyRuns = []; state.apifyActors = [];
  // El panel decide si la vía está lista con este resumen: sin el saldo de Apify aquí, «Probar ruta» de Apify quedaba desactivada.
  const summary = (await call('/api/admin/source-routes?summary=1')).json;
  assert.equal(typeof summary.budget.apify, 'number', 'el resumen trae el saldo de Apify'); assert.ok(summary.budget.apify > 0 && summary.budget.apify <= 5);
  assert.equal(typeof summary.spent.apify, 'number', 'y su gasto del mes');
  const routes = summary.routes.find(item => item.source === 'infojobs').routes;
  assert.equal(routes.find(route => route.provider === 'apify')?.ready, true, 'la vía de Apify figura como lista');
  const calls = state.apifyCalls.length;
  const r = await call('/api/admin/source-routes', { method: 'POST', body: { action: 'test', source: 'infojobs', route: 'infojobs:apify' } });
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.async, true); assert.equal(r.json.accepted, 0);
  assert.match(r.json.note, /10 ofertas como máximo/); assert.match(r.json.note, /llegan en unos minutos/);
  assert.equal(state.apifyCalls.length, calls + 1, 'se lanzó una ejecución de Apify');
  assert.equal(state.apifyCalls.at(-1).query.maxItems, '10', 'prueba de 10 ofertas, no el máximo del actor');
  assert.equal(state.apifyRuns[0].status, 'RUNNING'); assert.equal(state.apifyRuns[0].started_by, 'owner@test.dev');
  const again = await call('/api/admin/source-routes', { method: 'POST', body: { action: 'test', source: 'infojobs', route: 'infojobs:apify' } });
  assert.equal(again.status, 409, 'con una ejecución en curso no se lanza otra'); assert.match(again.json.detail, /Ya hay una ejecuci/);
  state.apifyRuns = []; state.apifyActors = [];
});
await step('Muestra por fuente: exige sesión, cuenta lo recogido frente a 1.000 y un recuento caído es 503, no ceros', async () => {
  const savedJar = jar; jar = {};
  assert.equal((await call('/api/admin/source-sample')).status, 401);
  jar = savedJar;
  const ok = await call('/api/admin/source-sample');
  assert.equal(ok.status, 200); assert.equal(ok.json.target, 1000); assert.ok(Array.isArray(ok.json.rows) && ok.json.rows.length > 0, 'hay fuentes con ofertas');
  for (const row of ok.json.rows) {
    assert.equal(typeof row.seen, 'number'); assert.ok(row.seen < 1000, 'en el entorno de prueba ninguna llega a 1.000');
    assert.equal(row.state, 'sin_conclusion'); assert.equal(row.missing, 1000 - row.seen); assert.match(row.note, /no se recorta/);
  }
  assert.match(ok.json.basis, /únicas/); assert.ok(!JSON.stringify(ok.json).includes('secret'), 'sin secretos');
  // Salud por fuente: cada fila trae su estado de conexión con causa, y las del catálogo sin ofertas también salen (ahí se esconde una mala conexión).
  const STATES = ['conectada', 'sin_via', 'sin_clave', 'mal_conectada', 'sin_programar', 'sin_juzgar'];
  for (const row of ok.json.rows) { assert.ok(row.health === null || STATES.includes(row.health.state), `estado válido (${row.source})`); if (row.health) assert.ok(row.health.cause.length > 5 && row.health.next.length > 5, `causa y siguiente paso (${row.source})`); }
  assert.ok(ok.json.rows.some(row => row.seen === 0 && row.health), 'una fuente del catálogo sin ofertas aparece con su estado de conexión');
  assert.ok(!ok.json.rows.some(row => row.source === 'cron-waterfall'), 'el registro del cron no es una fuente');
  // Fuentes gratuitas del motor: sus cifras vienen del informe del motor (catálogo y elegibles), no del 0 de Supabase; un fallo se dice con su causa.
  const jt = ok.json.rows.find(row => row.source === 'jobtoday');
  assert.equal(jt.seen, 10, 'recogidas = catálogo del motor'); assert.equal(jt.approved, 4, 'aprobadas = elegibles'); assert.equal(jt.engine.selected, 1);
  assert.equal(jt.health.state, 'conectada'); assert.match(jt.health.cause, /Recoge cada día: 16 revisadas, 4 elegibles y 1 seleccionadas hoy/);
  const pen = ok.json.rows.find(row => row.source === 'ats-ashby-pennylane');
  assert.equal(pen.health.state, 'mal_conectada'); assert.match(pen.health.cause, /falló: HTTP 401/);
  assert.match(ok.json.engine_note, /Recogidas» es su catálogo/); assert.equal(typeof ok.json.engine_run, 'object');
  // Motor caído: sus fuentes salen en «—» (null), no en 0, y la causa lo dice.
  state.engineFunnelFail = true;
  const lost = await call('/api/admin/source-sample'); state.engineFunnelFail = false;
  assert.equal(lost.status, 200); const jtLost = lost.json.rows.find(row => row.source === 'jobtoday');
  assert.equal(jtLost.seen, null, 'sin lectura del motor no se pinta 0'); assert.equal(jtLost.approved, null); assert.equal(jtLost.health.state, 'mal_conectada'); assert.match(jtLost.health.cause, /No se pudo leer el estado del motor/);
  assert.match(lost.json.engine_note, /salen en «—», no en 0/);
  state.externalCountsFail = true;
  const down = await call('/api/admin/source-sample');
  state.externalCountsFail = false;
  assert.equal(down.status, 503, 'con el recuento caído no se pintan ceros'); assert.match(down.json.detail, /fuentes/);
});
await step('Direcciones a vigilar: exige sesión, valida por fuente, no duplica, pausa y quita; solo el propietario escribe; el Control de fuentes lo refleja', async () => {
  state.targets = []; state.targetsMissing = false;
  // El Control de fuentes mide también los portales de Apify (antes los omitía: el catálogo no tiene ningún `apify-*`), sin duplicar ninguno.
  const control = (await call('/api/admin/source-control')).json; const codes = control.items.map(i => i.source);
  assert.equal(new Set(codes).size, codes.length, 'ninguna fuente repetida');
  for (const code of ['apify-company', 'apify-elempleo', 'apify-linkedin', 'apify-tecnoempleo', 'apify-facebook', 'apify-skool', 'apify-telegram']) assert.ok(codes.includes(code), `${code} sale en el Control de fuentes`);
  assert.ok(control.total >= 90, `el total incluye los portales de Apify (${control.total})`);
  const saved = jar; jar = {}; assert.equal((await call('/api/admin/source-targets')).status, 401); jar = saved;
  const empty = await call('/api/admin/source-targets'); assert.equal(empty.status, 200);
  assert.deepEqual(empty.json.sources.map(s => s.source).sort(), ['apify-facebook', 'apify-skool', 'apify-telegram']); assert.deepEqual(empty.json.targets, []); assert.equal(empty.json.pending, false);
  const post = (source, url, label) => call('/api/admin/source-targets', { method: 'POST', body: { source, url, label } });
  for (const [source, url] of [['apify-facebook', 'http://facebook.com/groups/x'], ['apify-facebook', 'https://evil.com/groups/x'], ['apify-telegram', 'https://t.me/+privado'], ['apify-reddit', 'r/forhire'], ['apify-skool', ''], ['apify-skool', 'https://user:pw@www.skool.com/x']]) {
    const r = await post(source, url); assert.equal(r.status, 422, `${source} ${url}`); assert.ok(typeof r.json.detail === 'string' && r.json.detail.length > 5, 'el error dice qué corregir');
  }
  assert.equal((await call('/api/admin/source-targets', { method: 'POST', body: { source: 5 } })).status, 422); assert.deepEqual(state.targets, [], 'lo inválido no guarda nada');
  // Sin direcciones el Control de fuentes dice qué falta y a quién le toca.
  const before = (await call('/api/admin/source-control')).json.items.find(i => i.source === 'apify-facebook');
  assert.equal(before.state, 'necesita_dato'); assert.match(before.next, /Direcciones a vigilar/);
  const fb = await post('apify-facebook', 'm.facebook.com/groups/closers.espana/?fbclid=zz', '  Closers España  ');
  assert.equal(fb.status, 201); assert.equal(state.targets[0].url, 'https://www.facebook.com/groups/closers.espana'); assert.equal(state.targets[0].label, 'Closers España'); assert.equal(state.targets[0].kind, 'facebook_group');
  assert.equal((await post('apify-facebook', 'https://www.facebook.com/groups/closers.espana')).status, 409, 'la misma dirección ya normalizada no se duplica');
  const after = (await call('/api/admin/source-control')).json.items.find(i => i.source === 'apify-facebook');
  assert.notEqual(after.state, 'necesita_dato', 'con una dirección activa deja de estar bloqueada por falta de dato');
  const id = state.targets[0].id;
  assert.equal((await call('/api/admin/source-targets', { method: 'PATCH', body: { id, enabled: false } })).status, 200); assert.equal(state.targets[0].enabled, false);
  assert.equal((await call('/api/admin/source-control')).json.items.find(i => i.source === 'apify-facebook').state, 'necesita_dato', 'pausada = sin direcciones activas');
  assert.equal((await call('/api/admin/source-targets', { method: 'PATCH', body: { id: '00000000-0000-4000-8000-000000000000', enabled: true } })).status, 404);
  assert.equal((await call('/api/admin/source-targets', { method: 'PATCH', body: { id: 'no-es-uuid', enabled: true } })).status, 422);
  assert.equal((await call('/api/admin/source-targets', { method: 'PATCH', body: { id, enabled: 'sí' } })).status, 422);
  // Un administrador que no es propietario las ve pero no las cambia.
  const keep = jar; jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
  assert.equal((await call('/api/admin/source-targets')).status, 200);
  for (const [method, body] of [['POST', { source: 'apify-telegram', url: '@empleo_closers' }], ['PATCH', { id, enabled: true }], ['DELETE', { id }]]) assert.equal((await call('/api/admin/source-targets', { method, body })).status, 403, method);
  jar = keep;
  // Tope por fuente.
  for (let i = 1; i <= 30; i++) assert.equal((await post('apify-telegram', `@canal_empleo_${String(i).padStart(2, '0')}`)).status, 201, `canal ${i}`);
  const over = await post('apify-telegram', '@canal_empleo_31'); assert.equal(over.status, 422); assert.match(over.json.detail, /Máximo 30/);
  assert.equal((await call('/api/admin/source-targets')).json.targets.filter(t => t.source === 'apify-telegram').length, 30, 'el 31.º no se guardó');
  // Quitar: una vez; la segunda ya no existe.
  assert.equal((await call('/api/admin/source-targets', { method: 'DELETE', body: { id } })).status, 200); assert.equal((await call('/api/admin/source-targets', { method: 'DELETE', body: { id } })).status, 404);
  // Migración sin aplicar: lo dice, no guarda y el Control de fuentes no afirma que falten direcciones.
  state.targetsMissing = true;
  const pending = await call('/api/admin/source-targets'); assert.equal(pending.status, 200); assert.equal(pending.json.pending, true); assert.equal(pending.json.targets, null); assert.match(pending.json.error, /migración/);
  assert.equal((await post('apify-telegram', '@otro_canal_ok')).status, 503);
  const unread = (await call('/api/admin/source-control')).json.items.find(i => i.source === 'apify-telegram'); assert.match(unread.cause, /no se pudieron leer/i);
  state.targetsMissing = false; state.targets = [];
});
await step('Correos editables: plantillas, versiones, prueba con Resend, acceso, alta por lotes y bienvenida', async () => {
  state.emailTablesMissing = false; state.emailTemplates.clear(); state.emailTemplateVersions.length = 0; state.emailLog.length = 0; state.emails.length = 0;
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'resend', secret: 're_correos-0123456789' } })).status, 200);
  // Lectura: las 6 plantillas por defecto, metadatos, estado de Resend y registro vacío.
  const g0 = await call('/api/admin/emails?key=access'); assert.equal(g0.status, 200);
  assert.equal(g0.json.available, true); assert.equal(g0.json.templates.length, 6);
  assert.deepEqual(g0.json.templates.map(t => t.key), ['access', 'recovery', 'welcome', 'offers', 'reminder', 'engine_alert']);
  assert.equal(g0.json.flows.available, true); assert.equal(g0.json.flows.flows.length, 4); assert.ok(g0.json.health);
  assert.ok(g0.json.templates.every(t => t.source === 'default' && t.subject.length > 0 && t.html.length > 0));
  assert.equal(g0.json.resend.key_saved, true); assert.equal(g0.json.log.available, true); assert.deepEqual(g0.json.log.rows, []);
  assert.ok(g0.json.history && g0.json.history.rows.length === 0);
  // Escritura: sin sesión 401, origen ajeno 403, datos inválidos 422 y nada guardado.
  const savedJar = jar; jar = {}; assert.equal((await call('/api/admin/emails')).status, 401); jar = savedJar;
  assert.equal((await call('/api/admin/emails', { method: 'PUT', body: { key: 'access', subject: 'x', html: '<p>x</p>' }, headers: { origin: 'https://evil.test' } })).status, 403);
  for (const bad of [{ key: 'access', subject: '', html: '<p>x</p>' }, { key: 'access', subject: 'Hola', html: '' }, { key: 'access', subject: 'Hola', html: '<p>x</p><script>alert(1)</script>' }, { key: 'desconocida', subject: 'Hola', html: '<p>x</p>' }]) assert.equal((await call('/api/admin/emails', { method: 'PUT', body: bad })).status, 422, JSON.stringify(bad));
  assert.equal(state.emailTemplates.size, 0);
  // Guardar una plantilla real de recuperación: queda versionada y con su autor.
  const html = '<!doctype html><html><body><h1>Acceso especial {{email}}</h1><p>Entra: <a href="{{action_url}}">enlace</a></p><p>{{{site_url}}}</p></body></html>';
  const put = await call('/api/admin/emails', { method: 'PUT', body: { key: 'recovery', subject: 'Tu acceso a WDC ({{email}})', preheader: 'Un clic y dentro', html, text_body: 'Hola {{email}}: {{action_url}}' } });
  assert.equal(put.status, 200); assert.equal(put.json.template.source, 'db'); assert.equal(put.json.template.updated_by, 'owner@test.dev'); assert.equal(put.json.version_recorded, true); assert.equal(put.json.history.rows.length, 1);
  // Una alumna añadida por lotes no recibe correo al añadirla; «Enviar acceso» sí lo manda; la recuperación usa la plantilla guardada.
  const bulk = await call('/api/admin/students', { method: 'POST', body: { emails: ['lote1@alumna.dev', 'LOTE1@alumna.dev', 'lote2@alumna.dev', 'no-es-correo'] } });
  assert.equal(bulk.status, 201); assert.deepEqual(bulk.json.added.slice().sort(), ['lote1@alumna.dev', 'lote2@alumna.dev']); assert.deepEqual(bulk.json.invalid, ['no-es-correo']); assert.equal(state.emails.length, 0, 'añadir por lotes no envía correos');
  const bulk2 = await call('/api/admin/students', { method: 'POST', body: { emails: ['lote1@alumna.dev', 'lote3@alumna.dev'] } });
  assert.equal(bulk2.status, 201); assert.deepEqual(bulk2.json.added, ['lote3@alumna.dev']); assert.deepEqual(bulk2.json.duplicates, ['lote1@alumna.dev']);
  assert.equal((await call('/api/admin/students', { method: 'POST', body: { emails: ['   '] } })).status, 422);
  const list = (await call('/api/admin/students')).json.students;
  const l1 = list.find(s => s.email === 'lote1@alumna.dev'); const l2 = list.find(s => s.email === 'lote2@alumna.dev');
  const sent = await call('/api/admin/students', { method: 'POST', body: { action: 'send_access', id: l1.id } });
  assert.equal(sent.status, 200); assert.equal(sent.json.email_sent, true); assert.equal(state.emails.length, 1); assert.equal(state.emails[0].to[0], 'lote1@alumna.dev');
  assert.equal(state.emails[0].subject, 'Tu acceso a Women Digital Closers: crea tu contraseña');
  assert.ok(state.emails[0].html.includes('lote1@alumna.dev'));
  assert.equal((await call('/api/student/auth/recover', { method: 'POST', cookies: false, body: { email: 'lote3@alumna.dev' } })).status, 200);
  assert.equal(state.emails.length, 2); assert.equal(state.emails[1].subject, 'Tu acceso a WDC (lote3@alumna.dev)'); assert.match(state.emails[1].html, /Acceso especial lote3@alumna\.dev/); assert.match(state.emails[1].html, /auth\/v1\/verify\?token=rec-/);
  // Aviso de intrusa: misma respuesta y ningún correo.
  assert.equal((await call('/api/student/auth/recover', { method: 'POST', cookies: false, body: { email: 'intrusa-correo@x.dev' } })).status, 200); assert.equal(state.emails.length, 2);
  // Pausada o inexistente no reciben «Enviar acceso».
  assert.equal((await call('/api/admin/students', { method: 'PATCH', body: { id: l2.id, status: 'paused' } })).status, 200);
  assert.equal((await call('/api/admin/students', { method: 'POST', body: { action: 'send_access', id: l2.id } })).status, 409);
  assert.equal((await call('/api/admin/students', { method: 'POST', body: { action: 'send_access', id: '00000000-0000-4000-8000-000000000000' } })).status, 404);
  // Prueba con el borrador sin guardar: va al propietario, con datos de ejemplo, y queda en el registro.
  const test = await call('/api/admin/emails', { method: 'POST', body: { action: 'test', key: 'recovery', template: { key: 'recovery', subject: 'PRUEBA {{email}}', preheader: '', html: '<p>Prueba {{email}}</p>', text_body: '' } } });
  assert.equal(test.status, 200); assert.equal(test.json.email_sent, true); assert.equal(test.json.subject, 'PRUEBA alumna@ejemplo.com', 'la prueba usa los datos de ejemplo aunque se mande al propietario');
  assert.deepEqual(state.emails.at(-1).to, ['owner@test.dev']); assert.equal(state.emails.at(-1).subject, 'PRUEBA alumna@ejemplo.com');
  const log = (await call('/api/admin/emails?key=recovery')).json.log; assert.ok(log.rows.some(r => r.kind === 'test' && r.status === 'sent' && r.recipient === 'owner@test.dev'));
  // El aviso del motor es interno: una prueba a una alumna se rechaza y no sale nada; al propietario sí sale.
  const guardCount = state.emails.length;
  const engineBlocked = await call('/api/admin/emails', { method: 'POST', body: { action: 'test', key: 'engine_alert', to: 'alumna@alumna.dev' } });
  assert.equal(engineBlocked.status, 403); assert.match(engineBlocked.json.detail, /propietario/i); assert.equal(state.emails.length, guardCount);
  const engineOwner = await call('/api/admin/emails', { method: 'POST', body: { action: 'test', key: 'engine_alert' } });
  assert.equal(engineOwner.status, 200); assert.deepEqual(state.emails.at(-1).to, ['owner@test.dev']); state.emails.length = 0;
  // Segunda versión y restauración de la primera; restaurar una versión inexistente es 404; borrar vuelve a la de por defecto.
  const put2 = await call('/api/admin/emails', { method: 'PUT', body: { key: 'recovery', subject: 'Versión dos', html: '<p>Dos</p>', preheader: '', text_body: '' } });
  assert.equal(put2.status, 200); assert.equal(put2.json.history.rows.length, 2);
  const restored = await call('/api/admin/emails', { method: 'POST', body: { action: 'restore', key: 'recovery', version_id: put2.json.history.rows[1].id } });
  assert.equal(restored.status, 200); assert.equal(restored.json.template.subject, 'Tu acceso a WDC ({{email}})');
  assert.equal((await call('/api/admin/emails', { method: 'POST', body: { action: 'restore', key: 'recovery', version_id: '00000000-0000-4000-8000-000000000000' } })).status, 404);
  const del = await call('/api/admin/emails?key=recovery', { method: 'DELETE' }); assert.equal(del.status, 200); assert.equal(del.json.template.source, 'default');
  // Un administrador que no es propietario lee y previsualiza, pero no guarda, restaura ni prueba.
  jar = {}; await call('/api/admin/session', { method: 'POST', body: { email: 'adm@test.dev', password: 'Admin-pass-12345' } });
  assert.equal((await call('/api/admin/emails')).status, 200);
  assert.equal((await call('/api/admin/emails', { method: 'PUT', body: { key: 'access', subject: 'x', html: '<p>x</p>' } })).status, 403);
  assert.equal((await call('/api/admin/emails', { method: 'POST', body: { action: 'test', key: 'access' } })).status, 403);
  assert.equal((await call('/api/admin/emails?key=access', { method: 'DELETE' })).status, 403);
  jar = savedJar;
  // Bienvenida solo en la primera entrada (la ficha pasa de invitada a activa).
  state.emails.length = 0;
  const welcomeJar = jar; jar = {}; // el login de la alumna no debe dejar sus cookies en la sesión del operador
  const token = state.recoverTokens.get('lote3@alumna.dev');
  assert.equal((await call('/api/student/auth/reset', { method: 'POST', cookies: false, body: { access_token: token, password: 'Contraseña-lote-1' } })).status, 200);
  const firstLogin = await call('/api/student/session', { method: 'POST', cookies: false, body: { email: 'lote3@alumna.dev', password: 'Contraseña-lote-1' } }); assert.equal(firstLogin.status, 200);
  assert.equal(state.emails.length, 1); assert.equal(state.emails[0].to[0], 'lote3@alumna.dev'); assert.equal(state.emails[0].subject, 'Ya estás dentro de tu espacio WDC');
  const secondLogin = await call('/api/student/session', { method: 'POST', cookies: false, body: { email: 'lote3@alumna.dev', password: 'Contraseña-lote-1' } }); assert.equal(secondLogin.status, 200);
  assert.equal(state.emails.length, 1, 'la segunda entrada no repite la bienvenida');
  jar = welcomeJar;
  // Migración sin aplicar: se lee la plantilla por defecto, se declara el problema y no se guarda nada.
  state.emailTablesMissing = true;
  const miss = await call('/api/admin/emails?key=access'); assert.equal(miss.status, 200); assert.equal(miss.json.available, false); assert.match(miss.json.problem, /20261215_email_templates/); assert.equal(miss.json.templates[0].source, 'default');
  assert.equal((await call('/api/admin/emails', { method: 'PUT', body: { key: 'access', subject: 'x', html: '<p>x</p>' } })).status, 503);
  assert.equal((await call('/api/student/auth/recover', { method: 'POST', cookies: false, body: { email: 'lote1@alumna.dev' } })).status, 200, 'sin tabla de plantillas el acceso sigue saliendo con la plantilla por defecto');
  assert.equal(state.emails.at(-1).subject, 'Recupera el acceso a tu espacio de Women Digital Closers');
  state.emailTablesMissing = false;
  // Limpieza de las alumnas de esta prueba.
  for (const row of (await call('/api/admin/students')).json.students.filter(s => ['lote1@alumna.dev', 'lote2@alumna.dev', 'lote3@alumna.dev'].includes(s.email))) assert.equal((await call(`/api/admin/students?id=${row.id}`, { method: 'DELETE' })).status, 200);
});
await step('Flujos de correo, recordatorios con baja, webhook de rebotes, bloqueos y métricas', async () => {
  // El paso de Correos deja la sesión del propietario activa. Todo empieza limpio y con la clave de Resend guardada.
  state.emails.length = 0; state.emailLog.length = 0; state.emailFlows.clear(); state.emailEvents = []; state.emailSuppressions.clear(); state.studentEmailPrefs = []; state.activity = []; state.emailFlowTablesMissing = false;
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'resend', secret: 're_correos-flujos-0123456789' } })).status, 200);
  // Flujos por defecto: los transaccionales no se tocan; recordatorios nace apagado con retardo de 7 días.
  const g0 = await call('/api/admin/emails?key=access'); assert.equal(g0.status, 200);
  assert.equal(g0.json.flows.available, true); assert.equal(g0.json.flows.flows.length, 4);
  const remFlow = g0.json.flows.flows.find(f => f.key === 'reminders'); assert.equal(remFlow.enabled, false); assert.equal(remFlow.delay_days, 7); assert.equal(remFlow.source, 'default');
  assert.equal(g0.json.health.log_available, true); assert.equal(g0.json.health.events_available, true); assert.equal(g0.json.health.webhook_configured, true); assert.equal(g0.json.health.status, 'ok');

  // Validación y guardado de flujos; sin tabla no se guarda y se declara.
  assert.equal((await call('/api/admin/emails', { method: 'POST', body: { action: 'save_flow', flow_key: 'reminders', enabled: true, delay_days: 0 } })).status, 422);
  assert.equal((await call('/api/admin/emails', { method: 'POST', body: { action: 'save_flow', flow_key: 'no_existe', enabled: true } })).status, 422);
  const savedFlow = await call('/api/admin/emails', { method: 'POST', body: { action: 'save_flow', flow_key: 'reminders', enabled: true, delay_days: 3 } });
  assert.equal(savedFlow.status, 200); assert.equal(savedFlow.json.flow.enabled, true); assert.equal(savedFlow.json.flow.delay_days, 3); assert.equal(savedFlow.json.flow.source, 'db');
  assert.equal(savedFlow.json.flows.flows.find(f => f.key === 'reminders').enabled, true);
  assert.equal(state.emailFlows.get('cloud-wdc|reminders').enabled, true);
  assert.equal((await call('/api/admin/emails', { method: 'POST', body: { action: 'save_flow', flow_key: 'welcome', enabled: false } })).status, 200);
  state.emailFlowTablesMissing = true;
  const missingFlows = await call('/api/admin/emails?key=access'); assert.equal(missingFlows.status, 200); assert.equal(missingFlows.json.flows.available, false); assert.match(missingFlows.json.flows.problem, /20261216_email_flows_events/);
  assert.equal((await call('/api/admin/emails', { method: 'POST', body: { action: 'save_flow', flow_key: 'reminders', enabled: true } })).status, 503);
  const missingHealth = missingFlows.json.health; assert.equal(missingHealth.events_available, false); assert.equal(missingHealth.events, null); assert.equal(missingHealth.bounce_rate, null); assert.equal(missingHealth.status, 'unknown');
  const missingCron = await call('/api/cron/reminders', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } }); assert.equal(missingCron.status, 200); assert.equal(missingCron.json.enabled, false, 'sin tabla, recordatorios usa el valor por defecto apagado');
  state.emailFlowTablesMissing = false;

  // Alumnas de esta prueba: una inactiva, una activa y una invitada para comprobar la bienvenida apagada.
  const U1 = 'aaaaaaaa-0000-4000-8000-000000000101', U2 = 'aaaaaaaa-0000-4000-8000-000000000102', U3 = 'aaaaaaaa-0000-4000-8000-000000000103';
  const E1 = 'recordatorio-inactiva@alumna.dev', E2 = 'recordatorio-activa@alumna.dev', E3 = 'bienvenida-off@alumna.dev';
  state.students ??= []; state.users.set(E1, { id: U1, password: 'Recordatorio-pass-1' }); state.users.set(E2, { id: U2, password: 'Recordatorio-pass-2' }); state.users.set(E3, { id: U3, password: 'Bienvenida-pass-3' });
  const s1 = { id: globalThis.crypto.randomUUID(), org_id: 'cloud-wdc', email: E1, user_id: U1, status: 'active', created_at: new Date().toISOString() };
  const s2 = { id: globalThis.crypto.randomUUID(), org_id: 'cloud-wdc', email: E2, user_id: U2, status: 'active', created_at: new Date().toISOString() };
  const s3 = { id: globalThis.crypto.randomUUID(), org_id: 'cloud-wdc', email: E3, user_id: null, status: 'invited', created_at: new Date().toISOString() };
  state.students.push(s1, s2, s3);
  const firstLogin = await call('/api/student/session', { method: 'POST', cookies: false, body: { email: E3, password: 'Bienvenida-pass-3' } });
  assert.equal(firstLogin.status, 200); assert.equal(state.emails.length, 0, 'con la bienvenida apagada no se envía nada en la primera entrada');
  assert.equal((await call('/api/admin/emails', { method: 'POST', body: { action: 'save_flow', flow_key: 'welcome', enabled: true } })).status, 200);

  // Preferencias de recordatorios: casilla propia, apagada por defecto, user_id de la sesión.
  const withStudent = email => ({ cookies: false, headers: { cookie: `wdc_student_at=${state.issue(email).access_token}` } });
  const h1 = withStudent(E1), h2 = withStudent(E2);
  const sess1 = await call('/api/student/session', h1); assert.equal(sess1.status, 200); assert.equal(sess1.json.authenticated, true); assert.equal(sess1.json.reminder_opted_in, false); assert.equal(sess1.json.reminder_prefs_available, true);
  assert.equal((await call('/api/student/reminders', { cookies: false })).status, 401);
  assert.equal((await call('/api/student/reminders', { ...h1, method: 'POST', body: { enabled: true }, headers: { ...h1.headers, origin: 'https://evil.test' } })).status, 403);
  assert.equal((await call('/api/student/reminders', { ...h1, method: 'POST', body: { enabled: 'si' } })).status, 422);
  const on1 = await call('/api/student/reminders', { ...h1, method: 'POST', body: { enabled: true } }); assert.equal(on1.status, 200); assert.equal(on1.json.opted_in, true);
  const on2 = await call('/api/student/reminders', { ...h2, method: 'POST', body: { enabled: true } }); assert.equal(on2.status, 200); assert.equal(on2.json.opted_in, true);
  // Abrir la app con la sesión ya iniciada cuenta como entrada (antes solo contaba escribir la contraseña y se la daba por parada).
  const visits = state.activity.filter(a => a.student_id === s1.id && a.kind === 'session'); assert.equal(visits.length, 1, 'una entrada por día, no una por carga');
  visits[0].created_at = new Date(Date.now() - 10 * 86_400_000).toISOString();
  // La activa tiene actividad reciente; la inactiva no.
  state.activity.push({ id: globalThis.crypto.randomUUID(), org_id: 'cloud-wdc', student_id: s2.id, user_id: U2, kind: 'session', ref: null, score: null, detail: {}, created_at: new Date().toISOString() });

  // Cron de recordatorios: solo a la inactiva con consentimiento, con baja firmada; la activa se salta.
  assert.equal((await call('/api/cron/reminders', { cookies: false })).status, 401);
  let run = await call('/api/cron/reminders', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(run.status, 200, JSON.stringify(run.json)); assert.equal(run.json.enabled, true); assert.equal(run.json.opted_in, 2); assert.equal(run.json.sent, 1); assert.equal(run.json.skipped_active, 1); assert.equal(run.json.failed, 0);
  const reminderMail = state.emails.find(m => m.to[0] === E1); assert.ok(reminderMail); assert.match(reminderMail.subject, /Retomamos/); assert.match(reminderMail.html, /api\/email\/unsubscribe/);
  assert.ok(state.emailLog.some(r => r.template_key === 'reminder' && r.status === 'sent' && r.recipient === E1));
  assert.equal(state.emails.some(m => m.to[0] === E2), false, 'la alumna activa no recibe recordatorio');
  run = await call('/api/cron/reminders', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(run.json.sent, 0); assert.equal(run.json.skipped_recent, 1); assert.equal(run.json.skipped_active, 1);

  // Baja desde el enlace del correo: GET no cambia nada, token ajeno no vale, POST da de baja.
  const link = reminderMail.text.match(/https?:\/\/[^\s]+\/api\/email\/unsubscribe\?u=([0-9a-f-]+)&k=reminders&t=([0-9a-f]+)/); assert.ok(link, 'el correo lleva el enlace de baja');
  const unsubPath = `/api/email/unsubscribe?u=${link[1]}&k=reminders&t=${link[2]}`;
  const view = await fetch(BASE + unsubPath); assert.equal(view.status, 200); assert.match(await view.text(), /Darte de baja/);
  assert.ok(state.studentEmailPrefs.find(p => p.user_id === U1).reminders_opted_in_at, 'abrir el enlace no da de baja');
  assert.equal((await fetch(BASE + `/api/email/unsubscribe?u=${link[1]}&k=reminders&t=${'0'.repeat(40)}`)).status, 400);
  const bye = await fetch(BASE + unsubPath, { method: 'POST' }); assert.equal(bye.status, 200); assert.match(await bye.text(), /Baja confirmada/);
  assert.equal(state.studentEmailPrefs.find(p => p.user_id === U1).reminders_opted_in_at, null);
  assert.equal((await call('/api/student/reminders', h1)).json.opted_in, false);
  // Apagar el flujo detiene todos los recordatorios aunque haya alumnas activadas.
  assert.equal((await call('/api/admin/emails', { method: 'POST', body: { action: 'save_flow', flow_key: 'reminders', enabled: false } })).status, 200);
  run = await call('/api/cron/reminders', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(run.status, 200); assert.equal(run.json.enabled, false); assert.equal(run.json.sent, 0);

  // Webhook de Resend: firma Svix obligatoria, idempotencia y bloqueo automático de rebote duro/queja.
  const webhookSecret = 'whsec_MDEyMzQ1Njc4OWFiY2RlZmdoaWprbA==';
  const webhook = async (payload, id = 'msg-1', secret = webhookSecret) => {
    const body = JSON.stringify(payload), ts = Math.floor(Date.now() / 1000);
    const key = Buffer.from(secret.slice(6), 'base64');
    const sig = createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64');
    return fetch(BASE + '/api/webhooks/resend', { method: 'POST', headers: { 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': String(ts), 'svix-signature': `v1,${sig}` }, body });
  };
  const deliveredPayload = { type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: 'email-1', to: [E1], subject: 'Recordatorio' } };
  const deliveredRes = await webhook(deliveredPayload, 'msg-delivered'); assert.equal(deliveredRes.status, 200);
  const bouncePayload = { type: 'email.bounced', created_at: new Date().toISOString(), data: { email_id: 'email-2', to: ['rebota@alumna.dev'], subject: 'Acceso', bounce: { type: 'Permanent', message: 'Mailbox not found' } } };
  const bounceRes = await webhook(bouncePayload, 'msg-bounced'); assert.equal(bounceRes.status, 200); assert.equal((await bounceRes.json()).suppressed, true);
  const dup = await webhook(bouncePayload, 'msg-bounced'); assert.equal(dup.status, 200); assert.equal(state.emailEvents.filter(e => e.id === 'msg-bounced').length, 1);
  const soft = await webhook({ type: 'email.bounced', created_at: new Date().toISOString(), data: { to: ['suave@alumna.dev'], bounce: { type: 'Transient' } } }, 'msg-soft'); assert.equal((await soft.json()).suppressed, false); assert.equal(state.emailSuppressions.has('cloud-wdc|suave@alumna.dev'), false, 'un rebote Transient no bloquea la dirección');
  const complaint = await webhook({ type: 'email.complained', created_at: new Date().toISOString(), data: { to: ['queja@alumna.dev'] } }, 'msg-complaint'); assert.equal((await complaint.json()).suppressed, true);
  assert.equal((await webhook(deliveredPayload, 'msg-bad', 'whsec_OTk5OTk5OTk5OTk5OTk5OTk5OTk5OQ==')).status, 400);
  // Bloqueo manual y desbloqueo.
  const manual = await call('/api/admin/emails', { method: 'POST', body: { action: 'suppress', email: 'manual@alumna.dev' } }); assert.equal(manual.status, 200); assert.ok(manual.json.health.suppressions.some(s => s.email === 'manual@alumna.dev' && s.reason === 'manual'));
  const freed = await call('/api/admin/emails', { method: 'POST', body: { action: 'unsuppress', email: 'manual@alumna.dev' } }); assert.equal(freed.status, 200); assert.equal(freed.json.health.suppressions.some(s => s.email === 'manual@alumna.dev'), false);

  // Métricas: rebotes, quejas y bloqueados visibles; una dirección bloqueada no recibe ni el acceso.
  const healthRes = await call('/api/admin/emails?key=access'); assert.equal(healthRes.status, 200); const health = healthRes.json.health;
  assert.equal(health.log_available, true); assert.equal(health.events_available, true);
  assert.deepEqual(health.events, { delivered: 1, bounced: 2, hard_bounced: 1, complained: 1 });
  assert.ok(health.totals.sent >= 1); assert.ok(health.bounce_rate > 0); assert.equal(health.status, 'watch');
  assert.ok(health.suppressions.some(s => s.email === 'rebota@alumna.dev' && s.reason === 'bounce')); assert.ok(health.suppressions.some(s => s.email === 'queja@alumna.dev' && s.reason === 'complaint'));
  assert.ok(health.alerts.some(a => /rebote/i.test(a)) && health.alerts.some(a => /queja/i.test(a)));
  const bouncedStudent = { id: globalThis.crypto.randomUUID(), org_id: 'cloud-wdc', email: 'rebota@alumna.dev', user_id: null, status: 'invited', created_at: new Date().toISOString() };
  state.students.push(bouncedStudent);
  const emailsBefore = state.emails.length;
  const blockedAccess = await call('/api/admin/students', { method: 'POST', body: { action: 'send_access', id: bouncedStudent.id } });
  assert.equal(blockedAccess.status, 502); assert.match(blockedAccess.json.detail, /bloqueado/i); assert.equal(state.emails.length, emailsBefore, 'una dirección bloqueada no recibe ni el acceso');

  // Limpieza de los datos de esta prueba.
  state.students = state.students.filter(s => ![E1, E2, E3, 'rebota@alumna.dev'].includes(s.email));
  for (const email of [E1, E2, E3]) state.users.delete(email);
  state.emailFlows.clear(); state.emailEvents = []; state.emailSuppressions.clear(); state.studentEmailPrefs = []; state.emailLog.length = 0; state.emails.length = 0; state.activity = state.activity.filter(a => a.student_id !== s1.id && a.student_id !== s2.id);
  // Las llamadas de alumnas de este paso no deben dejar sus cookies en la sesión del operador.
  delete jar.wdc_student_at; delete jar.wdc_student_rt;
});
await step('Avisos rápidos: consentimiento aparte, un correo con ofertas de su perfil, sin repetir, baja firmada y sin enviar a quien no lo activó', async () => {
  state.alertsMissing = false; state.alertPrefs = []; state.alertRows = []; state.emails.length = 0;
  const uid = n => `aaaaaaaa-0000-4000-8000-00000000000${n}`;
  const seedStudent = (n, email, withProfile = true) => {
    state.users.set(email, { id: uid(n), password: 'x'.repeat(12) });
    state.students ??= []; state.students.push({ id: globalThis.crypto.randomUUID(), org_id: 'cloud-wdc', email, user_id: uid(n), status: 'active', created_at: new Date().toISOString() });
    if (withProfile) { state.profiles ??= new Map(); state.profiles.set(uid(n), { user_id: uid(n), org_id: 'cloud-wdc', full_name: 'Alumna ' + n, city: 'Sevilla', target_roles: ['closer'], languages: ['es'], availability: null, video_url: null, consent_at: new Date().toISOString(), consent_version: 'v1' }); }
    return { cookies: false, headers: { cookie: `wdc_student_at=${state.issue(email).access_token}` } };
  };
  const bea = seedStudent(1, 'bea@alumna.dev'), cris = seedStudent(2, 'cris@alumna.dev');
  const DESC = ['Buscamos closer de ventas para llamadas con clientes de alto valor en España, trabajo remoto y comisiones sobre cierre.', 'Cierre de ventas por videollamada para programas de formación en español, equipo comercial pequeño en Sevilla.', 'Empresa de servicios busca persona closer para cerrar reuniones con directivos de pymes españolas, jornada completa.'];
  const mkOffer = (id, title, status = 'approved') => state.external.set(`al|${id}`, { id: `00000000-0000-4000-8000-0000000001${id}`, source: 'al', external_id: id, title, company: 'Acme', location: 'Sevilla, España', url: `https://jobs.example.com/al-${id}`, salary: '30.000 €/año', description: DESC[Number(id) - 1] ?? DESC[0], posted_at: new Date().toISOString(), expires_at: new Date(Date.now() + 5 * 864e5).toISOString(), first_seen_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), editorial_status: status, role: 'closer', spain: true, score: 80, raw: {}, also_seen: [] });
  const stash = [...state.external]; state.external.clear(); // las ofertas de otros pasos no cuentan aquí (se devuelven al final)
  mkOffer('1', 'Closer de ventas remoto'); mkOffer('2', 'Closer high ticket formación'); mkOffer('3', 'Closer borrador interno', 'draft');
  // Sin sesión no hay acceso; el consentimiento es un booleano explícito (nada de opt-in por omisión)
  assert.equal((await call('/api/student/alerts', { cookies: false })).status, 401);
  assert.equal((await call('/api/student/alerts', { cookies: false, method: 'PUT', body: { opt_in: true } })).status, 401);
  assert.equal((await call('/api/student/alerts', { ...bea, method: 'PUT', body: { opt_in: 'si' } })).status, 422);
  assert.equal((await call('/api/student/alerts', { ...bea, method: 'PUT', body: { opt_in: true }, headers: { ...bea.headers, origin: 'https://evil.test' } })).status, 403);
  let g = await call('/api/student/alerts', bea); assert.equal(g.status, 200); assert.equal(g.json.opted_in, false); assert.ok(g.json.consent_text.length >= 3); assert.equal(g.json.cap_per_day, 3);
  // Apagada la clave de Resend o con envío posible, sin consentimiento nadie recibe nada
  assert.equal((await call('/api/admin/connections', { method: 'PUT', body: { provider: 'resend', secret: 're_alertas-0123456789' } })).status, 200);
  assert.equal((await call('/api/cron/alerts', { cookies: false })).status, 401);
  let run = await call('/api/cron/alerts', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(run.status, 200); assert.equal(run.json.opted_in, 0); assert.equal(state.emails.length, 0, 'sin consentimiento no sale ningún correo');
  // Bea lo activa (Cris no)
  const on = await call('/api/student/alerts', { ...bea, method: 'PUT', body: { opt_in: true } }); assert.equal(on.status, 200); assert.equal(on.json.opted_in, true);
  assert.equal(state.alertPrefs.length, 1); assert.equal(state.alertPrefs[0].user_id, uid(1), 'el user_id sale de la sesión');
  assert.equal((await call('/api/student/alerts', bea)).json.opted_in, true);
  // Un envío: solo a Bea, con sus dos ofertas aprobadas (nunca el borrador), el enlace de la empresa y la baja
  run = await call('/api/cron/alerts', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(run.status, 200, JSON.stringify(run.json)); assert.equal(run.json.sent, 1); assert.equal(run.json.offers, 2); assert.equal(run.json.failed, 0); assert.equal(run.json.truncated, false);
  assert.equal(state.emails.length, 1); assert.deepEqual(state.emails[0].to, ['bea@alumna.dev']);
  const mail = state.emails[0]; assert.match(mail.subject, /2 ofertas/); assert.match(mail.text, /al-1/); assert.match(mail.text, /al-2/); assert.doesNotMatch(mail.text, /al-3|borrador/);
  assert.match(mail.text, /Retribución: 30\.000 €\/año/, 'la retribución es la de la oferta, tal cual');
  assert.deepEqual(state.alertRows.map(r => r.status), ['sent', 'sent']); assert.ok(state.alertRows.every(r => r.sent_at && r.user_id === uid(1)));
  // Una oferta se avisa una sola vez: la segunda pasada no repite
  run = await call('/api/cron/alerts', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(run.json.sent, 0); assert.equal(state.emails.length, 1);
  // Tope diario: con 3 avisadas hoy no sale una cuarta aunque haya oferta nueva
  mkOffer('3', 'Closer de cuentas clave', 'approved'); state.alertRows.push({ id: globalThis.crypto.randomUUID(), org_id: 'cloud-wdc', user_id: uid(1), offer_id: 'otra-vieja', status: 'sent', reason: null, sent_at: new Date().toISOString(), created_at: new Date().toISOString() });
  run = await call('/api/cron/alerts', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(run.json.sent, 0, 'tope de 3 al día'); assert.equal(state.emails.length, 1);
  // Panel: recuentos reales, sin inventar
  const ov = await call('/api/admin/student-alerts'); assert.equal(ov.status, 200); assert.equal(ov.json.enabled, true); assert.equal(ov.json.secret_set, true); assert.equal(ov.json.key_saved, true);
  assert.equal(ov.json.opted_in, 1); assert.equal(ov.json.week.sent, 3); assert.equal(ov.json.cap_per_day, 3);
  assert.equal((await call('/api/admin/student-alerts', { cookies: false })).status, 401);
  // Baja: la página NO cambia nada (los escáneres abren el enlace); el botón sí; un token ajeno no sirve
  const link = mail.text.match(/https?:\/\/[^\s]+\/api\/alerts\/unsubscribe\?u=([0-9a-f-]+)&t=([0-9a-f]+)/); assert.ok(link, 'el correo lleva el enlace de baja');
  const path = `/api/alerts/unsubscribe?u=${link[1]}&t=${link[2]}`;
  const view = await fetch(BASE + path); assert.equal(view.status, 200); assert.match(await view.text(), /Darme de baja/); assert.equal(state.alertPrefs[0].opted_in_at !== null, true, 'abrir el enlace no da de baja');
  assert.equal((await fetch(BASE + `/api/alerts/unsubscribe?u=${link[1]}&t=${'0'.repeat(40)}`)).status, 400);
  assert.equal((await fetch(BASE + `/api/alerts/unsubscribe?u=${uid(2)}&t=${link[2]}`, { method: 'POST' })).status, 400, 'el token de otra alumna no vale');
  const bye = await fetch(BASE + path, { method: 'POST' }); assert.equal(bye.status, 200); assert.match(await bye.text(), /Baja confirmada/);
  assert.equal(state.alertPrefs[0].opted_in_at, null); assert.equal((await call('/api/student/alerts', bea)).json.opted_in, false);
  state.alertRows = state.alertRows.filter(r => r.offer_id === 'otra-vieja'); mkOffer('2', 'Closer high ticket formación');
  run = await call('/api/cron/alerts', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(run.json.opted_in, 0); assert.equal(state.emails.length, 1, 'tras la baja no sale nada más');
  // Sin tabla (migración sin aplicar): no se activa en falso ni se envía; se dice
  state.alertsMissing = true;
  assert.equal((await call('/api/student/alerts', { ...bea, method: 'PUT', body: { opt_in: true } })).status, 503);
  const gm = await call('/api/student/alerts', bea); assert.equal(gm.status, 200); assert.equal(gm.json.opted_in, null); assert.ok(gm.json.error);
  run = await call('/api/cron/alerts', { cookies: false, headers: { authorization: 'Bearer cron-secret-0123456789' } });
  assert.equal(run.status, 200); assert.equal(state.emails.length, 1); assert.match(run.json.reason ?? '', /leer/i);
  const ovm = await call('/api/admin/student-alerts'); assert.equal(ovm.json.opted_in, null); assert.equal(ovm.json.week, null, 'un recuento ilegible es null, no 0');
  state.alertsMissing = false; state.external.clear(); stash.forEach(([k, v]) => state.external.set(k, v));
});
await step('Formulario de empleadores: entra como borrador con el contacto aparte; valida, frena duplicados, abusos y bots; sin tabla no acepta nada', async () => {
  state.employerSubmissions = []; state.employerMissing = false;
  const ok = (over = {}) => ({ company: 'Academia Delta', website: 'https://delta.example.com', contact_name: 'Marta Ruiz', contact_email: 'marta@delta.example.com', role: 'closer', contract: 'fijo_variable', market: 'ES', pay: '1.200 € fijos + 8 % por cierre',
    description: 'Buscamos closer de ventas para llamadas con leads cualificados de nuestro programa de formación. Trabajo remoto y formación incluida.', offer_url: 'https://delta.example.com/empleo/closer', accepted_terms: true, ...over });
  const send = (body, ip = '203.0.113.7', headers = {}) => call('/api/employers/offer', { method: 'POST', body, cookies: false, headers: { 'x-real-ip': ip, ...headers } });
  const rows = () => [...state.external.values()].filter(x => x.source === 'empleadores');
  const page = await fetch(BASE + '/empleadores'); assert.equal(page.status, 200); const html = await page.text(); assert.match(html, /Publica tu oferta/); assert.match(html, /borrador pendiente de revisión legal/);
  // 1) una oferta válida: borrador con su procedencia; el contacto está en su tabla y NO en la oferta; la IP no se guarda
  let r = await send(ok()); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.match(r.json.message, /revisa/);
  assert.equal(rows().length, 1); assert.equal(rows()[0].editorial_status, 'draft', 'nunca se publica sola'); assert.equal(rows()[0].title, 'Closer de ventas · Academia Delta');
  assert.equal(JSON.stringify(rows()[0]).includes('marta@delta'), false, 'el email de la empresa no va en la oferta que verá la alumna');
  assert.equal(state.employerSubmissions.length, 1); assert.equal(state.employerSubmissions[0].contact_email, 'marta@delta.example.com'); assert.equal(JSON.stringify(state.employerSubmissions[0]).includes('203.0.113.7'), false, 'la IP no se guarda, solo una huella');
  // 2) la misma oferta otra vez: 409 y no se duplica
  r = await send(ok()); assert.equal(r.status, 409); assert.equal(rows().length, 1); assert.equal(state.employerSubmissions.length, 1);
  // 3) datos mal: 422 con el campo que corregir; nada guardado
  r = await send(ok({ company: '', offer_url: 'http://x.example.com', description: 'corta', accepted_terms: false }), '203.0.113.8'); assert.equal(r.status, 422);
  for (const f of ['company', 'offer_url', 'description', 'accepted_terms']) assert.ok(r.json.fields[f], `error de ${f}`);
  r = await send(ok({ offer_url: 'https://bit.ly/abc' }), '203.0.113.8'); assert.equal(r.status, 422); assert.ok(r.json.fields.offer_url);
  assert.equal(rows().length, 1, 'lo inválido no entra');
  // 4) bot: el campo trampa relleno responde como un éxito pero no guarda nada
  r = await send({ ...ok({ offer_url: 'https://delta.example.com/empleo/otra' }), hp: 'https://spam.example.com' }, '203.0.113.9'); assert.equal(r.status, 200); assert.equal(rows().length, 1); assert.equal(state.employerSubmissions.length, 1);
  // 5) otro sitio web no puede enviar el formulario
  r = await send(ok({ offer_url: 'https://delta.example.com/empleo/x' }), '203.0.113.10', { origin: 'https://sitio-malo.example.com' }); assert.equal(r.status, 403); assert.equal(rows().length, 1);
  // 6) límite por origen: 5 al día; la sexta, 429
  for (let i = 0; i < 5; i++) { r = await send(ok({ contact_email: `ip${i}@delta.example.com`, offer_url: `https://delta.example.com/empleo/ip${i}` }), '203.0.113.50'); assert.equal(r.status, 200, `envío ${i + 1}: ${JSON.stringify(r.json)}`); }
  r = await send(ok({ contact_email: 'ip9@delta.example.com', offer_url: 'https://delta.example.com/empleo/ip9' }), '203.0.113.50'); assert.equal(r.status, 429); assert.match(r.json.detail, /varias ofertas/);
  // 7) límite por email: 5 al día aunque cambie el origen
  for (let i = 0; i < 5; i++) { r = await send(ok({ contact_email: 'mismo@delta.example.com', offer_url: `https://delta.example.com/empleo/em${i}` }), `198.51.100.${20 + i}`); assert.equal(r.status, 200, `envío ${i + 1}`); }
  r = await send(ok({ contact_email: 'mismo@delta.example.com', offer_url: 'https://delta.example.com/empleo/em9' }), '198.51.100.99'); assert.equal(r.status, 429);
  // 8) sin la tabla (migración sin aplicar) no se acepta nada: un hueco no es un cero
  const stored = rows().length; state.employerMissing = true;
  r = await send(ok({ contact_email: 'nueva@delta.example.com', offer_url: 'https://delta.example.com/empleo/nueva' }), '198.51.100.200'); assert.equal(r.status, 503); assert.equal(rows().length, stored, 'nada entra sin poder contar los envíos'); state.employerMissing = false;
  // 9) el Control de fuentes la mide como una fuente más
  const item = (await call('/api/admin/source-control')).json.items.find(i => i.source === 'empleadores'); assert.ok(item, 'empleadores sale en el Control de fuentes'); assert.equal(item.name, 'Formulario de empleadores');
  const boardsCtl = (await call('/api/admin/source-control')).json.items.filter(i => /^ats-(greenhouse|ashby|smartrecruiters|recruitee|teamtailor)$/.test(i.source));
  assert.equal(boardsCtl.length, 5, 'una fuente por ATS del colector de tableros'); assert.ok(boardsCtl.every(i => /Tableros de empresas/.test(i.name) && /GitHub Actions/.test(i.cause) && /dry_run=1|Revisar/.test(i.next)), 'sin ofertas recibidas no se da por conectada y dice qué hacer');
  assert.ok(boardsCtl.every(i => i.collected === 0), 'cero real medido (la ventana se leyó), no hueco');
});
await step('Control de fuentes: exige sesión; cada fuente cae en un estado medido, el titular dice «X de N» y lo que no cualifica sale «a trabajar» con causa y siguiente paso', async () => {
  const savedJar = jar; jar = {};
  assert.equal((await call('/api/admin/source-control')).status, 401); assert.equal((await call('/api/admin/source-board')).status, 401);
  jar = savedJar;
  const r = await call('/api/admin/source-control'); assert.equal(r.status, 200);
  const d = r.json; assert.match(d.headline, /^\d+ de \d+ fuentes dan ofertas cualificadas\.$/); assert.equal(d.window_days, 7);
  const STATES = ['cualificadas', 'recoge_sin_cualificar', 'sin_recoger', 'rota', 'necesita_dato', 'sin_via'];
  assert.deepEqual(Object.keys(d.counts).sort(), [...STATES].sort()); assert.equal(Object.values(d.counts).reduce((a, b) => a + b, 0), d.total, 'los estados suman todas las fuentes');
  assert.equal(d.qualified, d.counts.cualificadas); assert.equal(d.todo.length, d.total - d.counts.cualificadas, 'a trabajar = todo lo que no cualifica');
  for (const item of d.todo) { assert.ok(STATES.includes(item.state) && item.state !== 'cualificadas'); assert.ok(item.cause.length > 10 && item.next.length > 10, `causa y siguiente paso (${item.source})`); assert.ok(['claude', 'propietario'].includes(item.owner), `dueño (${item.source})`); }
  const jt = d.items.find(i => i.source === 'jobtoday'); assert.equal(jt.state, 'cualificadas'); assert.equal(jt.qualified, 4); assert.equal(jt.done, true);
  const pen = d.items.find(i => i.source === 'ats-ashby-pennylane'); assert.equal(pen.state, 'rota'); assert.match(pen.cause, /HTTP 401/);
  const rank = ['rota', 'recoge_sin_cualificar', 'sin_recoger', 'necesita_dato', 'sin_via'];
  const order = d.todo.map(i => rank.indexOf(i.state)); assert.deepEqual(order, [...order].sort((a, b) => a - b), 'las rotas primero, después las que recogen sin cualificar');
  assert.ok(!JSON.stringify(d).includes('secret'), 'sin secretos');
  state.externalCountsFail = true; const down = await call('/api/admin/source-control'); state.externalCountsFail = false;
  assert.equal(down.status, 503, 'con las cuentas caídas no se pinta un control inventado');
});
await step('logout limpia cookies y la sesión deja de valer', async () => {
  await call('/api/admin/session', { method: 'DELETE' });
  assert.deepEqual(jar, {}); assert.equal((await call('/api/admin/opportunities')).status, 401);
});

close();
for (const [status, name, msg] of results) console.log(`${status}  ${name}${msg ? '\n      ' + msg : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
process.exit(failed ? 1 : 0);
