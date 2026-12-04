import { BrightDataError } from './brightdata';

// Obscura (github.com/h4ckf0r0day/obscura, Apache-2.0) es un motor de navegador headless escrito en Rust: ejecuta
// JavaScript con V8 y habla Chrome DevTools Protocol, pero **no arranca un proceso Chromium** y su modo `--stealth`
// aleatoriza la huella por sesión (`navigator.webdriver=false`, UA/GPU/pantalla coherentes, bloqueo de rastreadores).
// Por eso va antes que Cloudflare Browser Rendering y Browserless: esas dos son Chromium y un portal con detección de
// bots las reconoce. Se le habla por su servidor CDP, así que la app no necesita Puppeteer ni Playwright:
//
//   obscura serve --port 9222 --stealth                                  (loopback, sin token)
//   OBSCURA_CDP_TOKEN=… obscura serve --host 0.0.0.0 --stealth           (fuera del loopback: token obligatorio)
//
// Secuencia medida contra `obscura 0.2.8` (2026-12-03, macOS arm64, `serve --stealth`): `Target.createTarget`
// (`about:blank`) → `Target.attachToTarget` (`flatten`) → `Page.navigate` → `Runtime.evaluate`
// (`document.documentElement.outerHTML`, `returnByValue`). `DOM.getOuterHTML` también responde, pero exige dos
// llamadas; se lee con `Runtime.evaluate` y se espera a `document.readyState === 'complete'` para no quedarse con el
// esqueleto de una página que aún se está pintando.

export type ObscuraSocket = {
  send(data: string): void;
  close(): void;
  addEventListener(type: 'message' | 'open' | 'error' | 'close', listener: (event: { data?: unknown }) => void): void;
};

/** Abre la conexión CDP. Se inyecta en las pruebas; en producción usa `WebSocket` (o el Upgrade de `fetch` con token). */
export type ObscuraSocketFactory = (endpoint: string, token: string | null) => Promise<ObscuraSocket>;

/**
 * Endpoint CDP a partir de `OBSCURA_URL`. Acepta `ws(s)://…` tal cual y también `http(s)://host:puerto`, que se
 * convierte a `ws(s)://host:puerto/devtools/browser` (la ruta que anuncia el propio servidor al arrancar).
 * `null` si no está configurado o la URL no es utilizable: entonces esta vía no existe y se dice, no se supone.
 */
export const obscuraEndpoint = (env: NodeJS.ProcessEnv = process.env): string | null => {
  const raw = (env.OBSCURA_URL ?? '').trim();
  if (!raw) return null;
  let url: URL;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol === 'http:') url.protocol = 'ws:';
  else if (url.protocol === 'https:') url.protocol = 'wss:';
  else if (url.protocol !== 'ws:' && url.protocol !== 'wss:') return null;
  if (!url.pathname || url.pathname === '/') url.pathname = '/devtools/browser';
  return url.toString();
};

export const obscuraConfigured = (env: NodeJS.ProcessEnv = process.env) => obscuraEndpoint(env) !== null;

export const obscuraName = 'Obscura';

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Fallo de esta vía: sin código HTTP ni intentos cobrados (Obscura no cobra por petición). */
const providerError = (message: string) => new BrightDataError(message, null, 0);

/** Conexión por defecto: el token va en `Authorization: Bearer`, como pide el servidor. */
const defaultSocket: ObscuraSocketFactory = async (endpoint, token) => {
  if (token) {
    // La API `WebSocket` del navegador/Worker no acepta cabeceras; el Upgrade por `fetch` sí, y devuelve el socket
    // en `response.webSocket` cuando el servidor contesta 101.
    let response: Response;
    try {
      response = await fetch(endpoint, { headers: { Upgrade: 'websocket', Connection: 'Upgrade', Authorization: `Bearer ${token}` } });
    } catch (err) { throw providerError(`No se pudo contactar con Obscura en ${endpoint}: ${(err as Error).message}`); }
    const socket = (response as unknown as { webSocket?: ObscuraSocket }).webSocket;
    if (!socket) throw providerError(`Obscura no aceptó la conexión con token en ${endpoint} (HTTP ${response.status})`);
    return socket;
  }
  return await new Promise<ObscuraSocket>((resolve, reject) => {
    let socket: ObscuraSocket;
    try { socket = new WebSocket(endpoint) as unknown as ObscuraSocket; }
    catch (err) { reject(providerError(`No se pudo abrir ${endpoint}: ${(err as Error).message}`)); return; }
    // Si no abre a tiempo o falla, se cierra aquí: un socket a medio abrir no se queda vivo detrás del error.
    const giveUp = (message: string) => {
      try { socket.close(); } catch { /* el socket ya puede estar cerrado */ }
      reject(providerError(message));
    };
    const timer = setTimeout(() => giveUp(`Obscura no aceptó la conexión en ${endpoint} a tiempo`), 8_000);
    socket.addEventListener('open', () => { clearTimeout(timer); resolve(socket); });
    socket.addEventListener('error', () => { clearTimeout(timer); giveUp(`No se pudo conectar con Obscura en ${endpoint}`); });
  });
};

