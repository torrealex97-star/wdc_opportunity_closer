import type { NextRequest } from 'next/server';
import { originBlocked } from '../../../../lib/adminAuth';
import { jsonObject } from '../../../../lib/jsonBody';
import { callModel, hasModelKey, modelKey, providerFailure, resolveModel } from '../../../../lib/aiProvider';
import { clientIp, createTurnBudget } from '../../../../lib/practiceBudget';
import { hostAllowed } from '../../../../lib/urlGuard';
import { MAX_CALL_CHARS } from '../../../../lib/callReview';
import { SPEAKER_PROMPT, SPEAKER_SCHEMA, applySpeakers, callLines, isLabelled, numbered } from '../../../../lib/speakerLabels';
import { youtubeId } from '../../../../lib/youtube';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Prepara una llamada real para revisarla. Tres entradas —audio, enlace o texto— y una sola salida:
// la transcripción etiquetada VENDEDOR/CLIENTE que después se puntúa. Nada se guarda: el audio y el
// texto se usan en esta petición y se descartan. Si no se puede transcribir o extraer, se dice con
// esas palabras en vez de inventar una llamada.
const MODEL = resolveModel(process.env.PRACTICE_MODEL);
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const IP_DAILY = 30;
// Tope del despliegue: sin él, cambiar de IP (o inventar la cabecera de la cadena de proxies) multiplicaba
// IP_DAILY y con ello el gasto de transcripción y de modelo. Va antes que la IP para que un tope agotado
// no siga consumiendo cuotas de IP.
const GLOBAL_DAILY = 300;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_YOUTUBE_HTML_BYTES = 4 * 1024 * 1024;
const MAX_CAPTIONS_BYTES = 4 * 1024 * 1024;
const MAX_BODY_BYTES = MAX_AUDIO_BYTES + 1024 * 1024;
const MAX_REDIRECTS = 3;
// Tope por salto y por lectura del enlace. `REVIEW_LINK_TIMEOUT_MS` solo existe para las pruebas (mínimo 50 ms).
const LINK_TIMEOUT_MS = 10_000;
const linkTimeoutMs = () => {
  const value = Number(process.env.REVIEW_LINK_TIMEOUT_MS);
  return Number.isFinite(value) && value >= 50 ? value : LINK_TIMEOUT_MS;
};
const budget = createTurnBudget();

// Entidades en una sola pasada: decodificar `&amp;` y después `&lt;` convertiría `&amp;lt;` en `<`,
// que no es lo que decía el HTML.
const ENTITIES: Record<string, string> = { amp: '&', quot: '"', '#39': "'", lt: '<', gt: '>', nbsp: ' ' };
const decode = (value: string) => value.replace(/&(amp|quot|#39|lt|gt|nbsp);/g, (entity, name: string) => ENTITIES[name] ?? entity);

// Los cierres de script/style admiten atributos y espacios (`</script >`); el filtro no puede depender
// de que estén limpios o el texto del script acabaría en la transcripción.
const stripHtml = (html: string) => decode(html
  .replace(/<script\b[^>]*>[\s\S]*?<\/script[^>]*>/gi, ' ')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style[^>]*>/gi, ' ')
  .replace(/<\/(p|div|li|br|h[1-6])>/gi, '\n')
  .replace(/<[^>]+>/g, ' '))
  .replace(/[ \t]+/g, ' ')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

// Lee como mucho `maxBytes`: una página enorme no se carga entera en memoria por una petición ajena.
async function readText(response: Response, maxBytes = MAX_HTML_BYTES): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return (await response.text()).slice(0, maxBytes);
  const decoder = new TextDecoder();
  let out = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value?.byteLength ?? 0;
    out += decoder.decode(value, { stream: true });
    if (size >= maxBytes) { try { await reader.cancel(); } catch { /* ya cortado */ } break; }
  }
  return out.slice(0, maxBytes);
}

