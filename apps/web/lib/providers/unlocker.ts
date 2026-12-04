import { resolveBrightDataConfig, unlockHtml, fetchApiHtml, BrightDataError } from './brightdata';
import { obscuraConfigured, obscuraHtml, obscuraName, type ObscuraSocketFactory } from './obscura';

// Proveedores que devuelven el HTML de una página (no una lista estructurada). Se usan SOLO donde ya
// existe un extractor probado —JSON-LD `JobPosting` o RSS—, nunca como sustituto de un portal que la app
// no sabe leer. Dos presets documentados: ZenRows y ScrapingBee (una petición GET con `url` + clave).
// Ninguno se marca «operativo» sin una llamada real; el panel enseña su estado real de clave.

export type UnlockerProvider = 'brightdata' | 'zenrows' | 'scrapingbee';

export type UnlockerPreset = {
  id: UnlockerProvider;
  name: string;
  usdPerRequest: number;
  docs: string;
  /** Lo que hay que pegar en el panel. */
  secretHint: string;
  /** ZenRows y ScrapingBee construyen la URL; Bright Data usa su propio cliente y no la necesita. */
  build?: (secret: string, url: string) => string;
};

export const UNLOCKER_PRESETS: Record<UnlockerProvider, UnlockerPreset> = {
  brightdata: {
    id: 'brightdata',
    name: 'Bright Data · Web Unlocker',
    usdPerRequest: 0.0015,
    docs: 'https://docs.brightdata.com/products/web-unlocker/quickstart',
    secretHint: 'API key:zona SERP:zona Unlocker',
  },
  zenrows: {
    id: 'zenrows',
    name: 'ZenRows',
    usdPerRequest: 0.002,
    docs: 'https://www.zenrows.com/documentation',
    secretHint: 'API key de ZenRows',
    build: (secret, url) => `https://api.zenrows.com/v1/?apikey=${encodeURIComponent(secret)}&url=${encodeURIComponent(url)}&js_render=true`,
  },
  scrapingbee: {
    id: 'scrapingbee',
    name: 'ScrapingBee',
    usdPerRequest: 0.002,
    docs: 'https://www.scrapingbee.com/documentation/',
    secretHint: 'API key de ScrapingBee',
    build: (secret, url) => `https://app.scrapingbee.com/api/v1/?api_key=${encodeURIComponent(secret)}&url=${encodeURIComponent(url)}&render_js=true`,
  },
};

export type HtmlResult = { html: string; requests: number; costUsd: number };

/**
 * Trae el HTML de una URL con el proveedor elegido. Bright Data exige la zona del Unlocker en su
 * secreto (`API key:zona SERP:zona Unlocker`); ZenRows y ScrapingBee llevan la clave en la URL.
 */