type Command = { resolve: (value: Record<string, unknown>) => void; reject: (error: Error) => void; method: string };

export type ObscuraOptions = {
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  socket?: ObscuraSocketFactory;
  /** Margen tras `readyState === 'complete'` para dejar terminar el pintado. */
  settleMs?: number;
};

/**
 * HTML de la página ya pintada por Obscura. Solo HTTPS públicos, igual que el resto de lecturas del cron.
 * Cualquier fallo es un `BrightDataError` con la causa escrita; nunca se devuelve una página inventada.
 */
export async function obscuraHtml(url: string, options: ObscuraOptions = {}): Promise<string> {
  const { timeoutMs = 20_000, env = process.env, socket = defaultSocket, settleMs = 250 } = options;
  if (!/^https:\/\//i.test(url)) throw new BrightDataError('Solo se leen páginas HTTPS públicas', 422);
  const endpoint = obscuraEndpoint(env);
  if (!endpoint) throw new BrightDataError('Sin navegador Obscura: falta OBSCURA_URL (ws:// o wss:// del servidor CDP).', 422);
  const token = (env.OBSCURA_CDP_TOKEN ?? '').trim() || null;

  let ws: ObscuraSocket;
  try { ws = await socket(endpoint, token); }
  catch (err) { throw err instanceof BrightDataError ? err : providerError(`No se pudo conectar con Obscura en ${endpoint}: ${(err as Error).message}`); }

  const deadline = Date.now() + Math.max(timeoutMs, 1_000);
  const pending = new Map<number, Command>();
  let nextId = 0;

  ws.addEventListener('message', event => {
    let message: { id?: number; method?: string; result?: Record<string, unknown>; error?: { message?: string; code?: number } };
    try { message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data)); } catch { return; }
    if (typeof message.id !== 'number') return;
    const command = pending.get(message.id);
    if (!command) return;
    pending.delete(message.id);
    if (message.error) command.reject(providerError(`Obscura ${command.method}: ${message.error.message ?? `error ${message.error.code}`}`));
    else command.resolve(message.result ?? {});
  });

  const send = (method: string, params: Record<string, unknown> = {}, sessionId?: string) => new Promise<Record<string, unknown>>((resolve, reject) => {
    const remaining = deadline - Date.now();
    if (remaining <= 0) { reject(providerError(`Obscura no respondió a ${method} a tiempo`)); return; }
    const id = ++nextId;
    const timer = setTimeout(() => { if (pending.delete(id)) reject(providerError(`Obscura no respondió a ${method} en ${Math.round(timeoutMs / 1_000)} s`)); }, remaining);
    pending.set(id, { method, resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    try { ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); }
    catch (err) { pending.delete(id); clearTimeout(timer); reject(providerError(`Obscura no aceptó ${method}: ${(err as Error).message}`)); }
  });

  /** Valor de una expresión leída en la pestaña; CDP lo devuelve en `result.result.value` con `returnByValue`. */
  const evaluate = async (expression: string, sessionId: string) =>
    ((await send('Runtime.evaluate', { expression, returnByValue: true }, sessionId)).result as { value?: unknown } | undefined)?.value;

  let targetId: string | null = null;
  try {
    const created = await send('Target.createTarget', { url: 'about:blank' });
    targetId = typeof created.targetId === 'string' ? created.targetId : null;
    if (!targetId) throw providerError('Obscura no devolvió la pestaña creada');
    const attached = await send('Target.attachToTarget', { targetId, flatten: true });
    const sessionId = typeof attached.sessionId === 'string' ? attached.sessionId : null;
    if (!sessionId) throw providerError('Obscura no abrió la sesión de la pestaña');
    await send('Page.navigate', { url }, sessionId);

    // Se espera al documento terminado, con su propio presupuesto: si no llega, se lee lo que haya y, si está vacío,
    // el error lo dice. Una página que nunca termina no bloquea el cron.
    const settleDeadline = Math.min(deadline, Date.now() + Math.max(3_000, Math.floor(timeoutMs / 2)));
    while (Date.now() < settleDeadline) {
      // Un fallo al preguntar no corta la espera: el bucle ya está topado por el plazo y la lectura final da la causa.
      const state = await evaluate('document.readyState', sessionId).catch(() => undefined);
      if (state === 'complete') break;
      await sleep(150);
    }
    if (settleMs > 0) await sleep(settleMs);

    const html = await evaluate('document.documentElement.outerHTML', sessionId);
    if (typeof html !== 'string' || !html.trim()) throw providerError('Obscura devolvió una página vacía');
    return html;
  } finally {
    if (targetId) await send('Target.closeTarget', { targetId }).catch(() => undefined);
    try { ws.close(); } catch { /* el socket ya puede estar cerrado */ }
  }
}
