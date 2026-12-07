// Claves de voz: la comprobación tiene que decir POR QUÉ rechaza (2026-12-07).
// Medido contra la API real: ElevenLabs contesta 401 `{"detail":{"status":"invalid_api_key"}}` a una clave mala y
// `missing_permissions` a una clave restringida que sí sirve para texto a voz; /v1/models responde 200 sin permiso
// de cuenta. Antes el panel decía «Clave rechazada (HTTP 401)» y se perdían las dos causas.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voicekeys.mjs
import assert from 'node:assert/strict';

const { elevenlabsProbe, deepgramProbe } = await import('../../apps/web/lib/integrations.ts');

const realFetch = globalThis.fetch;
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const ctl = (status, code) => ({ detail: { type: 'authentication_error', code: 'unauthorized', message: code === 'invalid_api_key' ? 'Invalid API key' : 'The API key you used is missing the permission user_read', status: code } });

const seen = [];
const withFetch = async (handler, run) => {
  globalThis.fetch = async (url, init) => { seen.push({ url: String(url), headers: init?.headers ?? {} }); return handler(String(url)); };
  try { return await run(); } finally { globalThis.fetch = realFetch; }
};

// 1) Clave buena: se lee la cuenta y se da por válida.
{
  seen.length = 0;
  const out = await withFetch(u => u.endsWith('/v1/user/subscription') ? json(200, { tier: 'free' }) : json(500, {}),
    () => elevenlabsProbe('  sk_buena  '));
  assert.equal(out.ok, true);
  assert.match(out.detail, /válida/i);
  assert.equal(seen[0].headers['xi-api-key'], 'sk_buena', 'la clave va sin espacios y en xi-api-key');
}

// 2) Clave RESTRINGIDA (sin permiso de cuenta) pero válida para voz: /v1/models responde 200 → NO se rechaza.
{
  seen.length = 0;
  const out = await withFetch(u => u.endsWith('/v1/user/subscription') ? json(401, ctl(401, 'missing_permissions')) : json(200, [{ model_id: 'eleven_multilingual_v2' }]),
    () => elevenlabsProbe('sk_restringida'));
  assert.equal(out.ok, true, 'una clave restringida sirve para voz y no puede anunciarse como rechazada');
  assert.match(out.detail, /missing_permissions/);
  assert.equal(seen.length, 2, 'se probaron los dos endpoints');
}

// 3) Clave inválida: se dice el código REAL y qué hacer, no un «rechazada» mudo.
{
  const out = await withFetch(() => json(401, ctl(401, 'invalid_api_key')), () => elevenlabsProbe('sk_mala'));
  assert.equal(out.ok, false);
  assert.match(out.detail, /invalid_api_key/);
  assert.match(out.detail, /cópiala otra vez/);
}

// 4) Las comillas pegadas con la clave no la invalidan (error clásico al copiar del panel de ElevenLabs).
{
  seen.length = 0;
  const out = await withFetch(u => u.endsWith('/v1/user/subscription') ? json(200, { tier: 'creator' }) : json(500, {}),
    () => elevenlabsProbe('"sk_con_comillas"'));
  assert.equal(out.ok, true);
  assert.equal(seen[0].headers['xi-api-key'], 'sk_con_comillas');
}

// 5) Deepgram: si la clave no puede emitir token pero sí listar proyectos, sigue siendo válida.
{
  const out = await withFetch(u => u.endsWith('/v1/auth/token') ? json(403, { err_msg: 'INSUFFICIENT_PERMISSIONS', err_code: 'FORBIDDEN' }) : json(200, { projects: [] }),
    () => deepgramProbe('dg_restringida'));
  assert.equal(out.ok, true, 'una clave sin permiso de token sirve para voz');
  assert.match(out.detail, /INSUFFICIENT_PERMISSIONS/);
}

// 6) Deepgram con clave mala: se dice el código real del proveedor.
{
  const out = await withFetch(() => json(401, { err_msg: 'INVALID_AUTH', err_code: 'INVALID_AUTH' }), () => deepgramProbe('dg_mala'));
  assert.equal(out.ok, false);
  assert.match(out.detail, /INVALID_AUTH/);
}

console.log('PASS  Claves de voz: ElevenLabs y Deepgram dicen el código real y no rechazan una clave restringida');