export async function fetchHtml(
  provider: UnlockerProvider,
  secret: string,
  url: string,
  options: { timeoutMs?: number; fetchImpl?: typeof fetch } = {},
): Promise<HtmlResult> {
  if (!/^https:\/\//i.test(url)) throw new BrightDataError('Solo se leen páginas HTTPS públicas', 422);
  const { timeoutMs = 20_000, fetchImpl = fetch } = options;
  if (provider === 'brightdata') {
    // La API key sola es válida: la zona del Unlocker se descubre en la cuenta (gratis) si no vino escrita.
    const { config } = await resolveBrightDataConfig(secret, { timeoutMs, fetchImpl, useCache: false });
    if (!config) throw new BrightDataError('Formato de clave de Bright Data incorrecto', 422);
    // Con zona de Web Unlocker se usa esa; sin ella, la Fetch API (solo API key), para no dejar la vía parada por un dato de la cuenta.
    return config.unlockerZone ? unlockHtml(config, url, { timeoutMs, fetchImpl }) : fetchApiHtml(config, url, { timeoutMs, fetchImpl });
  }
  const preset = UNLOCKER_PRESETS[provider];
  const target = preset.build!(secret, url);
  let last: BrightDataError | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    let response: Response;
    try {
      response = await fetchImpl(target, { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      last = new BrightDataError(`No se pudo contactar con ${preset.name}: ${(err as Error).message}`, null, attempt);
      if (attempt === 1) continue;
      throw last;
    }
    const text = await response.text().catch(() => '');
    // Se cobra por intento: el tope reserva los dos antes de lanzar.
    if (response.ok && text.trim()) return { html: text, requests: attempt, costUsd: attempt * preset.usdPerRequest };
    const retryable = response.status === 429 || response.status >= 500;
    last = new BrightDataError(`${preset.name} respondió HTTP ${response.status}${text ? `: ${text.slice(0, 160)}` : ''}`, response.status, attempt);
    if (!retryable || attempt === 2) throw last;
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  throw last ?? new BrightDataError(`${preset.name} no respondió`, null, 2);
}

export const unlockerProvider = (value: unknown): value is UnlockerProvider =>
  typeof value === 'string' && value in UNLOCKER_PRESETS;

// Navegador propio para páginas que se pintan con JavaScript. Tres opciones, ninguna cobra por petición a terceros:
//   · Obscura (github.com/h4ckf0r0day/obscura, Apache-2.0), primero: no arranca Chromium y su `--stealth` aleatoriza la
//     huella por sesión, así que un portal con detección de bots no lo reconoce como Chrome headless. Se habla por CDP
//     (`OBSCURA_URL`, ws(s):// del servidor; `OBSCURA_CDP_TOKEN` si escucha fuera del loopback).
//   · Cloudflare Browser Rendering (la web ya corre en Cloudflare: no hace falta otro servidor). Contrato leído en
//     developers.cloudflare.com (2026-11-22): `POST /client/v4/accounts/{id}/browser-rendering/content` con `{url}` y un
//     token con permiso «Browser Run - Edit»; responde `{success, result: "<html>"}`. Se activa con CF_BROWSER_ACCOUNT_ID
//     y CF_BROWSER_TOKEN. Tiene cuota y límite de uso según el plan de Workers.
//   · Browserless de código abierto (`ghcr.io/browserless/chromium`) en un servidor aparte: `POST {BROWSERLESS_URL}/content`
//     con `{url}` devuelve el HTML. BROWSERLESS_URL (https) y BROWSERLESS_TOKEN. Licencia SSPL-1.0.
// Precedencia: Obscura → Cloudflare → Browserless. Los dos últimos son Chromium y quedan como respaldo: si Obscura falla
// y hay otro configurado, se usa sin anunciarlo; la causa de Obscura solo se escribe si el respaldo también falla. Sin
// ninguna configurada, esta vía no existe y se dice.
const cfReady = (env: NodeJS.ProcessEnv) => /^[a-f0-9]{32}$/i.test((env.CF_BROWSER_ACCOUNT_ID ?? '').trim()) && Boolean((env.CF_BROWSER_TOKEN ?? '').trim());
const browserlessReady = (env: NodeJS.ProcessEnv) => /^https:\/\//i.test((env.BROWSERLESS_URL ?? '').trim());
export const browserConfigured = (env: NodeJS.ProcessEnv = process.env) => obscuraConfigured(env) || cfReady(env) || browserlessReady(env);
export const browserName = (env: NodeJS.ProcessEnv = process.env) => obscuraConfigured(env) ? obscuraName : cfReady(env) ? 'Cloudflare Browser Rendering' : browserlessReady(env) ? 'Browserless' : null;

export async function renderHtml(url: string, options: { timeoutMs?: number; settleMs?: number; fetchImpl?: typeof fetch; env?: NodeJS.ProcessEnv; socket?: ObscuraSocketFactory } = {}): Promise<string> {
  const { timeoutMs = 20_000, settleMs, fetchImpl = fetch, env = process.env, socket } = options;
  if (!/^https:\/\//i.test(url)) throw new BrightDataError('Solo se leen páginas HTTPS públicas', 422);
  const fallback = cfReady(env) || browserlessReady(env);
  const problems: string[] = [];
  if (obscuraConfigured(env)) {
    try { return await obscuraHtml(url, { timeoutMs, env, socket, settleMs }); }
    catch (err) {
      if (!fallback) throw new BrightDataError((err as Error).message, (err as BrightDataError).status ?? null, 0);
      problems.push(`Obscura: ${(err as Error).message}`);
    }
  }
  if (!fallback) {
    throw new BrightDataError('Sin navegador propio: falta OBSCURA_URL (ws:// o wss:// del servidor CDP de Obscura), CF_BROWSER_ACCOUNT_ID + CF_BROWSER_TOKEN o BROWSERLESS_URL (https).', 422);
  }
  const cloudflare = cfReady(env);
  const name = cloudflare ? 'Cloudflare Browser Rendering' : 'Browserless';
  const target = cloudflare
    ? `${(env.CF_API_BASE ?? 'https://api.cloudflare.com').replace(/\/+$/, '')}/client/v4/accounts/${env.CF_BROWSER_ACCOUNT_ID!.trim()}/browser-rendering/content`
    : `${env.BROWSERLESS_URL!.trim().replace(/\/+$/, '')}/content${(env.BROWSERLESS_TOKEN ?? '').trim() ? `?token=${encodeURIComponent(env.BROWSERLESS_TOKEN!.trim())}` : ''}`;
  let response: Response;
  try {
    response = await fetchImpl(target, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(timeoutMs),
      headers: { 'Content-Type': 'application/json', ...(cloudflare ? { Authorization: `Bearer ${env.CF_BROWSER_TOKEN!.trim()}` } : {}) },
      body: JSON.stringify(cloudflare ? { url, gotoOptions: { waitUntil: 'networkidle0' } } : { url, waitForTimeout: 2_000 }),
    });
  } catch (err) {
    throw new BrightDataError([...problems, `No se pudo contactar con ${name}: ${(err as Error).message}`].join(' · '), null, 0);
  }
  const text = await response.text().catch(() => '');
  if (!response.ok) throw new BrightDataError([...problems, `${name} respondió HTTP ${response.status}${text ? `: ${text.slice(0, 160)}` : ''}`].join(' · '), response.status, 0);
  let html = text;
  if (cloudflare) {
    let payload: { success?: boolean; result?: unknown; errors?: Array<{ message?: string }> } | null = null;
    try { payload = JSON.parse(text); } catch { throw new BrightDataError(`${name} devolvió algo que no es JSON`, 200, 0); }
    if (!payload?.success || typeof payload.result !== 'string') throw new BrightDataError(`${name}: ${payload?.errors?.map(e => e.message).filter(Boolean).join(' · ') || 'sin HTML en la respuesta'}`, 200, 0);
    html = payload.result;
  }
  if (!html.trim()) throw new BrightDataError(`${name} devolvió una página vacía`, 200, 0);
  return html;
}