// Una lectura cortada por el tope o por el tiempo devuelve null; el llamador explica la causa.
async function safeRead(response: Response, maxBytes: number): Promise<string | null> {
  try { return await readText(response, maxBytes); }
  catch { try { await response.body?.cancel(); } catch { /* cuerpo ya cerrado */ } return null; }
}

// Sigue las redirecciones a mano: `redirect: 'follow'` dejaba que un enlace de Fathom/Drive acabara en una
// IP interna sin volver a comprobarlo. Cada salto pasa por `hostAllowed` (sin allowlist: los destinos
// legítimos de Google cambian de subdominio) y solo se aceptan https y como mucho tres saltos.
async function fetchPage(start: URL): Promise<{ ok: true; html: string } | { ok: false; detail: string }> {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const guard = hostAllowed(url.href, { allowlist: null });
    if (!guard.ok) return { ok: false, detail: 'Ese enlace apunta a un destino que no se puede abrir desde aquí.' };
    const response = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0', 'accept-language': 'es' }, redirect: 'manual', signal: AbortSignal.timeout(linkTimeoutMs()) }).catch(() => null);
    if (!response) return { ok: false, detail: 'No se pudo abrir el enlace.' };
    if (response.status >= 300 && response.status < 400) {
      try { await response.body?.cancel(); } catch { /* el 3xx no trae contenido útil */ }
      const location = response.headers.get('location');
      if (!location) return { ok: false, detail: `El enlace redirige sin destino (HTTP ${response.status}).` };
      let next: URL;
      try { next = new URL(location, url); } catch { return { ok: false, detail: 'El enlace redirige a una URL no válida.' }; }
      if (next.protocol !== 'https:') return { ok: false, detail: 'El enlace redirige fuera de https.' };
      url = next;
      continue;
    }
    if (!response.ok) return { ok: false, detail: `No se pudo abrir el enlace (HTTP ${response.status}).` };
    const html = await safeRead(response, MAX_HTML_BYTES);
    if (html === null) return { ok: false, detail: 'No se pudo leer el enlace completo.' };
    return { ok: true, html };
  }
  return { ok: false, detail: 'El enlace da demasiadas vueltas de redirección.' };
}

