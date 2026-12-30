// Servicios simulados para probar el acceso al panel sin tocar el Supabase real:
// GoTrue (token/user/recover/logout/admin users), PostgREST (admin_users) y el motor cloud (lecturas).
import http from 'node:http';

export function startMocks({ authPort, enginePort }) {
  const state = {
    users: new Map([['owner@test.dev', { id: 'u1', password: 'Correcta-12345' }]]),
    admins: [{ email: 'owner@test.dev', role: 'owner', invited_by: 'bootstrap', created_at: '2026-10-16T00:00:00Z' }],
    connections: new Map(), external: new Map(), sourceSettings: new Map(), apifyActors: [], apifyRuns: [], apifyCalls: [], apifyItems: [], apifyStatus: 'SUCCEEDED', ingestRuns: [], storeCalls: [], providerBudget: [], providerBudgetMissing: false, waterfallRow: null, waterfallMissing: false, aiModeRow: null, aiModeMissing: true, tokens: new Map(), recoverCalls: [], recoverTokens: new Map(),
    engineDown: false, // simula la pausa de cuota del motor (Sites devuelve 503)
    // Pausa REAL de la plataforma, medida en producción: el sitio está publicado pero la cuota del mes se
    // agotó, y TODAS sus rutas responden 429 con texto plano. `error` imita una caída de verdad (500 HTML).
    enginePaused: null,
    engineAlerts: [], // historial de salud del motor (tabla public.engine_alerts)
    alertsTableMissing: false, // simula la migración 20261029 sin aplicar (PostgREST devuelve 404 PGRST205)
    emails: [], // correos que Resend habría enviado
    emailTemplates: new Map(), // plantillas guardadas: `${org_id}|${key}` → fila
    emailTemplateVersions: [], // historial de versiones (más reciente primero)
    emailLog: [], // registro de envíos (más reciente primero)
    emailTablesMissing: false, // simula la migración 20261215_email_templates sin aplicar
    emailFlows: new Map(), // flujos: `${org_id}|${key}` → fila
    emailEvents: [], // eventos del webhook de Resend
    emailSuppressions: new Map(), // bloqueos: `${org_id}|${email}` → fila
    studentEmailPrefs: [], // preferencias de recordatorios
    emailFlowTablesMissing: false, // simula la migración 20261216_email_flows_events sin aplicar
  };
  const send = (res, code, body, extra = {}) => { res.writeHead(code, { 'content-type': 'application/json', ...extra }); res.end(JSON.stringify(body)); };
  const read = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch { r({}); } }); });
  const issue = email => {
    const at = 'at-' + Math.random().toString(36).slice(2), rt = 'rt-' + Math.random().toString(36).slice(2);
    state.tokens.set(at, email); state.tokens.set(rt, email);
    return { access_token: at, refresh_token: rt, expires_in: 3600, user: { id: state.users.get(email).id, email } };
  };
  state.issue = issue;

  const auth = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await read(req) : {};
    const bearer = (req.headers.authorization || '').replace('Bearer ', '');
    if (url.pathname === '/auth/v1/health') return send(res, 200, { ok: true });
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'password') {
      const u = state.users.get(body.email);
      return u && u.password === body.password ? send(res, 200, issue(body.email)) : send(res, 400, { msg: 'Invalid login credentials' });
    }
    if (url.pathname === '/auth/v1/token' && url.searchParams.get('grant_type') === 'refresh_token') {
      const email = state.tokens.get(body.refresh_token);
      return email && state.users.has(email) ? send(res, 200, issue(email)) : send(res, 400, { msg: 'bad refresh' });
    }
    if (url.pathname === '/auth/v1/user' && req.method === 'GET') {
      const email = state.tokens.get(bearer);
      return email && state.users.has(email) ? send(res, 200, { id: state.users.get(email).id, email }) : send(res, 401, { msg: 'invalid JWT' });
    }
    if (url.pathname === '/auth/v1/user' && req.method === 'PUT') {
      const email = state.tokens.get(bearer);
      if (!email) return send(res, 401, { msg: 'invalid JWT' });
      if (body.password.length < 6) return send(res, 422, { msg: 'Password should be at least 6 characters' });
      state.users.get(email).password = body.password; return send(res, 200, { email });
    }
    if (url.pathname === '/auth/v1/recover') {
      state.recoverCalls.push({ email: body.email, redirect_to: url.searchParams.get('redirect_to') });
      if (state.users.has(body.email)) { const t = 'rec-' + Math.random().toString(36).slice(2); state.tokens.set(t, body.email); state.recoverTokens.set(body.email, t); }
      return send(res, 200, {});
    }
    if (url.pathname === '/auth/v1/logout') { state.tokens.delete(bearer); return send(res, 204, {}); }
    // Enlace firmado de recuperación: mismo contrato que GoTrue (`action_link` y `properties.action_link`).
    if (url.pathname === '/auth/v1/admin/generate_link' && req.method === 'POST') {
      if (!state.users.has(body.email)) return send(res, 404, { msg: 'User not found' });
      const t = 'rec-' + Math.random().toString(36).slice(2);
      state.tokens.set(t, body.email); state.recoverTokens.set(body.email, t);
      const action_link = `http://127.0.0.1:${authPort}/auth/v1/verify?token=${t}&type=${encodeURIComponent(body.type ?? 'recovery')}&redirect_to=${encodeURIComponent(body.redirect_to ?? '')}`;
      return send(res, 200, { action_link, properties: { action_link } });
    }
    if (url.pathname === '/auth/v1/admin/users' && req.method === 'POST') {
      if (!state.admins.some(a => a.email === body.email) && !(state.students ?? []).some(x => x.email === body.email && x.status !== 'paused')) return send(res, 500, { msg: 'signup_disabled' }); // espejo del trigger de BD
      if (state.users.has(body.email)) return send(res, 422, { msg: 'exists' });
      state.users.set(body.email, { id: crypto.randomUUID(), password: null }); return send(res, 200, { id: 'new', email: body.email });
    }
    if (url.pathname === '/auth/v1/admin/users' && req.method === 'GET') {
      return send(res, 200, { users: [...state.users].map(([email, u]) => ({ id: u.id, email })) });
    }
    const del = url.pathname.match(/^\/auth\/v1\/admin\/users\/(.+)$/);
    if (del && req.method === 'DELETE') { for (const [email, u] of state.users) if (u.id === del[1]) state.users.delete(email); return send(res, 200, {}); }
    if (url.pathname === '/rest/v1/admin_users') {
      const eq = url.searchParams.get('email');
      if (req.method === 'GET') {
        const rows = eq ? state.admins.filter(a => `eq.${a.email}` === eq) : state.admins;
        return send(res, 200, rows.map(a => ({ ...a })));
      }
      if (req.method === 'POST') {
        if (state.admins.some(a => a.email === body.email)) return send(res, 409, {});
        state.admins.push({ ...body, created_at: new Date().toISOString() }); return send(res, 201, {});
      }
      if (req.method === 'DELETE') { state.admins = state.admins.filter(a => `eq.${a.email}` !== eq); return send(res, 204, {}); }
    }
    if (url.pathname === '/rest/v1/integration_connections') {
      const eq = (url.searchParams.get('provider') || '').replace('eq.', '');
      if (req.method === 'GET') {
        const rows = [...state.connections.values()].filter(r => !eq || r.provider === eq);
        return send(res, 200, rows);
      }
      if (req.method === 'POST') { state.connections.set(body.provider, { ...body }); return send(res, 201, {}); }
      if (req.method === 'PATCH') { Object.assign(state.connections.get(eq) ?? {}, body); return send(res, 204, {}); }
      if (req.method === 'DELETE') { state.connections.delete(eq); return send(res, 204, {}); }
    }
    // Bright Data SERP simulado: valida el contrato (Bearer, zona, `format: raw` y `brd_json=1`) y devuelve la forma
    // documentada `jobs.items[]`. Solo la clave de prueba `testkey-1234` es válida.
    if (url.pathname === '/request' && req.method === 'POST') {
      if (bearer !== 'testkey-1234') return send(res, 401, { error: 'invalid api key' });
      // Web Unlocker simulado: devuelve el HTML que el extractor común convierte en JobPosting.
      if (body.zone === 'unlock_zone' && body.format === 'raw') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        return res.end('<!doctype html><html><head><script type="application/ld+json">{"@context":"https://schema.org","@type":"JobPosting","title":"Closer Unlocker","datePosted":"2026-11-20","description":"Ventas B2B por teléfono","hiringOrganization":{"name":"Acme Unlocker"},"jobLocation":{"address":{"addressLocality":"Madrid","addressCountry":"ES"}},"url":"https://acme.test/careers/unlocker"}</script></head></html>');
      }
      // Contrato de la documentación: `brd_json=1` EN LA URL (`format` raw o json: el cliente desenvuelve el envoltorio). Sin él Bright Data devuelve el
      // HTML de Google (aquí, un 200 con HTML), que es lo que rompía la integración con la clave real.
      if (body.zone !== 'serp_zone' || !['raw', 'json'].includes(body.format) || !/google\.com\/search\?/.test(String(body.url ?? ''))) return send(res, 422, { error: 'contrato inesperado' });
      if (!String(body.url).includes('brd_json=1')) { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end('<!doctype html><html><body>Google</body></html>'); }
      // Modo asíncrono (`?async=true`): responde enseguida con `x-response-id`; el resultado se recoge en /serp/get_result.
      const serpResult = { jobs: { items: [
        { title: 'Closer high ticket', company: 'Acme BD', location: 'Madrid, España', source: 'InfoJobs', description: 'Ventas B2B por teléfono', link: 'https://www.infojobs.net/oferta-bd-1', tags: [{ name: 'Remoto' }], posted_at: 'hace 2 días' },
        { title: 'Setter de ventas', company: 'Beta BD', location: 'Barcelona, España', source: 'LinkedIn', description: 'Agenda de citas cualificadas', link: 'https://www.linkedin.com/jobs/view/bd-2', tags: [], posted_at: 'hace 1 día' },
      ] } };
      // Consulta sin resultados (state.brightEmpty = texto que debe contener la URL): Google sin panel de empleos ni enlaces.
      if (state.brightEmpty && String(body.url).includes(state.brightEmpty)) { serpResult.jobs.items = []; }
      if (url.searchParams.get('async') === 'true') {
        const id = `mockresp${(state.brightAsync ??= new Map()).size + 1}`;
        state.brightAsync.set(id, serpResult);
        res.writeHead(200, { 'content-type': 'application/json', 'x-response-id': id });
        return res.end(JSON.stringify({ response_id: id }));
      }
      return send(res, 200, serpResult);
    }
    if (url.pathname === '/serp/get_result') {
      if (bearer !== 'testkey-1234') return send(res, 401, { error: 'invalid api key' });
      const stored = state.brightAsync?.get(url.searchParams.get('response_id') ?? '');
      if (!stored) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('Result not found'); }
      return send(res, 200, stored);
    }
    if (url.pathname === '/rest/v1/engine_alerts') {
      if (state.alertsTableMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.engine_alerts' in the schema cache" });
      const q = Object.fromEntries(url.searchParams);
      if (req.method === 'POST') {
        const row = { id: crypto.randomUUID(), org_id: 'cloud-wdc', checked_by: 'cron', notified_at: null, notified_kind: null, notified_detail: null, ...body };
        state.engineAlerts.unshift(row);
        return send(res, 201, /return=representation/.test(req.headers.prefer ?? '') ? [row] : null);
      }
      if (req.method === 'PATCH') {
        const id = (q.id ?? '').replace('eq.', '');
        const hit = state.engineAlerts.filter(r => r.id === id); hit.forEach(r => Object.assign(r, body));
        return send(res, 200, hit);
      }
      const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      const rows = state.engineAlerts.filter(r => !eqv('org_id') || r.org_id === eqv('org_id'))
        .slice().sort((a, b) => String(b.checked_at).localeCompare(String(a.checked_at)));
      return send(res, 200, rows.slice(0, Number(q.limit) || 20));
    }
    if (url.pathname === '/rest/v1/rpc/external_upsert' && req.method === 'POST') {
      let n = 0;
      for (const r of body.p_rows) {
        const key = `${body.p_source}|${r.external_id}`; const old = state.external.get(key);
        const dup = !old && r.fingerprint ? [...state.external.values()].find(o => o.fingerprint === r.fingerprint && o.source !== body.p_source) : null;
        if (dup) { dup.also_seen = [...new Set([...(dup.also_seen ?? []), body.p_source])]; dup.last_seen_at = new Date().toISOString(); n++; continue; }
        state.external.set(key, old ? { ...old, ...Object.fromEntries(Object.entries(r).filter(([, v]) => v !== null && v !== undefined)), last_seen_at: new Date().toISOString() } : { id: crypto.randomUUID(), source: body.p_source, editorial_status: 'draft', verified_result: null, verified_at: null, first_seen_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), expires_at: new Date(Date.now() + 10 * 864e5).toISOString(), raw: {}, also_seen: [], score: 0, ...r });
        n++;
      }
      return send(res, 200, n);
    }
    if (url.pathname === '/rest/v1/source_settings') {
      if (req.method === 'POST') { state.sourceSettings.set(body.source, { ...state.sourceSettings.get(body.source), ...body }); return send(res, 201, {}); }
      const q = Object.fromEntries(url.searchParams);
      let rows = [...state.sourceSettings.values()];
      if (q.source?.startsWith('eq.')) rows = rows.filter(r => r.source === decodeURIComponent(q.source.slice(3)));
      if (q.enabled === 'eq.false') rows = rows.filter(r => r.enabled === false);
      return send(res, 200, rows.map(r => ({ source: r.source, enabled: r.enabled, route_order: r.route_order ?? [] })));
    }
    // Objetivo diario del waterfall (tabla `waterfall_settings`): una fila por organización, upsert por `org_id`.
    if (url.pathname === '/rest/v1/waterfall_settings') {
      if (state.waterfallMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.waterfall_settings' in the schema cache" });
      if (req.method === 'POST') { state.waterfallRow = { org_id: body.org_id, qualified_per_day: body.qualified_per_day, updated_by: body.updated_by, updated_at: body.updated_at }; return send(res, 201, null); }
      return send(res, 200, state.waterfallRow ? [state.waterfallRow] : []);
    }
    // Direcciones a vigilar (tabla `source_targets`): alta con 409 por duplicado, pausa y baja por `id=eq.<uuid>`; `targetsMissing` simula la migración sin aplicar.
    if (url.pathname === '/rest/v1/source_targets') {
      if (state.targetsMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.source_targets' in the schema cache" });
      state.targets ??= [];
      const id = (url.searchParams.get('id') ?? '').replace(/^eq\./, '');
      if (req.method === 'GET') return send(res, 200, state.targets.filter(t => t.org_id === 'cloud-wdc'));
      if (req.method === 'POST') {
        if (state.targets.some(t => t.org_id === body.org_id && t.source === body.source && t.url === body.url)) return send(res, 409, { code: '23505', message: 'duplicate key value' });
        const row = { id: globalThis.crypto.randomUUID(), enabled: true, created_at: new Date().toISOString(), ...body }; state.targets.push(row); return send(res, 201, [row]);
      }
      if (req.method === 'PATCH') { const row = state.targets.find(t => t.id === id); if (!row) return send(res, 200, []); Object.assign(row, body); return send(res, 200, [row]); }
      if (req.method === 'DELETE') { const i = state.targets.findIndex(t => t.id === id); if (i < 0) return send(res, 200, []); const [row] = state.targets.splice(i, 1); return send(res, 200, [row]); }
    }
    // Envíos del formulario de empleadores (tabla `employer_submissions`): filtros `eq.`/`gte.` como PostgREST, 409 por oferta repetida y baja por huella.
    if (url.pathname === '/rest/v1/employer_submissions') {
      if (state.employerMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.employer_submissions' in the schema cache" });
      state.employerSubmissions ??= [];
      const q = Object.fromEntries(url.searchParams); const eq = k => (q[k] ?? '').replace(/^eq\./, '');
      const match = r => (!q.org_id || r.org_id === eq('org_id')) && (!q.ip_hash || r.ip_hash === eq('ip_hash')) && (!q.contact_email || r.contact_email === decodeURIComponent(eq('contact_email')))
        && (!q.offer_external_id || r.offer_external_id === eq('offer_external_id')) && (!q.created_at || r.created_at >= decodeURIComponent(q.created_at.replace(/^gte\./, '')));
      if (req.method === 'GET') return send(res, 200, state.employerSubmissions.filter(match).map(r => ({ id: r.id })));
      if (req.method === 'POST') {
        if (state.employerSubmissions.some(r => r.org_id === body.org_id && r.offer_external_id === body.offer_external_id)) return send(res, 409, { code: '23505', message: 'duplicate key value' });
        state.employerSubmissions.push({ id: globalThis.crypto.randomUUID(), created_at: new Date().toISOString(), ...body }); return send(res, 201, null);
      }
      if (req.method === 'DELETE') { state.employerSubmissions = state.employerSubmissions.filter(r => !match(r)); return send(res, 200, []); }
    }
    // Avisos rápidos: consentimiento (`student_alert_prefs`, upsert por org+alumna) y cola (`student_alerts`, único org+alumna+oferta, reclamo por PATCH con filtro de estado).
    if (url.pathname === '/rest/v1/student_alert_prefs') {
      if (state.alertsMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.student_alert_prefs' in the schema cache" });
      state.alertPrefs ??= []; const q = Object.fromEntries(url.searchParams);
      if (req.method === 'POST') { const i = state.alertPrefs.findIndex(r => r.org_id === body.org_id && r.user_id === body.user_id); if (i >= 0) Object.assign(state.alertPrefs[i], body); else state.alertPrefs.push({ ...body }); return send(res, 201, [state.alertPrefs.find(r => r.org_id === body.org_id && r.user_id === body.user_id)]); }
      let rows = state.alertPrefs.filter(r => (!q.user_id?.startsWith('eq.') || r.user_id === q.user_id.slice(3)) && (q.opted_in_at !== 'not.is.null' || r.opted_in_at));
      const offset = Number(q.offset) || 0, limit = Number(q.limit) || 1000; return send(res, 200, rows.slice(offset, offset + limit));
    }
    if (url.pathname === '/rest/v1/student_alerts') {
      if (state.alertsMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.student_alerts' in the schema cache" });
      state.alertRows ??= []; const q = Object.fromEntries(url.searchParams); const eq = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      const ids = q.id?.startsWith('in.(') ? q.id.slice(4, -1).split(',') : q.id?.startsWith('eq.') ? [q.id.slice(3)] : null;
      const since = q.created_at?.startsWith('gte.') ? decodeURIComponent(q.created_at.slice(4)) : null;
      if (req.method === 'POST') {
        const out = []; for (const r of body) { if (state.alertRows.some(x => x.org_id === r.org_id && x.user_id === r.user_id && x.offer_id === r.offer_id)) continue; const row = { id: globalThis.crypto.randomUUID(), status: 'pending', reason: null, sent_at: null, created_at: new Date().toISOString(), ...r }; state.alertRows.push(row); out.push({ id: row.id, offer_id: row.offer_id }); }
        return send(res, 201, out);
      }
      const hit = state.alertRows.filter(r => (!eq('user_id') || r.user_id === eq('user_id')) && (!ids || ids.includes(r.id)) && (!eq('status') || r.status === eq('status')) && (!since || r.created_at >= since));
      if (req.method === 'PATCH') { hit.forEach(r => Object.assign(r, body)); return send(res, 200, hit.map(r => ({ id: r.id }))); }
      const offset = Number(q.offset) || 0, limit = Number(q.limit) || 1000; return send(res, 200, hit.slice(offset, offset + limit));
    }
    // Voz: consumo y incidencias de proveedor (tablas `voice_usage` y `voice_provider_events`); vacías, como la base recién migrada.
    if (url.pathname === '/rest/v1/voice_usage') return send(res, 200, req.method === 'GET' ? (state.voiceUsage ?? []) : null);
    if (url.pathname === '/rest/v1/voice_sessions' && req.method === 'GET') return send(res, 200, state.voiceSessions ?? []);
    if (url.pathname === '/rest/v1/student_voice_consent' && req.method === 'GET') return send(res, 200, state.voiceConsents ?? []);
    if (url.pathname === '/rest/v1/voice_settings') {
      if (state.voiceSettingsDown) return send(res, 503, {});
      if (req.method === 'GET') return send(res, 200, state.voiceSettings ? [state.voiceSettings] : []);
      state.voiceSettings = { ...state.voiceSettings, ...body }; return send(res, 201, null);
    }
    if (url.pathname === '/rest/v1/voice_provider_events') return send(res, req.method === 'GET' ? 200 : 201, req.method === 'GET' ? (state.voiceEvents ?? []) : null);
    // Modo del revisor IA (tabla `ai_review_settings`): una fila por organización.
    if (url.pathname === '/rest/v1/ai_review_settings') {
      if (state.aiModeMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.ai_review_settings' in the schema cache" });
      if (req.method === 'POST') { state.aiModeRow = { org_id: body.org_id, mode: body.mode, updated_by: body.updated_by, updated_at: body.updated_at }; return send(res, 201, null); }
      return send(res, 200, state.aiModeRow ? [state.aiModeRow] : []);
    }
    // Topes por proveedor (tabla `provider_budget`): upsert por (org_id, provider), como PostgREST con on_conflict.
    if (url.pathname === '/rest/v1/provider_budget') {
      if (state.providerBudgetMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.provider_budget' in the schema cache" });
      if (req.method === 'POST') {
        const at = state.providerBudget.findIndex(r => r.org_id === body.org_id && r.provider === body.provider);
        if (at >= 0) state.providerBudget[at] = { ...state.providerBudget[at], ...body }; else state.providerBudget.push({ ...body });
        return send(res, 201, null);
      }
      return send(res, 200, state.providerBudget);
    }
    if (url.pathname === '/rest/v1/external_ingest_runs') {
      if (req.method === 'POST') { state.ingestRuns.unshift({ ...body, created_at: new Date().toISOString() }); return send(res, 201, {}); }
      // PostgREST de verdad: `offset`/`limit` (el paginador pide hasta recibir una página vacía) y `created_at=gte.`.
      const q = Object.fromEntries(url.searchParams); let rows = state.ingestRuns;
      if (q.created_at?.startsWith('gte.')) rows = rows.filter(r => r.created_at >= decodeURIComponent(q.created_at.slice(4)));
      if (q.source?.startsWith('eq.')) rows = rows.filter(r => r.source === decodeURIComponent(q.source.slice(3)));
      // `or=(note.like.*coste_usd*,note.like.*respaldo SerpApi*)` como PostgREST: filtra notas por texto sin distinguir mayúsculas.
      if (q.or?.includes('note.like.')) {
        const terms = q.or.replace(/^\(|\)$/g, '').split(',').map(p => p.replace(/^note\.like\./i, '').replace(/^\*|\*$/g, '').toLowerCase()).filter(Boolean);
        rows = rows.filter(r => terms.some(term => String(r.note ?? '').toLowerCase().includes(term)));
      }
      const offset = Number(q.offset) || 0, limit = Number(q.limit) || 1000;
      return send(res, 200, rows.slice(offset, offset + limit));
    }
    if (url.pathname === '/rest/v1/students') {
      state.students ??= []; const q = Object.fromEntries(url.searchParams); const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      let rows = state.students.filter(r => (!eqv('email') || r.email === eqv('email')) && (!eqv('id') || r.id === eqv('id')) && (q.status !== 'neq.paused' || r.status !== 'paused') && (!eqv('access_by') || r.access_by === eqv('access_by')) && (!q.or?.includes('access_by') || r.access_by !== 'manual') && (!eqv('status') || r.status === eqv('status')) && (!q.user_id?.startsWith('in.(') || q.user_id.slice(4, -1).split(',').includes(r.user_id)));
      if (req.method === 'POST') {
        // PostgREST admite una fila o un array de filas (alta por lotes).
        const items = Array.isArray(body) ? body : [body]; const inserted = [];
        for (const item of items) {
          if (state.students.some(r => r.email === item.email)) return send(res, 409, {});
          const row = { id: crypto.randomUUID(), user_id: null, status: 'invited', org_id: 'cloud-wdc', created_at: new Date().toISOString(), ...item };
          state.students.unshift(row); inserted.push(row);
        }
        return send(res, 201, /return=representation/.test(req.headers.prefer ?? '') ? inserted : {});
      }
      if (req.method === 'PATCH' && state.accessMissing && 'access_by' in body) return send(res, 400, { code: 'PGRST204' });
      if (req.method === 'PATCH') { rows.forEach(r => Object.assign(r, body)); return send(res, 200, rows); }
      if (req.method === 'DELETE') { state.students = state.students.filter(r => !rows.includes(r)); return send(res, 204, {}); }
      // PostgREST real pagina: sin `offset`/`limit` el mock devolvía la misma página siempre y
      // `pagedRest` la leía como una lista truncada. Se ordena por la clave que pide el panel.
      const offset = Number(q.offset) || 0, limit = Number(q.limit) || 1000;
      const sorted = rows.slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || String(b.id).localeCompare(String(a.id)));
      return send(res, 200, sorted.slice(offset, offset + limit));
    }
    // Accesos según Scalix (migración 20261226). La API de ventas simulada está en el servidor del motor.
    if (url.pathname === '/rest/v1/access_sync_settings') {
      if (state.accessMissing) return send(res, 404, { code: 'PGRST205' });
      if (req.method === 'POST') { state.access = { live: false, grace_days: 10, last_total: null, last_run_at: null, last_ok: null, last_detail: null, ...body }; return send(res, 201, {}); }
      if (req.method === 'PATCH') { Object.assign(state.access, body); return send(res, 204, {}); }
      if (req.method === 'DELETE') { state.access = null; return send(res, 204, {}); }
      return send(res, 200, state.access ? [state.access] : []);
    }
    if (url.pathname === '/rest/v1/student_access_log') {
      state.accessLog ??= [];
      if (req.method === 'POST') { state.accessLog.unshift({ created_at: new Date().toISOString(), ...body }); return send(res, 201, {}); }
      return send(res, 200, state.accessLog.map(row => ({ ...row, students: state.students.find(s => s.id === row.student_id) ?? null })));
    }
    if (url.pathname === '/rest/v1/student_activity') {
      state.activity ??= []; const q = Object.fromEntries(url.searchParams);
      if (req.method === 'POST') { state.activity.unshift({ id: crypto.randomUUID(), org_id: 'cloud-wdc', created_at: new Date().toISOString(), ref: null, score: null, detail: {}, ...body }); return send(res, 201, []); }
      const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      const gte = q.created_at?.startsWith('gte.') ? decodeURIComponent(q.created_at.slice(4)) : null;
      let rows = state.activity.slice().sort((a, b) => b.created_at.localeCompare(a.created_at));
      if (eqv('org_id')) rows = rows.filter(r => r.org_id === eqv('org_id'));
      if (eqv('student_id')) rows = rows.filter(r => r.student_id === eqv('student_id'));
      if (gte) rows = rows.filter(r => r.created_at >= gte);
      // `limit` + `offset` como PostgREST: la lectura por páginas del servidor necesita avanzar.
      rows = rows.slice(Number(q.offset) || 0); if (Number(q.limit)) rows = rows.slice(0, Number(q.limit));
      return send(res, 200, rows);
    }
    if (url.pathname === '/rest/v1/student_challenges') {
      state.challenges ??= []; const q = Object.fromEntries(url.searchParams); const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      if (req.method === 'POST') { const row = { id: crypto.randomUUID(), org_id: 'cloud-wdc', created_by: null, created_at: new Date().toISOString(), ...body }; state.challenges.unshift(row); return send(res, 201, [row]); }
      let rows = state.challenges.filter(r => (!eqv('org_id') || r.org_id === eqv('org_id')) && (!eqv('student_id') || r.student_id === eqv('student_id')));
      rows.sort((a, b) => String(a.due_on).localeCompare(String(b.due_on)) || String(a.created_at).localeCompare(String(b.created_at)));
      const offset = Number(q.offset) || 0, limit = Number(q.limit);
      return send(res, 200, limit ? rows.slice(offset, offset + limit) : rows.slice(offset));
    }
    if (url.pathname === '/rest/v1/student_application_profiles') {
      state.appProfiles ??= new Map(); const q = Object.fromEntries(url.searchParams); const uid = q.user_id?.slice(3);
      if (req.method === 'POST') { const row = { ...state.appProfiles.get(body.user_id), ...body }; state.appProfiles.set(body.user_id, row); return send(res, 201, [row]); }
      if (req.method === 'DELETE') { state.appProfiles.delete(uid); return send(res, 204, {}); }
      return send(res, 200, state.appProfiles.has(uid) ? [state.appProfiles.get(uid)] : []);
    }
    if (url.pathname === '/rest/v1/student_saved_offers') {
      state.savedOffers ??= []; const q = Object.fromEntries(url.searchParams);
      const refs = q.offer_ref?.startsWith('in.(') ? q.offer_ref.slice(4, -1).split(',').map(ref => ref.replaceAll('"', '')) : null;
      const hit = row => `eq.${row.user_id}` === q.user_id && (!refs || refs.includes(row.offer_ref));
      if (req.method === 'POST') { for (const row of body) if (!state.savedOffers.some(o => o.user_id === row.user_id && o.offer_ref === row.offer_ref)) state.savedOffers.push(row); return send(res, 201, []); }
      if (req.method === 'DELETE') { if (!q.user_id) return send(res, 400, {}); state.savedOffers = state.savedOffers.filter(row => !hit(row)); return send(res, 204, {}); }
      const rows = state.savedOffers.filter(hit).reverse(), offset = Number(q.offset) || 0; return send(res, 200, rows.slice(offset, offset + (Number(q.limit) || 1000)));
    }
    if (url.pathname === '/rest/v1/student_applications') {
      state.applications ??= []; const q = Object.fromEntries(url.searchParams); const eqv = k => q[k]?.startsWith('eq.') ? q[k].slice(3) : null;
      const inList = k => q[k]?.startsWith('in.(') ? q[k].slice(4, -1).split(',') : null;
      const statusOk = a => { const list = inList('status'); return list ? list.includes(a.status) : (!eqv('status') || a.status === eqv('status')); };
      const mine = () => state.applications.filter(a => (!eqv('user_id') || a.user_id === eqv('user_id')) && (!eqv('id') || a.id === eqv('id')) && statusOk(a));
      // Paginado como PostgREST: `order` con varias columnas y dirección, `limit` + `offset`. Sin esto, la lectura por
      // páginas del servidor no avanzaría (devolvía la misma página siempre) y el tope de filas quedaría sin probar.
      const sorted = rows => {
        const keys = (q.order ?? 'updated_at.desc').split(',').map(part => { const [k, dir] = part.split('.'); return [k, dir === 'desc' ? -1 : 1]; });
        return rows.slice().sort((x, y) => { for (const [k, dir] of keys) { const a = String(x[k] ?? ''), b = String(y[k] ?? ''); if (a !== b) return a < b ? -dir : dir; } return 0; });
      };
      const slicePage = rows => { const offset = Number(q.offset) || 0; const limit = Number(q.limit); return limit ? rows.slice(offset, offset + limit) : rows.slice(offset); };
      if (req.method === 'POST') {
        if (state.applications.some(a => a.user_id === body.user_id && a.offer_ref === body.offer_ref)) return send(res, 201, []);
        const row = { id: crypto.randomUUID(), status: 'draft', notes: null, applied_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...body }; state.applications.push(row); return send(res, 201, [row]);
      }
      if (req.method === 'PATCH') { const hit = mine(); hit.forEach(a => Object.assign(a, body)); return send(res, 200, hit); }
      if (req.method === 'DELETE') { const hit = mine(); state.applications = state.applications.filter(a => !hit.includes(a)); return send(res, 200, hit); }
      return send(res, 200, slicePage(sorted(mine())));
    }
    if (url.pathname === '/rest/v1/student_profiles') {
      state.profiles ??= new Map(); const q = Object.fromEntries(url.searchParams); const uid = q.user_id?.slice(3);
      if (req.method === 'POST') { const row = { ...state.profiles.get(body.user_id), ...body }; state.profiles.set(body.user_id, row); return send(res, 201, [row]); }
      if (req.method === 'DELETE') { state.profiles.delete(uid); return send(res, 204, {}); }
      if (!uid) return send(res, 200, [...state.profiles.values()].slice(Number(q.offset) || 0));
      return send(res, 200, state.profiles.has(uid) ? [state.profiles.get(uid)] : []);
    }
    if (url.pathname === '/rest/v1/b2b_leads') {
      state.leads ??= new Map();
      if (req.method === 'POST') { for (const r of body) { const k = `${r.advertiser}|${r.market}`; state.leads.set(k, { id: state.leads.get(k)?.id ?? crypto.randomUUID(), status: 'nuevo', notes: null, first_seen_at: new Date().toISOString(), ...state.leads.get(k), ...r }); } return send(res, 201, {}); }
      if (req.method === 'PATCH') { const ids = url.searchParams.get('id').slice(4, -1).split(','); const hit = [...state.leads.values()].filter(l => ids.includes(l.id)); hit.forEach(l => Object.assign(l, body)); return send(res, 200, hit); }
      return send(res, 200, [...state.leads.values()]);
    }
    if (url.pathname === '/rest/v1/external_offers') {
      // Recuento por estado caído (lo usa `countsByStatus`): `select=id&limit=1` con `count=exact`.
      if (state.externalCountsFail && req.method === 'GET' && url.searchParams.get('select') === 'id' && url.searchParams.get('limit') === '1') return send(res, 500, { message: 'recuento caído' });
      const q = Object.fromEntries(url.searchParams); const ids = q.id?.startsWith('in.(') ? q.id.slice(4, -1).split(',') : q.id?.startsWith('eq.') ? [q.id.slice(3)] : null;
      let rows = [...state.external.values()];
      if (ids) rows = rows.filter(r => ids.includes(r.id));
      if (q.id?.startsWith('gt.')) rows = rows.filter(r => String(r.id) > decodeURIComponent(q.id.slice(3)));
      if (q.editorial_status?.startsWith('in.(')) rows = rows.filter(r => q.editorial_status.slice(4, -1).split(',').includes(r.editorial_status));
      else if (q.editorial_status) rows = rows.filter(r => `eq.${r.editorial_status}` === q.editorial_status);
      if (q.source) rows = rows.filter(r => `eq.${r.source}` === q.source);
      if (q.role === 'is.null') rows = rows.filter(r => !r.role); else if (q.role?.startsWith('eq.')) rows = rows.filter(r => r.role === q.role.slice(3)); else if (q.role?.startsWith('in.(')) rows = rows.filter(r => q.role.slice(4, -1).split(',').includes(r.role));
      if (q['auto_review->>why']) rows = rows.filter(r => `eq.${r.auto_review?.why}` === q['auto_review->>why']);
      if (q.spain === 'is.true') rows = rows.filter(r => r.spain === true);
      if (q.score?.startsWith('gte.')) rows = rows.filter(r => (r.score ?? 0) >= Number(q.score.slice(4)));
      if (q.reviewed_by?.startsWith('eq.')) rows = rows.filter(r => r.reviewed_by === q.reviewed_by.slice(3));
      if (q.reviewed_by?.startsWith('like.')) { const prefix = decodeURIComponent(q.reviewed_by.slice(5)).replace(/\*$/, ''); rows = rows.filter(r => (r.reviewed_by ?? '').startsWith(prefix)); }
      if (q.reviewed_at?.startsWith('gte.')) rows = rows.filter(r => r.reviewed_at && r.reviewed_at >= decodeURIComponent(q.reviewed_at.slice(4)));
      if (q.first_seen_at?.startsWith('gte.')) rows = rows.filter(r => r.first_seen_at && r.first_seen_at >= decodeURIComponent(q.first_seen_at.slice(4)));
      if (q.market?.startsWith('eq.')) rows = rows.filter(r => r.market === q.market.slice(3));
      if (q.expires_at?.startsWith('gt.')) rows = rows.filter(r => r.expires_at > decodeURIComponent(q.expires_at.slice(3)));
      if (q.or?.includes('verified_at.is.null')) { const lt = q.or.match(/verified_at\.lt\.([^,)]+)/)?.[1]; rows = rows.filter(r => !r.verified_at || (lt && r.verified_at < lt)); }
      else if (q.or?.includes('ilike')) { const term = decodeURIComponent(q.or.match(/title\.ilike\.\*([^*]*)\*/)?.[1] ?? '').toLowerCase(); rows = rows.filter(r => `${r.title} ${r.company ?? ''}`.toLowerCase().includes(term)); }
      if (req.method === 'PATCH') { for (const r of rows) Object.assign(r, body); return send(res, 200, rows); }
      if (q.order?.startsWith('id.asc')) rows.sort((a, b) => String(a.id).localeCompare(String(b.id)));
      else if (q.order?.startsWith('first_seen_at.asc')) rows.sort((a, b) => String(a.first_seen_at ?? '').localeCompare(String(b.first_seen_at ?? '')));
      else if (q.order?.startsWith('score.desc')) rows.sort((a, b) => (b.score ?? 0) - (a.score ?? 0) || String(b.posted_at ?? '').localeCompare(String(a.posted_at ?? '')));
      else rows.sort((a, b) => String(b.posted_at ?? '').localeCompare(String(a.posted_at ?? '')));
      const offset = Number(q.offset) || 0, limit = Number(q.limit) || 200, slice = rows.slice(offset, offset + limit);
      return send(res, 200, slice, /count=exact/.test(req.headers.prefer ?? '') ? { 'content-range': `${slice.length ? offset : '*'}-${offset + slice.length - 1}/${rows.length}` } : {});
    }
    // APIs oficiales simuladas: InfoJobs (Basic), Adzuna (app_id/app_key) y Jooble (clave en la ruta).
    if (url.pathname === '/api/9/offer') {
      if (req.headers.authorization !== 'Basic ' + Buffer.from('cid:good-key-1234').toString('base64')) return send(res, 401, {});
      return send(res, 200, { currentPage: 1, totalPages: 1, offers: [{ id: 'ij-1', title: 'Closer de ventas high ticket', author: { name: 'Acme' }, city: 'Madrid', province: { value: 'Madrid' }, link: 'https://www.infojobs.net/oferta-ij-1', salaryDescription: '30.000 €/año', teleworking: { key: 'solo-teletrabajo', value: 'Solo teletrabajo' }, published: '2026-10-15T08:00:00Z' }] });
    }
    // Ficha de la oferta: solo la piden las que ya puntúan alto (el cuerpo y el salario con periodo viven aquí).
    if (url.pathname.startsWith('/api/9/offer/')) {
      if (req.headers.authorization !== 'Basic ' + Buffer.from('cid:good-key-1234').toString('base64')) return send(res, 401, {});
      return send(res, 200, {
        id: url.pathname.slice('/api/9/offer/'.length), description: 'Buscamos closer con experiencia en ventas high ticket para el equipo comercial en España.',
        salaryMin: { amount: 30000, amountValue: '30.000 €', periodValue: 'Bruto/año' }, salaryMax: { amount: 45000, amountValue: '45.000 €', periodValue: 'Bruto/año' },
        teleworking: { key: 'solo-teletrabajo', value: 'Solo teletrabajo' },
      });
    }
    if (url.pathname === '/v1/api/jobs/es/search/1') {
      if (url.searchParams.get('app_key') !== 'good-key-1234') return send(res, 401, {});
      return send(res, 200, { results: [{ id: 123, title: 'Closer comercial remoto', company: { display_name: 'Beta' }, location: { display_name: 'Barcelona, España' }, redirect_url: 'https://www.adzuna.es/details/123', created: '2026-10-14T08:00:00Z', description: 'Buscamos una persona con experiencia en ventas para incorporar al equipo comercial de la empresa.' }] });
    }
    if (url.pathname === '/api/good-key-1234' && req.method === 'POST') {
      return send(res, 200, { totalCount: 1, jobs: [{ id: 77, title: 'Setter de ventas', company: 'Gamma', location: 'Valencia', source: 'jooble', type: 'Full-time', link: 'https://es.jooble.org/desc/77', snippet: 'Llama a leads para agendar citas de ventas con el equipo.', updated: '2026-10-13T08:00:00Z' }] });
    }
    // Tablas de actores y ejecuciones de Apify (PostgREST simulado).
    // Cuentas de Apify adicionales (migración 20261225).
    if (url.pathname === '/rest/v1/apify_accounts' || url.pathname === '/rest/v1/apify_account_sources') {
      if (state.apifyAccountsMissing) return send(res, 404, { code: 'PGRST205' });
      if (state.apifyAccountsDown) return send(res, 500, {});
      state.apifyAccounts ??= []; state.apifyAccountSources ??= new Map(); const q = Object.fromEntries(url.searchParams), id = q.id?.replace('eq.', '');
      if (url.pathname.endsWith('_sources')) {
        if (req.method === 'POST') { state.apifyAccountSources.set(body.source, body); return send(res, 201, {}); }
        if (req.method === 'DELETE') { state.apifyAccountSources.delete(q.source.replace('eq.', '')); return send(res, 204, {}); }
        return send(res, 200, [...state.apifyAccountSources.values()]);
      }
      const taken = other => body.apify_user_id && state.apifyAccounts.some(a => a.id !== other && a.apify_user_id === body.apify_user_id);
      if (req.method === 'POST') { if (taken()) return send(res, 409, {}); const row = { id: crypto.randomUUID(), enabled: true, ...body }; state.apifyAccounts.push(row); return send(res, 201, [row]); }
      if (req.method === 'PATCH') { if (taken(id)) return send(res, 409, {}); const rows = state.apifyAccounts.filter(a => a.id === id); rows.forEach(a => Object.assign(a, body)); return send(res, 200, rows); }
      if (req.method === 'DELETE') { state.apifyAccounts = state.apifyAccounts.filter(a => a.id !== id); for (const [k, v] of state.apifyAccountSources) if (v.account_id === id) state.apifyAccountSources.delete(k); return send(res, 204, {}); }
      return send(res, 200, state.apifyAccounts.filter(a => !id || a.id === id));
    }
    if (url.pathname === '/rest/v1/apify_actors') {
      const q = Object.fromEntries(url.searchParams); const id = q.id?.replace('eq.', '');
      if (req.method === 'POST') { state.apifyActors.push({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...body }); return send(res, 201, {}); }
      if (req.method === 'PATCH') {
        const src = q.source?.startsWith('eq.') ? decodeURIComponent(q.source.slice(3)) : null;
        // Como PostgREST: el filtro `status=eq./neq.` limita qué filas cambian y `return=representation` devuelve las cambiadas.
        const wanted = q.status?.startsWith('neq.') ? a => a.status !== q.status.slice(4) : q.status?.startsWith('eq.') ? a => a.status === q.status.slice(3) : () => true;
        const changed = [];
        for (const a of state.apifyActors) if ((id ? a.id === id : a.source === src) && wanted(a)) { Object.assign(a, body); changed.push({ ...a }); }
        return /return=representation/.test(req.headers.prefer ?? '') ? send(res, 200, changed) : send(res, 204, {});
      }
      if (req.method === 'DELETE') { state.apifyActors = state.apifyActors.filter(a => a.id !== id); state.apifyRuns = state.apifyRuns.filter(r => r.actor_id !== id); return send(res, 204, {}); }
      const offset = Number(q.offset) || 0, limit = Number(q.limit) || 1000;
      return send(res, 200, state.apifyActors.slice(offset, offset + limit));
    }
    if (url.pathname === '/rest/v1/paid_budget') { if (req.method === 'POST') state.paidBudget = { ...body }; return send(res, req.method === 'POST' ? 201 : 200, state.paidBudget ? [state.paidBudget] : []); }
    if (url.pathname === '/rest/v1/apify_runs') {
      const q = Object.fromEntries(url.searchParams); const rid = q.run_id?.replace('eq.', '');
      if (req.method === 'POST' && state.failRunPost) return send(res, 500, {});
      if (req.method === 'POST') { state.apifyRuns.unshift({ id: crypto.randomUUID(), started_at: new Date().toISOString(), finished_at: null, items_total: null, harvested: 0, cost_usd: null, error: null, ...body }); return send(res, 201, {}); }
      if (req.method === 'PATCH') { Object.assign(state.apifyRuns.find(r => r.run_id === rid) ?? {}, body); return send(res, 204, {}); }
      let rows = [...state.apifyRuns]; if (rid) rows = rows.filter(r => r.run_id === rid); if (q.started_by?.startsWith('neq.')) rows = rows.filter(r => r.started_by !== q.started_by.slice(4)); if (q.account_id) rows = rows.filter(r => q.account_id === 'is.null' ? !r.account_id : r.account_id === q.account_id.slice(3)); if (q.finished_at === 'is.null') rows = rows.filter(r => !r.finished_at); if (q.status?.startsWith('in.(')) rows = rows.filter(r => q.status.slice(4, -1).split(',').includes(r.status)); if (q.started_at?.startsWith('gte.')) rows = rows.filter(r => r.started_at >= decodeURIComponent(q.started_at.slice(4)));
      if (q.order?.startsWith('id.asc')) rows.sort((a, b) => String(a.id ?? '').localeCompare(String(b.id ?? '')));
      const offset = Number(q.offset) || 0;
      return send(res, 200, rows.slice(offset, offset + (Number(q.limit) || 100)));
    }
    // API de Apify simulada: solo la clave «good-key-1234» es válida.
    // Tienda de Apify (pública, sin token): búsqueda y metadatos de los actores `store-*` de las pruebas.
    // `state.storeActors` dice qué existe, cuál está obsoleto y en qué estado quedó su build por defecto.
    if (url.pathname === '/v2/store') {
      state.storeCalls.push(Object.fromEntries(url.searchParams));
      if (state.storeDown || (state.storeFailExact && (url.searchParams.get('search') ?? '').toLowerCase() === state.storeFailExact)) return send(res, 503, {});
      const term = (url.searchParams.get('search') ?? '').toLowerCase();
      const items = Object.keys(state.storeActors ?? {}).filter(id => id.includes(term.split(' ')[0].replace(/[^a-z0-9]/g, '')) || term === '')
        .map(id => { const [username, name] = id.split('~'); return { id, username, name, title: state.storeActors[id].title ?? name, description: `Buscador ${name}`, stats: { totalUsers: state.storeActors[id].users ?? 100, totalRuns: 5000 } }; });
      return send(res, 200, { data: { items } });
    }
    const storeAct = url.pathname.match(/^\/v2\/acts\/(store-[^/]+)(\/builds\/default)?$/);
    if (storeAct && req.method === 'GET') {
      const a = state.storeActors?.[storeAct[1]];
      if (!a) return send(res, 404, {});
      if (storeAct[2]) return send(res, 200, { data: { status: a.build ?? 'SUCCEEDED', inputSchema: a.noSchema ? null : JSON.stringify({ properties: a.props ?? { query: { type: 'string' }, maxItems: { type: 'integer' } }, required: a.required ?? [] }) } });
      return send(res, 200, { data: a.hideDeprecated ? {} : { isDeprecated: Boolean(a.deprecated) } });
    }
    const apifyMatch = url.pathname.match(/^\/v2\/(acts\/([^/]+)\/(builds\/default|runs)|actor-runs\/([^/]+)|datasets\/([^/]+)\/items)$/);
    if (apifyMatch) {
      if (bearer !== 'good-key-1234' && !bearer?.startsWith('second-key-')) return send(res, 401, {});
      if (state.apifyFailActors?.has(apifyMatch[2]) && apifyMatch[3]) return send(res, 404, {}); // buscador «caído» en pruebas de repuestos
      if (apifyMatch[3] === 'builds/default') {
        const strict = apifyMatch[2].includes('strict');
        return send(res, 200, { data: { inputSchema: JSON.stringify({ properties: strict ? { mandatoryField: { type: 'string' }, search_term: { type: 'string' } } : { search_term: { type: 'string' }, location: { type: 'string' }, results_wanted: { type: 'integer' }, hours_old: { type: 'integer' }, country_indeed: { type: 'string' }, site_name: { type: 'array', items: { type: 'string' } }, proxyConfiguration: { type: 'object' } }, required: strict ? ['mandatoryField'] : ['search_term'] }) } });
      }
      if (apifyMatch[3] === 'runs' && req.method === 'POST') {
        if (state.apifyRunReject) return send(res, 403, { error: { type: 'platform-feature-disabled', message: 'Monthly usage hard limit exceeded. Raise the limit in Settings.' } }); // Apify rechaza arrancar (límite de uso), con la clave bien
        const n = state.apifyCalls.length + 1; state.apifyCalls.push({ actor: apifyMatch[2], query: Object.fromEntries(url.searchParams), input: body, auth: bearer });
        return send(res, 201, { data: { id: 'RUN' + n + 'abcdef', defaultDatasetId: 'DS' + n, status: 'RUNNING' } });
      }
      if (state.apifyGone?.has(apifyMatch[4])) return send(res, 404, {}); // búsqueda que Apify ya borró
      if (apifyMatch[4]) return send(res, 200, { data: { status: state.apifyStatus, defaultDatasetId: 'DS1', usageTotalUsd: 0.07 } });
      if (apifyMatch[5]) { const o = Number(url.searchParams.get('offset')) || 0, l = Number(url.searchParams.get('limit')) || 100; return send(res, 200, state.apifyItems.slice(o, o + l)); }
    }
    // Flujos, eventos, bloqueos y preferencias de recordatorios (migración 20261216).
    if (url.pathname === '/rest/v1/email_flows') {
      if (state.emailFlowTablesMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.email_flows' in the schema cache" });
      state.emailFlows ??= new Map(); const q = Object.fromEntries(url.searchParams); const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      if (req.method === 'POST') {
        const row = { org_id: body.org_id, key: body.key, enabled: Boolean(body.enabled), delay_days: body.delay_days ?? null, updated_by: body.updated_by ?? null, updated_at: body.updated_at ?? new Date().toISOString() };
        state.emailFlows.set(`${row.org_id}|${row.key}`, row);
        return send(res, 201, /return=representation/.test(req.headers.prefer ?? '') ? [row] : null);
      }
      const rows = [...state.emailFlows.values()].filter(r => (!eqv('org_id') || r.org_id === eqv('org_id')) && (!eqv('key') || r.key === eqv('key')));
      return send(res, 200, rows.slice(0, Number(q.limit) || rows.length));
    }
    if (url.pathname === '/rest/v1/email_events') {
      if (state.emailFlowTablesMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.email_events' in the schema cache" });
      state.emailEvents ??= []; const q = Object.fromEntries(url.searchParams); const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      if (req.method === 'POST') {
        if (state.emailEvents.some(r => r.id === body.id)) return send(res, 201, null);
        const row = { created_at: new Date().toISOString(), ...body };
        state.emailEvents.unshift(row);
        return send(res, 201, /return=representation/.test(req.headers.prefer ?? '') ? [row] : null);
      }
      const gte = q.created_at?.startsWith('gte.') ? decodeURIComponent(q.created_at.slice(4)) : null;
      const rows = state.emailEvents.filter(r => (!eqv('org_id') || r.org_id === eqv('org_id')) && (!gte || r.created_at >= gte)).slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const offset = Number(q.offset) || 0, limit = Number(q.limit) || 10000;
      return send(res, 200, rows.slice(offset, offset + limit));
    }
    if (url.pathname === '/rest/v1/email_suppressions') {
      if (state.emailFlowTablesMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.email_suppressions' in the schema cache" });
      state.emailSuppressions ??= new Map(); const q = Object.fromEntries(url.searchParams); const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      if (req.method === 'POST') {
        const row = { reason: 'manual', detail: null, created_by: null, created_at: new Date().toISOString(), ...body };
        state.emailSuppressions.set(`${row.org_id}|${row.email}`, row);
        return send(res, 201, /return=representation/.test(req.headers.prefer ?? '') ? [row] : null);
      }
      if (req.method === 'DELETE') {
        for (const [k, v] of state.emailSuppressions) if ((!eqv('org_id') || v.org_id === eqv('org_id')) && (!eqv('email') || v.email === eqv('email'))) state.emailSuppressions.delete(k);
        return send(res, 204, {});
      }
      const rows = [...state.emailSuppressions.values()].filter(r => (!eqv('org_id') || r.org_id === eqv('org_id')) && (!eqv('email') || r.email === eqv('email'))).slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const offset = Number(q.offset) || 0, limit = Number(q.limit) || 200;
      return send(res, 200, rows.slice(offset, offset + limit));
    }
    if (url.pathname === '/rest/v1/student_email_prefs') {
      if (state.emailFlowTablesMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.student_email_prefs' in the schema cache" });
      state.studentEmailPrefs ??= []; const q = Object.fromEntries(url.searchParams); const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      if (req.method === 'POST') {
        const i = state.studentEmailPrefs.findIndex(r => r.org_id === body.org_id && r.user_id === body.user_id);
        const row = { updated_at: new Date().toISOString(), ...body };
        if (i >= 0) state.studentEmailPrefs[i] = { ...state.studentEmailPrefs[i], ...row }; else state.studentEmailPrefs.push(row);
        const saved = state.studentEmailPrefs.find(r => r.org_id === body.org_id && r.user_id === body.user_id);
        return send(res, 201, /return=representation/.test(req.headers.prefer ?? '') ? [saved] : null);
      }
      let rows = state.studentEmailPrefs.filter(r => (!eqv('org_id') || r.org_id === eqv('org_id')) && (!eqv('user_id') || r.user_id === eqv('user_id')) && (q.reminders_opted_in_at !== 'not.is.null' || r.reminders_opted_in_at));
      rows = rows.slice().sort((a, b) => String(a.user_id).localeCompare(String(b.user_id)));
      const offset = Number(q.offset) || 0, limit = Number(q.limit) || 1000;
      return send(res, 200, rows.slice(offset, offset + limit));
    }
    // Plantillas de correo editables y su historial/registro. `emailTablesMissing` simula la migración sin aplicar.
    if (url.pathname === '/rest/v1/email_templates') {
      if (state.emailTablesMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.email_templates' in the schema cache" });
      const q = Object.fromEntries(url.searchParams); const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      if (req.method === 'POST') {
        const row = { org_id: body.org_id, key: body.key, subject: body.subject, preheader: body.preheader ?? '', html: body.html, text_body: body.text_body ?? null, updated_by: body.updated_by ?? null, updated_at: body.updated_at ?? new Date().toISOString() };
        state.emailTemplates.set(`${row.org_id}|${row.key}`, row);
        return send(res, 201, /return=representation/.test(req.headers.prefer ?? '') ? [row] : null);
      }
      if (req.method === 'DELETE') { for (const [k, v] of state.emailTemplates) if (v.org_id === eqv('org_id') && v.key === eqv('key')) state.emailTemplates.delete(k); return send(res, 204, {}); }
      const rows = [...state.emailTemplates.values()].filter(r => (!eqv('org_id') || r.org_id === eqv('org_id')) && (!eqv('key') || r.key === eqv('key')));
      return send(res, 200, rows.slice(0, Number(q.limit) || rows.length));
    }
    if (url.pathname === '/rest/v1/email_template_versions') {
      if (state.emailTablesMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.email_template_versions' in the schema cache" });
      const q = Object.fromEntries(url.searchParams); const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      if (req.method === 'POST') {
        const row = { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...body };
        state.emailTemplateVersions.unshift(row);
        return send(res, 201, /return=representation/.test(req.headers.prefer ?? '') ? [row] : null);
      }
      const rows = state.emailTemplateVersions.filter(r => (!eqv('org_id') || r.org_id === eqv('org_id')) && (!eqv('template_key') || r.template_key === eqv('template_key')) && (!eqv('id') || r.id === eqv('id')));
      return send(res, 200, rows.slice(0, Number(q.limit) || 15));
    }
    if (url.pathname === '/rest/v1/email_log') {
      if (state.emailTablesMissing) return send(res, 404, { code: 'PGRST205', message: "Could not find the table 'public.email_log' in the schema cache" });
      const q = Object.fromEntries(url.searchParams); const eqv = k => q[k]?.startsWith('eq.') ? decodeURIComponent(q[k].slice(3)) : null;
      if (req.method === 'POST') { state.emailLog.unshift({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...body }); return send(res, 201, null); }
      const gte = q.created_at?.startsWith('gte.') ? decodeURIComponent(q.created_at.slice(4)) : null;
      const keys = q.template_key?.startsWith('in.(') ? q.template_key.slice(4, -1).split(',') : null;
      const rows = state.emailLog.filter(r => (!keys || keys.includes(r.template_key)) && (!eqv('org_id') || r.org_id === eqv('org_id')) && (!eqv('template_key') || r.template_key === eqv('template_key')) && (!eqv('recipient') || r.recipient === eqv('recipient')) && (!gte || r.created_at >= gte)).slice().sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      const offset = Number(q.offset) || 0, limit = Number(q.limit) || 10;
      return send(res, 200, rows.slice(offset, offset + limit));
    }
    // Resend simulando: solo una clave que empiece por `re_` puede enviar; el envío se registra con su destinatario.
    if (url.pathname === '/emails' && req.method === 'POST') {
      if (!bearer.startsWith('re_')) return send(res, 401, { message: 'API key is invalid' });
      state.emails.push({ from: body.from, to: body.to, subject: body.subject, text: body.text, html: body.html });
      return send(res, 200, { id: 'email-' + state.emails.length });
    }
    // Proveedores externos simulados: solo la clave «good-key» es válida.
    const key = bearer || url.searchParams.get('api_key');
    if (url.pathname === '/domains' && key === 'restricted-key-1234') return send(res, 401, { name: 'restricted_api_key' }); // Resend: clave de solo envío
    if (url.pathname === '/v2/users/me' && bearer?.startsWith('second-key-')) return send(res, 200, { data: { id: bearer.slice(0, 12) } });
    if (['/v2/users/me', '/account.json', '/openai/v1/models', '/v1/models', '/domains'].includes(url.pathname)) { state.providerCalls = (state.providerCalls ?? 0) + 1; return send(res, key === 'good-key-1234' ? 200 : 401, {}); }
    send(res, 404, {});
  }).listen(authPort);

  // Motor cloud simulado: mismas reglas de payload que versionPayloadError del Worker (campos permitidos).
  const ALLOWED = ['headline', 'role', 'short_summary', 'what_they_are_looking_for', 'what_you_would_do', 'why_it_may_be_interesting', 'compensation_summary', 'location_summary', 'experience_summary', 'language_requirements', 'application_type', 'application_url', 'next_step'];
  state.patches = []; state.verifies = [];
  state.opps = [
    { id: 'opp-1', job_id: 'job-1', original_title: 'Closer de ventas B2B (remoto)', company: 'Acme Servicios', source_url: 'https://example.com/a', source: 'jobtoday', editorial_status: 'draft', opportunity_status: 'verifying', connection_type: 'external_application', created_at: '2026-10-15T08:00:00Z', updated_at: '2026-10-15T08:00:00Z', location: 'Madrid, España' },
    { id: 'opp-2', job_id: 'job-2', original_title: 'Setter y Closer de ventas', company: 'Beta Growth', source_url: 'https://example.com/b', source: 'freehire-latam', editorial_status: 'draft', opportunity_status: 'verifying', connection_type: 'external_application', created_at: '2026-10-14T08:00:00Z', updated_at: '2026-10-14T08:00:00Z', location: 'Austin, Texas' },
    { id: 'opp-3', job_id: 'job-3', original_title: 'Desarrollador Backend', company: 'Gamma', source_url: 'https://example.com/c', source: 'himalayas', editorial_status: 'draft', opportunity_status: 'verifying', connection_type: 'external_application', created_at: '2026-10-13T08:00:00Z', updated_at: '2026-10-13T08:00:00Z', location: 'Remoto' },
  ];
  const engine = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x'); const body = ['POST', 'PATCH'].includes(req.method) ? await read(req) : {};
    if (state.enginePaused === 'allowance') { res.writeHead(429, { 'content-type': 'text/plain;charset=UTF-8' }); return res.end('This site has reached its hosting allowance. Please try again later.'); }
    if (state.enginePaused === 'error') { res.writeHead(500, { 'content-type': 'text/html' }); return res.end('<html><body>Internal error</body></html>'); }
    if (state.engineDown && url.pathname.startsWith('/v1/')) return send(res, 503, { detail: 'Site temporarily unavailable' });
    if (url.pathname === '/ventas/clientes') {
      if (req.headers.authorization !== 'Bearer clave-de-ventas-0123456789') return send(res, 401, {});
      if (state.salesRedirect) { res.writeHead(302, { location: '/ventas/otra' }); return res.end(); }
      if (state.salesDown) return send(res, 503, {});
      return send(res, 200, { version: 1, total: state.salesTotal ?? state.sales.length, sin_email: 0, clientes: state.sales });
    }
    if (url.pathname === '/page/ok') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<h1>Closer de ventas en Madrid</h1>'); }
    if (url.pathname === '/page/gone') return send(res, 404, {});
    if (url.pathname === '/api/status') return send(res, 200, { catalog_active: 12, raw_items: 300, latest_run: { day: '2026-10-16', status: 'completed', completed_at: '2026-10-16T08:00:00Z', sources: [] },
      write_allowance: { available: true, ok: true, reason: null, month: '2026-10', month_writes: 205672, day_writes: 1200, day_max: 25000, max: 425000, config: { month: 500000, day: 30000, ratio: 0.85 } },
      subrequests: { ceiling: 1000, max: 1000, reserve: 34, budget: 966, free_sources: 30, paid_sources: 10, fetch_cost: 196, deferred: [] } });
    if (url.pathname === '/api/funnel' && state.engineFunnelFail) return send(res, 503, { detail: 'motor caído (prueba)' });
    if (url.pathname === '/api/funnel') return send(res, 200, { last_run: { id: 'run-mock', day: '2026-10-16', status: 'completed' }, totales: { elegible: 9, fuentes_gratis: { total: 3, medidas: 3, dando: 2, ceros: ['ats-ashby-pennylane'], pct: 66.7, cumple_80: false, cobertura_pct: 100, completa: true, sin_medir: [], alerta: null, ventana_7d: { pct: 66.7, dando: 2, total: 3 } } }, sources: [{ code: 'jobtoday', name: 'JobToday España', revisadas: 16, catalogo: 10, elegible: 4, seleccionada: 1, run_status: 'completed', roles: { closer: 3, account_executive: 1 } }, { code: 'ats-ashby-pennylane', name: 'Pennylane', revisadas: null, catalogo: 0, elegible: 0, seleccionada: 0, run_status: 'failed', fuente: 'HTTP 401', roles: {} }, { code: 'jobtoday-closers', name: 'JobToday Closers', revisadas: 5, catalogo: 5, elegible: 5, seleccionada: 0, run_status: 'completed', roles: { closer: 4 } }] });
    if (url.pathname === '/api/audit') return send(res, 200, { day: '2026-10-16', slugs: [{ source: 'jobtoday', slug: 'closer-de-ventas', status: 'ok', http_status: 200, canonical_url: null }] });
    if (url.pathname === '/v1/opportunities/search' && req.method === 'POST') {
      const mk = n => Array.from({ length: n }, (_, i) => ({ id: 'v' + i, role: 'closer', role_label: 'Closer', original_title: 'Closer ' + i, company: 'C' + i, compensation: 'No publicada', location: 'Madrid', modality: 'Remoto', source_name: 'jobtoday.com', source_code: 'jobtoday', source_url: 'https://x.test/' + i, published_at: null }));
      const items = body.role === 'closer' ? mk(7) : mk(12); return send(res, 200, { items, total: items.length, selection_total: 0 });
    }
    if (!url.pathname.startsWith('/v1/admin/opportunities')) return send(res, 404, {});
    if (req.headers['x-admin-token'] !== 'engine-token') return send(res, 401, { detail: 'no' });
    const m = url.pathname.match(/^\/v1\/admin\/opportunities\/([^/]+)(\/verify)?$/);
    if (!m) {
      const status = url.searchParams.get('status');
      const items = state.opps.filter(o => !status || o.editorial_status === status).map(({ location, ...o }) => o);
      const counts = {}; for (const o of state.opps) counts[o.editorial_status] = (counts[o.editorial_status] ?? 0) + 1;
      return send(res, 200, { items, total: items.length, counts });
    }
    const opp = state.opps.find(o => o.id === m[1]); if (!opp) return send(res, 404, { detail: 'Oportunidad no encontrada' });
    if (m[2] && req.method === 'POST') { state.verifies.push(opp.id); return send(res, 200, { result: 'open', reason_code: 'content_matches', checked_at: new Date().toISOString(), valid_until: null, method: 'GET', opportunity_status: 'active', next_step_enabled: true, status_reason: null }); }
    if (req.method === 'PATCH') {
      const unknown = Object.keys(body.version_payload ?? {}).filter(k => !ALLOWED.includes(k));
      if (unknown.length) return send(res, 422, { detail: 'Campos no permitidos en version_payload: ' + unknown.sort().join(', ') });
      state.patches.push({ id: opp.id, status: body.editorial_status, payload: body.version_payload }); opp.editorial_status = body.editorial_status;
      return send(res, 200, { id: opp.id, version: 2, editorial_status: body.editorial_status });
    }
    return send(res, 200, { ...opp, version: 1,
      // Payload tal como lo escribe el collector (raw-shape): trae campos que el PATCH NO admite.
      version_payload: { title: opp.original_title, company: opp.company, location: opp.location, url: opp.source_url, salary: null, posted_at: null, application_type: 'unknown', next_step: { enabled: false } },
      job_snapshot: { title: opp.original_title, company: opp.company, location: opp.location, salary: null, posted_at: null, source_url: opp.source_url, source: opp.source },
      vigencia: { expires_at: null, activa: true }, verificacion: { last_verified_at: null, verified_until: null, status_reason: null } });
  }).listen(enginePort);
  return { state, close: () => { auth.close(); engine.close(); } };
}