// YouTube publica las pistas de subtítulos en el HTML del vídeo. Sin pista no hay transcripción:
// no se inventa a partir del título.
async function fromYouTube(id: string): Promise<{ ok: true; text: string } | { ok: false; detail: string }> {
  const page = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(id)}`, { headers: { 'user-agent': 'Mozilla/5.0', 'accept-language': 'es' }, signal: AbortSignal.timeout(linkTimeoutMs()) }).catch(() => null);
  if (!page?.ok) return { ok: false, detail: 'No se pudo abrir el vídeo de YouTube.' };
  const html = await safeRead(page, MAX_YOUTUBE_HTML_BYTES);
  if (html === null) return { ok: false, detail: 'No se pudo leer el vídeo de YouTube.' };
  const match = html.match(/"captionTracks":(\[.*?\])/);
  if (!match) return { ok: false, detail: 'Ese vídeo no tiene subtítulos públicos, así que no hay transcripción que evaluar. Pega el texto o sube el audio.' };
  const tracks = (() => { try { return JSON.parse(match[1].replace(/\\u0026/g, '&')) as Array<{ baseUrl?: string; languageCode?: string }>; } catch { return []; } })();
  const track = tracks.find(item => item.languageCode?.startsWith('es')) ?? tracks[0];
  if (!track?.baseUrl) return { ok: false, detail: 'No se encontró una pista de subtítulos utilizable en ese vídeo.' };
  const captions = await fetch(track.baseUrl, { signal: AbortSignal.timeout(linkTimeoutMs()) }).catch(() => null);
  if (!captions?.ok) return { ok: false, detail: 'YouTube no entregó los subtítulos del vídeo.' };
  const captionsText = await safeRead(captions, MAX_CAPTIONS_BYTES);
  if (captionsText === null) return { ok: false, detail: 'No se pudieron leer los subtítulos del vídeo.' };
  const text = decode(captionsText.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  if (text.length < 80) return { ok: false, detail: 'Los subtítulos del vídeo están vacíos.' };
  return { ok: true, text };
}

// Fathom publica la transcripción en su página de compartir. Se busca el bloque con hablantes y, si
// no aparece, el texto visible como último recurso (el modelo después separa quién habla).
async function fromPage(url: URL): Promise<{ ok: true; text: string } | { ok: false; detail: string }> {
  const host = url.hostname.replace(/^www\./, '');
  const page = await fetchPage(url);
  if (!page.ok) return { ok: false, detail: page.detail };
  const html = page.html;
  // Comparación exacta del host: un subdominio o un dominio que contenga el texto no es Drive.
  if (host === 'drive.google.com' && /accounts\.google\.com|sign in to continue/i.test(html)) {
    return { ok: false, detail: 'Ese enlace de Drive no es público. Compártelo como «cualquiera con el enlace» o pega la transcripción.' };
  }
  const transcript = html.match(/"transcript"\s*:\s*(\[[\s\S]*?\])\s*[,}]/);
  if (transcript) {
    const lines = (() => {
      try {
        const items = JSON.parse(transcript[1]) as Array<{ speaker?: string; text?: string; speaker_name?: string }>;
        return items.map(item => `${(item.speaker_name ?? item.speaker ?? '').toString()}: ${item.text ?? ''}`.trim()).filter(line => line.length > 5);
      } catch { return []; }
    })();
    if (lines.length) return { ok: true, text: lines.join('\n') };
  }
  const text = stripHtml(html);
  if (text.length < 200) return { ok: false, detail: 'La página no expone la transcripción de forma legible. Pega el texto o sube el audio.' };
  return { ok: true, text: text };
}

async function extractLink(raw: string): Promise<{ ok: true; text: string } | { ok: false; detail: string }> {
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, detail: 'El enlace no es una URL válida.' }; }
  if (!/^https?:$/.test(url.protocol)) return { ok: false, detail: 'Solo se aceptan enlaces http o https.' };
  const host = url.hostname.replace(/^www\./, '');
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
    const id = youtubeId(url);
    if (!id) return { ok: false, detail: 'Ese enlace de YouTube no apunta a un vídeo.' };
    return fromYouTube(id);
  }
  if (host === 'fathom.video' || host === 'drive.google.com' || host === 'docs.google.com') return fromPage(url);
  return { ok: false, detail: 'Por ahora se aceptan enlaces de Fathom, Google Drive y YouTube. De otro sitio, pega la transcripción.' };
}

async function labelSpeakers(text: string): Promise<{ ok: true; transcript: string } | { ok: false; detail: string }> {
  // Se avisa en vez de recortar: una llamada sin su final se evaluaría como si no hubiera cierre.
  if (text.length > MAX_CALL_CHARS) return { ok: false, detail: 'La llamada es demasiado larga para revisarla entera. Trae solo el tramo que quieras mejorar.' };
  if (isLabelled(text)) return { ok: true, transcript: text };
  const lines = callLines(text);
  const result = await callModel({
    model: MODEL,
    messages: [{ role: 'system', content: SPEAKER_PROMPT }, { role: 'user', content: numbered(lines) }],
    temperature: 0, maxTokens: 6000, schema: { name: 'call_speakers', schema: SPEAKER_SCHEMA },
  });
  if (!result.ok) return { ok: false, detail: result.error === 'too_long' ? 'La llamada es demasiado larga para revisarla entera. Trae solo el tramo que quieras mejorar.' : 'No se ha podido separar quién habla. Inténtalo otra vez o pega la llamada con «VENDEDOR:» y «CLIENTE:».' };
  const transcript = applySpeakers(lines, result.content);
  return transcript ? { ok: true, transcript } : { ok: false, detail: 'No se ha podido separar quién habla. Inténtalo otra vez o pega la llamada con «VENDEDOR:» y «CLIENTE:».' };
}

async function transcribe(file: File): Promise<{ ok: true; text: string } | { ok: false; detail: string }> {
  // La misma clave que el resto de la IA: la del despliegue o la pegada en el panel.
  const key = await modelKey();
  if (!key) return { ok: false, detail: 'La transcripción de audio no está configurada en este despliegue. Pega la transcripción o usa un enlace con subtítulos.' };
  if (file.size > MAX_AUDIO_BYTES) return { ok: false, detail: `El audio supera ${Math.round(MAX_AUDIO_BYTES / 1024 / 1024)} MB. Súbelo más corto o pega la transcripción.` };
  const base = (process.env.GROQ_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, '');
  const body = new FormData();
  body.set('file', file, file.name || 'llamada.mp3');
  body.set('model', process.env.PRACTICE_TRANSCRIBE_MODEL || 'whisper-large-v3-turbo');
  body.set('language', 'es');
  body.set('response_format', 'text');
  const response = await fetch(`${base}/audio/transcriptions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}` },
    body,
  }).catch(() => null);
  if (!response) return { ok: false, detail: 'No se pudo contactar con el servicio de transcripción.' };
  if (!response.ok) {
    return { ok: false, detail: response.status === 413 ? 'El audio es demasiado largo para el servicio de transcripción.' : `El servicio de transcripción falló (HTTP ${response.status}).` };
  }
  const text = (await response.text()).trim();
  if (text.length < 40) return { ok: false, detail: 'La transcripción salió vacía o casi vacía: el audio puede estar mudo o ser demasiado corto.' };
  return { ok: true, text };
}

export async function POST(request: NextRequest) {
  if (originBlocked(request)) return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  const noStore = { 'Cache-Control': 'no-store' };
  const declared = Number(request.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return Response.json({ detail: 'La petición es demasiado grande.' }, { status: 413, headers: noStore });
  }
  // Global primero y en la misma comprobación que la IP: si el despliegue ya está agotado, no se gasta ni
  // una llamada más, venga de donde venga la petición.
  if (budget.spend('global', GLOBAL_DAILY) === null || budget.spend(`ip:${clientIp(request.headers)}`, IP_DAILY) === null) {
    return Response.json({ detail: 'La preparación de llamadas ha alcanzado su límite de hoy. Vuelve mañana.' }, { status: 429, headers: noStore });
  }
  const type = request.headers.get('content-type') ?? '';
  try {
    if (type.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('audio');
      if (!(file instanceof File)) return Response.json({ detail: 'Falta el archivo de audio.' }, { status: 422, headers: noStore });
      const transcribed = await transcribe(file);
      if (!transcribed.ok) return Response.json({ detail: transcribed.detail }, { status: 422, headers: noStore });
      if (!(await hasModelKey())) return providerFailure('missing_key', 'La separación de hablantes');
      const labeled = await labelSpeakers(transcribed.text);
      if (!labeled.ok) return Response.json({ detail: labeled.detail }, { status: 422, headers: noStore });
      return Response.json({ transcript: labeled.transcript, source: 'audio' }, { headers: noStore });
    }
    const body = await jsonObject(request) as { url?: unknown; text?: unknown };
    if (!(await hasModelKey())) return providerFailure('missing_key', 'La revisión de llamadas');
    let raw: string;
    let source: 'texto' | 'enlace';
    if (typeof body.url === 'string' && body.url.trim()) {
      const extracted = await extractLink(body.url.trim());
      if (!extracted.ok) return Response.json({ detail: extracted.detail }, { status: 422, headers: noStore });
      raw = extracted.text;
      source = 'enlace';
    } else if (typeof body.text === 'string' && body.text.trim()) {
      raw = body.text.trim();
      source = 'texto';
    } else {
      return Response.json({ detail: 'Envía un enlace, un texto o un audio.' }, { status: 422, headers: noStore });
    }
    const labeled = await labelSpeakers(raw);
    if (!labeled.ok) return Response.json({ detail: labeled.detail }, { status: 422, headers: noStore });
    return Response.json({ transcript: labeled.transcript, source }, { headers: noStore });
  } catch {
    return Response.json({ detail: 'No se pudo preparar la llamada.' }, { status: 500, headers: noStore });
  }
}
