// Plantillas de correo editables desde el panel: motor de plantilla puro (sin red ni BD), valores por defecto
// y validación. Lo usan el servidor (envíos) y el editor del panel (vista previa), así que no importa nada
// de Node ni de Supabase.
//
// Sintaxis: {{variable}} (en HTML se escapa solo), {{{variable}}} (HTML crudo, solo para bloques de confianza),
// {{#each lista}}…{{/each}} y {{#if variable}}…{{else}}…{{/if}}. Una variable desconocida se pinta vacía:
// el correo no se rompe ni filtra el nombre de la variable a la alumna.

export const EMAIL_KEYS = ['access', 'recovery', 'welcome', 'offers', 'reminder', 'engine_alert'] as const;
export type EmailKey = (typeof EMAIL_KEYS)[number];
export const DEFAULT_SITE_URL = 'https://app.womendigitalclosers.com';

export type EmailTemplate = { key: EmailKey; subject: string; preheader: string; html: string; text_body: string };
export type EmailVariable = { name: string; label: string; sample: string };
export type EmailMeta = { key: EmailKey; name: string; trigger: string; description: string; audience: string; internal?: boolean; variables: EmailVariable[] };

export const isEmailKey = (value: unknown): value is EmailKey => typeof value === 'string' && (EMAIL_KEYS as readonly string[]).includes(value);

export const EMAIL_META: Record<EmailKey, EmailMeta> = {
  access: {
    key: 'access', name: 'Acceso al portal', trigger: 'Al dar acceso a una alumna o pulsar «Enviar acceso».',
    description: 'Le dice que ya tiene acceso y le da el enlace para crear su contraseña.',
    audience: 'Alumna invitada',
    variables: [
      { name: 'email', label: 'Email de la alumna', sample: 'alumna@ejemplo.com' },
      { name: 'action_url', label: 'Enlace para crear la contraseña', sample: 'Enlace de Supabase Auth con su token' },
      { name: 'site_url', label: 'Dirección de la web', sample: DEFAULT_SITE_URL },
    ],
  },
  recovery: {
    key: 'recovery', name: 'Recuperación de contraseña', trigger: 'Cuando la alumna pulsa «¿Has olvidado tu contraseña?».',
    description: 'Le envía un enlace para elegir una contraseña nueva. Si no lo pidió ella, puede ignorarlo.',
    audience: 'Alumna con acceso',
    variables: [
      { name: 'email', label: 'Email de la alumna', sample: 'alumna@ejemplo.com' },
      { name: 'action_url', label: 'Enlace para cambiar la contraseña', sample: 'Enlace de Supabase Auth con su token' },
      { name: 'site_url', label: 'Dirección de la web', sample: DEFAULT_SITE_URL },
    ],
  },
  welcome: {
    key: 'welcome', name: 'Bienvenida', trigger: 'En su primera entrada al portal (cuando la cuenta pasa de invitada a activa).',
    description: 'Le da la bienvenida y le dice qué puede hacer en su espacio.',
    audience: 'Alumna en su primer acceso',
    variables: [
      { name: 'email', label: 'Email de la alumna', sample: 'alumna@ejemplo.com' },
      { name: 'portal_url', label: 'Enlace a su espacio', sample: `${DEFAULT_SITE_URL}/alumna` },
      { name: 'site_url', label: 'Dirección de la web', sample: DEFAULT_SITE_URL },
    ],
  },
  offers: {
    key: 'offers', name: 'Ofertas nuevas', trigger: 'Cuando el cron de avisos envía el resumen de ofertas a quien dio su consentimiento.',
    description: 'Resumen con las ofertas aprobadas que encajan con su perfil y el enlace para darse de baja.',
    audience: 'Alumnas con avisos activados',
    variables: [
      { name: 'subject_count', label: 'Recuento para el asunto (1 oferta nueva / 2 ofertas nuevas)', sample: '2 ofertas nuevas' },
      { name: 'count', label: 'Número de ofertas', sample: '2' },
      { name: 'unsubscribe_url', label: 'Enlace para darse de baja', sample: 'Enlace firmado de baja' },
      { name: 'site_url', label: 'Dirección de la web', sample: DEFAULT_SITE_URL },
      { name: 'title', label: 'Dentro de offers: puesto', sample: 'Closer de ventas high ticket' },
      { name: 'company', label: 'Dentro de offers: empresa', sample: 'Acme Formación' },
      { name: 'pay', label: 'Dentro de offers: retribución tal cual', sample: '1.800 € + comisión' },
      { name: 'place', label: 'Dentro de offers: modalidad y lugar', sample: 'Remoto · España' },
      { name: 'url', label: 'Dentro de offers: enlace al anuncio', sample: 'https://empleo.ejemplo.com/oferta-1' },
    ],
  },
  reminder: {
    key: 'reminder', name: 'Recordatorio de práctica', trigger: 'Cuando una alumna con recordatorios activados lleva días sin entrar.',
    description: 'Un recordatorio breve para volver a su espacio, con un enlace para darse de baja de estos avisos.',
    audience: 'Alumnas con recordatorios activados',
    variables: [
      { name: 'email', label: 'Email de la alumna', sample: 'alumna@ejemplo.com' },
      { name: 'portal_url', label: 'Enlace a su espacio', sample: `${DEFAULT_SITE_URL}/alumna` },
      { name: 'unsubscribe_url', label: 'Enlace para darse de baja de recordatorios', sample: 'Enlace firmado de baja' },
      { name: 'site_url', label: 'Dirección de la web', sample: DEFAULT_SITE_URL },
    ],
  },
  engine_alert: {
    key: 'engine_alert', name: 'Aviso del motor', trigger: 'Cuando el motor se pausa, deja de responder o vuelve (una vez por estado).',
    description: 'Correo interno para el propietario. Solo se envía al propietario: nunca a alumnas.',
    audience: 'Propietario del panel', internal: true,
    variables: [
      { name: 'headline', label: 'Titular (también va en el asunto)', sample: 'El motor en pausa por cuota (HTTP 429)' },
      { name: 'what', label: 'Qué ha pasado', sample: 'El motor está EN PAUSA por cuota de hosting (HTTP 429).' },
      { name: 'detail', label: 'Detalle técnico', sample: 'El sitio responde 429.' },
      { name: 'when', label: 'Desde cuándo (vacío en la recuperación)', sample: '2026-12-15 06:00 UTC' },
      { name: 'impact', label: 'Qué implica', sample: 'No se pierde ninguna oferta: su catálogo sigue guardado.' },
      { name: 'panel_url', label: 'Enlace al panel', sample: `${DEFAULT_SITE_URL}/admin` },
    ],
  },
};

// ── Motor de plantilla ─────────────────────────────────────────────────────────────────────────────────
type Node =
  | { type: 'text'; value: string }
  | { type: 'var'; name: string; raw: boolean }
  | { type: 'each'; name: string; body: Node[] }
  | { type: 'if'; name: string; then: Node[]; else: Node[] };

type Token =
  | { type: 'text'; value: string }
  | { type: 'var'; name: string; raw: boolean }
  | { type: 'stop'; kind: 'eachClose' | 'else' | 'ifClose' }
  | { type: 'each'; name: string }
  | { type: 'if'; name: string };

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const re = /\{\{\{\s*([A-Za-z_][\w.]*)\s*\}\}\}|\{\{\s*([^{}]+?)\s*\}\}/g;
  let last = 0;
  for (const match of source.matchAll(re)) {
    const at = match.index ?? 0;
    if (at > last) tokens.push({ type: 'text', value: source.slice(last, at) });
    if (match[1]) tokens.push({ type: 'var', name: match[1], raw: true });
    else {
      const tag = (match[2] ?? '').trim();
      if (tag === '/each') tokens.push({ type: 'stop', kind: 'eachClose' });
      else if (tag === '/if') tokens.push({ type: 'stop', kind: 'ifClose' });
      else if (tag === 'else') tokens.push({ type: 'stop', kind: 'else' });
      else if (tag.startsWith('#each ')) tokens.push({ type: 'each', name: tag.slice(6).trim() });
      else if (tag.startsWith('#if ')) tokens.push({ type: 'if', name: tag.slice(4).trim() });
      else if (/^[A-Za-z_][\w.]*$/.test(tag)) tokens.push({ type: 'var', name: tag, raw: false });
      else tokens.push({ type: 'text', value: match[0] });
    }
    last = at + match[0].length;
  }
  if (last < source.length) tokens.push({ type: 'text', value: source.slice(last) });
  return tokens;
}

function parse(source: string): Node[] {
  const tokens = tokenize(source);
  let i = 0;
  function block(stops: Array<'eachClose' | 'else' | 'ifClose'>): { nodes: Node[]; stop?: string } {
    const nodes: Node[] = [];
    while (i < tokens.length) {
      const token = tokens[i++];
      if (token.type === 'text') nodes.push(token);
      else if (token.type === 'var') nodes.push(token);
      else if (token.type === 'stop') {
        if (stops.includes(token.kind)) return { nodes, stop: token.kind };
        // Cierre huérfano: se ignora (el correo no se rompe por un error de edición).
      } else if (token.type === 'each') {
        const inner = block(['eachClose']);
        nodes.push({ type: 'each', name: token.name, body: inner.nodes });
      } else if (token.type === 'if') {
        const then = block(['else', 'ifClose']);
        let alt: Node[] = [];
        if (then.stop === 'else') { const other = block(['ifClose']); alt = other.nodes; }
        nodes.push({ type: 'if', name: token.name, then: then.nodes, else: alt });
      }
    }
    return { nodes };
  }
  return block([]).nodes;
}

const truthy = (value: unknown) => Array.isArray(value) ? value.length > 0 : typeof value === 'string' ? value.trim().length > 0 : typeof value === 'number' ? value !== 0 : Boolean(value);

// Solo se leen propiedades propias y nunca las de prototipo: una plantilla no puede sacar `constructor`,
// `__proto__` ni funciones del objeto de datos (se renderizarían como texto raro en el correo).
const BLOCKED_PROPS = new Set(['__proto__', 'prototype', 'constructor']);
function lookup(name: string, stack: Array<Record<string, unknown>>): unknown {
  const parts = name.split('.');
  if (parts.some(part => BLOCKED_PROPS.has(part))) return undefined;
  for (let i = stack.length - 1; i >= 0; i--) {
    let current: unknown = stack[i];
    let ok = true;
    for (const part of parts) {
      if (current !== null && typeof current === 'object' && Object.prototype.hasOwnProperty.call(current, part)) current = (current as Record<string, unknown>)[part];
      else { ok = false; break; }
    }
    if (ok) return current;
  }
  return undefined;
}

function renderNodes(nodes: Node[], stack: Array<Record<string, unknown>>, mode: 'html' | 'text'): string {
  let out = '';
  for (const node of nodes) {
    if (node.type === 'text') out += node.value;
    else if (node.type === 'var') {
      const value = lookup(node.name, stack);
      if (value === undefined || value === null || typeof value === 'object' || typeof value === 'function') continue;
      const text = String(value);
      out += mode === 'html' && !node.raw ? escapeHtml(text) : text;
    } else if (node.type === 'if') {
      out += renderNodes(truthy(lookup(node.name, stack)) ? node.then : node.else, stack, mode);
    } else if (node.type === 'each') {
      const list = lookup(node.name, stack);
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        const context = item !== null && typeof item === 'object' ? item as Record<string, unknown> : { value: item };
        out += renderNodes(node.body, [...stack, context], mode);
      }
    }
  }
  return out;
}

export function renderString(source: string, data: Record<string, unknown>, mode: 'html' | 'text' = 'text'): string {
  return renderNodes(parse(source), [data], mode);
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, label: string) => {
      const text = label.replace(/<[^>]+>/g, '').trim();
      return !text || text === href || /^https?:\/\//i.test(text) ? href : `${text} (${href})`;
    })
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|li|h[1-6]|table|section)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '• ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export type RenderedEmail = { subject: string; preheader: string; html: string; text: string };

export function renderEmail(template: EmailTemplate, data: Record<string, unknown>): RenderedEmail {
  const subject = renderString(template.subject, data, 'text').replace(/\s+/g, ' ').trim();
  const preheader = template.preheader ? renderString(template.preheader, data, 'text').replace(/\s+/g, ' ').trim() : '';
  // El marcador de bloques del editor visual no viaja en el correo que ve la alumna.
  const sourceHtml = template.html.replace(/<!--wdc-blocks:[\s\S]*?-->/g, '');
  const html = renderString(sourceHtml, { ...data, preheader }, 'html');
  const text = template.text_body.trim() ? renderString(template.text_body, data, 'text').trim() : htmlToText(html);
  return { subject, preheader, html, text };
}

import { displayTitle, payText } from './offerText';

// ── Datos de ejemplo y de envío ────────────────────────────────────────────────────────────────────────
export type OfferEmailInput = {
  original_title?: string | null; company?: string | null; compensation?: string | null;
  modality?: string | null; location?: string | null; source_url?: string | null;
};

export function offerEmailData(offers: OfferEmailInput[], unsubscribeUrl: string, siteUrl: string = DEFAULT_SITE_URL): Record<string, unknown> {
  const items = offers.map(offer => ({
    title: displayTitle(offer.original_title, 'Puesto no indicado'),
    company: offer.company || 'Empresa no indicada',
    pay: payText(offer.compensation) ?? 'No publicado',
    place: [offer.modality, offer.location].filter(Boolean).join(' · ') || 'No indicada',
    url: offer.source_url || '',
  }));
  const count = items.length;
  return { count, subject_count: `${count} ${count === 1 ? 'oferta nueva' : 'ofertas nuevas'}`, offers: items, unsubscribe_url: unsubscribeUrl, site_url: siteUrl };
}

export function sampleDataFor(key: EmailKey): Record<string, unknown> {
  const site = DEFAULT_SITE_URL;
  const base = { site_url: site, email: 'alumna@ejemplo.com', action_url: `${site}/alumna/reset#access_token=ejemplo&type=recovery`, portal_url: `${site}/alumna`, unsubscribe_url: `${site}/api/email/unsubscribe?u=ejemplo&k=reminders&t=firma` };
  if (key === 'offers') {
    return offerEmailData([
      { original_title: 'Closer de ventas high ticket', company: 'Acme Formación', compensation: '1.800 € + comisión', modality: 'Remoto', location: 'España', source_url: 'https://empleo.ejemplo.com/oferta-1' },
      { original_title: 'Setter comercial', company: 'Beta Growth', compensation: 'No publicado', modality: 'Híbrido', location: 'Madrid', source_url: 'https://empleo.ejemplo.com/oferta-2' },
    ], `${site}/api/alerts/unsubscribe?u=ejemplo&t=firma`);
  }
  if (key === 'engine_alert') {
    return {
      site_url: site, headline: 'El motor en pausa por cuota (HTTP 429)',
      what: 'El motor está EN PAUSA por cuota de hosting (HTTP 429).', detail: 'El sitio responde 429.',
      when: '2026-12-15 06:00 UTC', impact: 'No se pierde ninguna oferta: su catálogo sigue guardado y se reactiva al reiniciarse la cuota del mes.',
      panel_url: `${site}/admin`,
    };
  }
  return base;
}

export function engineAlertData(input: { kind: 'outage' | 'recovery'; headline: string; what: string; detail: string; when: string; impact: string; panelUrl: string; siteUrl?: string }): Record<string, unknown> {
  return {
    site_url: input.siteUrl ?? DEFAULT_SITE_URL, headline: input.headline, what: input.what, detail: input.detail,
    when: input.when, impact: input.impact, panel_url: input.panelUrl,
  };
}

// ── Validación ──────────────────────────────────────────────────────────────────────────────────────────
export function unsafeHtml(html: string): string | null {
  const checks: Array<[RegExp, string]> = [
    [/<\s*script\b/i, 'etiquetas <script>'],
    [/<\s*(iframe|object|embed|form)\b/i, 'etiquetas <iframe>, <object>, <embed> o <form>'],
    [/\bon[a-z]+\s*=/i, 'manejadores de eventos (on…=)'],
    [/javascript\s*:/i, 'enlaces javascript:'],
    [/<\s*meta\b[^>]*http-equiv/i, 'etiquetas <meta http-equiv>'],
    [/<\s*base\b/i, 'etiquetas <base>'],
    [/vbscript\s*:/i, 'enlaces vbscript:'],
    [/data\s*:\s*text\/html/i, 'enlaces data: de HTML'],
  ];
  for (const [re, label] of checks) if (re.test(html)) return label;
  return null;
}

export function validateTemplateInput(key: unknown, input: unknown): { ok: true; template: EmailTemplate } | { ok: false; detail: string } {
  if (!isEmailKey(key)) return { ok: false, detail: 'Tipo de correo no válido.' };
  if (!input || typeof input !== 'object') return { ok: false, detail: 'Plantilla no válida.' };
  const raw = input as Record<string, unknown>;
  const clean = (value: unknown) => typeof value === 'string' ? value.replace(/\r\n/g, '\n') : '';
  const subject = clean(raw.subject).replace(/\s+/g, ' ').trim();
  const preheader = clean(raw.preheader).replace(/\s+/g, ' ').trim();
  const html = clean(raw.html).trim();
  const text_body = clean(raw.text_body).trim();
  if (!subject) return { ok: false, detail: 'El asunto no puede estar vacío.' };
  if (subject.length > 300) return { ok: false, detail: 'El asunto no puede pasar de 300 caracteres.' };
  if (preheader.length > 300) return { ok: false, detail: 'El texto previo no puede pasar de 300 caracteres.' };
  if (!html) return { ok: false, detail: 'El diseño HTML no puede estar vacío.' };
  if (html.length > 200_000) return { ok: false, detail: 'El diseño HTML no puede pasar de 200.000 caracteres.' };
  if (text_body.length > 100_000) return { ok: false, detail: 'El texto plano no puede pasar de 100.000 caracteres.' };
  const unsafe = unsafeHtml(html);
  if (unsafe) return { ok: false, detail: `El diseño no puede incluir ${unsafe}.` };
  return { ok: true, template: { key, subject, preheader, html, text_body } };
}

// ── Plantillas por defecto ─────────────────────────────────────────────────────────────────────────────
// Los clientes de correo no entienden variables CSS ni todas las hojas de estilo: los colores de la marca
// van en línea y en hex (mismos valores que los tokens de globals.css). El logo es el oficial de la app.
const C = { paper: '#f3f3ee', sheet: '#fbfaf5', ink: '#2b1418', secondary: '#6d5f5b', accent: '#4a0e1a', inset: '#eae0d9', sage: '#4f5f4a', line: '#e4dcd2' };
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function emailLayout(body: string): string {
  return layout(body);
}

function layout(body: string): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Women Digital Closer</title>
<style>
  a{overflow-wrap:anywhere;word-break:break-word} img{max-width:100%;height:auto}
  @media (max-width:600px){ .wrap{width:100%!important} .card{padding:24px 18px!important} .title{font-size:26px!important} }
</style>
</head>
<body style="margin:0;padding:0;background:${C.paper};color:${C.ink};font-family:${FONT};">
  <div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;">{{preheader}}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${C.paper};padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" class="wrap" width="600" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;">
        <tr><td style="padding:0 4px 18px;">
          <a href="{{site_url}}/alumna" style="text-decoration:none;"><img src="{{site_url}}/brand/wdc-logo.png" alt="Women Digital Closers" width="120" style="display:block;width:120px;height:auto;border:0;"></a>
        </td></tr>
        <tr><td class="card" style="background:${C.sheet};border:1px solid ${C.line};border-radius:8px;padding:36px 32px;">
${body}
        </td></tr>
        <tr><td style="padding:18px 6px 0;color:${C.secondary};font-size:11px;line-height:1.6;">
          Women Digital Closers · Este correo se envía desde el portal de alumnas.<br>
          <a href="{{site_url}}/privacidad" style="color:${C.secondary};">Privacidad</a> · <a href="{{site_url}}/terminos" style="color:${C.secondary};">Términos</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

const H1 = `font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:1.15;font-weight:400;color:${C.ink};margin:0 0 14px;`;
const P = `font-size:15px;line-height:1.65;color:${C.ink};margin:0 0 14px;`;
const SMALL = `font-size:12px;line-height:1.6;color:${C.secondary};margin:0 0 14px;`;
const BUTTON = `display:inline-block;background:${C.accent};color:${C.sheet};text-decoration:none;font-size:14px;font-weight:600;padding:13px 24px;border-radius:6px;`;
const EYEBROW = `font-size:10px;letter-spacing:1.6px;text-transform:uppercase;color:${C.accent};font-weight:700;margin:0 0 10px;`;

const accessHtml = layout(`
<p style="${EYEBROW}">Acceso al portal</p>
<h1 class="title" style="${H1}">Tu espacio ya está abierto.</h1>
<p style="${P}">Hola:</p>
<p style="${P}">Ya tienes acceso al espacio de alumnas de Women Digital Closers. Crea tu contraseña para entrar con el email <strong>{{email}}</strong>.</p>
<p style="margin:24px 0 24px;"><a href="{{action_url}}" style="${BUTTON}">Crear mi contraseña</a></p>
<p style="${SMALL}">Si el botón no funciona, copia este enlace en tu navegador:<br><a href="{{action_url}}" style="color:${C.accent};word-break:break-all;">{{action_url}}</a></p>
<p style="${P}">El enlace es personal y caduca. Si ya no sirve, pide otro desde «¿Has olvidado tu contraseña?» en tu acceso y te llegará uno nuevo.</p>
<p style="${SMALL}">Entra en <a href="{{site_url}}/alumna" style="color:${C.accent};">{{site_url}}/alumna</a>.</p>`);

const accessText = `Hola:

Ya tienes acceso al espacio de alumnas de Women Digital Closers.
Crea tu contraseña para entrar con el email {{email}}:

{{action_url}}

El enlace es personal y caduca. Si ya no sirve, pide otro desde «¿Has olvidado tu contraseña?» en tu acceso.
Entra en {{site_url}}/alumna`;

const recoveryHtml = layout(`
<p style="${EYEBROW}">Recuperar contraseña</p>
<h1 class="title" style="${H1}">Elige una contraseña nueva.</h1>
<p style="${P}">Hola:</p>
<p style="${P}">Hemos recibido una solicitud para cambiar la contraseña de tu espacio de alumnas ({{email}}). Pulsa el botón para elegir una contraseña nueva.</p>
<p style="margin:24px 0 24px;"><a href="{{action_url}}" style="${BUTTON}">Crear contraseña nueva</a></p>
<p style="${SMALL}">Si el botón no funciona, copia este enlace en tu navegador:<br><a href="{{action_url}}" style="color:${C.accent};word-break:break-all;">{{action_url}}</a></p>
<p style="${P}">El enlace es personal y caduca. Si no has pedido este cambio, ignora este correo: tu contraseña sigue siendo la misma.</p>
<p style="${SMALL}">Entra en <a href="{{site_url}}/alumna" style="color:${C.accent};">{{site_url}}/alumna</a>.</p>`);

const recoveryText = `Hola:

Hemos recibido una solicitud para cambiar la contraseña de tu espacio de alumnas ({{email}}).
Elige una contraseña nueva con este enlace:

{{action_url}}

El enlace es personal y caduca. Si no has pedido este cambio, ignora este correo: tu contraseña sigue siendo la misma.
Entra en {{site_url}}/alumna`;

const welcomeHtml = layout(`
<p style="${EYEBROW}">Tu espacio de alumnas</p>
<h1 class="title" style="${H1}">Ya estás dentro.</h1>
<p style="${P}">Hola:</p>
<p style="${P}">Tu cuenta de Women Digital Closers ya está activa. Desde tu espacio puedes ver las oportunidades revisadas, guardar las que te interesen, preparar candidaturas, practicar conversaciones y avanzar en la formación.</p>
<p style="${P}">Completa tu perfil con lo que buscas y en qué idiomas trabajas: así las ofertas que te recomendamos encajan mejor contigo.</p>
<p style="margin:24px 0 24px;"><a href="{{portal_url}}" style="${BUTTON}">Entrar en mi espacio</a></p>
<p style="${SMALL}">Entra en <a href="{{portal_url}}" style="color:${C.accent};">{{portal_url}}</a>. Si tienes cualquier duda, responde a este correo.</p>`);

const welcomeText = `Hola:

Tu cuenta de Women Digital Closers ya está activa.
Desde tu espacio puedes ver las oportunidades revisadas, guardar las que te interesen, preparar candidaturas, practicar conversaciones y avanzar en la formación.

Completa tu perfil con lo que buscas y en qué idiomas trabajas: así las ofertas que te recomendamos encajan mejor contigo.

Entra en {{portal_url}}`;

const offersHtml = layout(`
<p style="${EYEBROW}">Ofertas para ti</p>
<h1 class="title" style="${H1}">{{subject_count}}.</h1>
<p style="${P}">Hola:</p>
<p style="${P}">Estas son las ofertas aprobadas que encajan con tu perfil:</p>
{{#each offers}}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;background:${C.paper};border:1px solid ${C.line};border-radius:8px;">
  <tr><td style="padding:16px 18px;">
    <p style="font-size:16px;font-weight:700;color:${C.ink};margin:0 0 4px;">{{title}}</p>
    <p style="${SMALL}margin:0 0 8px;">{{company}}</p>
    <p style="font-size:13px;line-height:1.6;color:${C.ink};margin:0 0 4px;"><strong>Retribución:</strong> {{pay}}</p>
    <p style="font-size:13px;line-height:1.6;color:${C.ink};margin:0 0 10px;"><strong>Lugar:</strong> {{place}}</p>
    <a href="{{url}}" style="font-size:12px;color:${C.accent};word-break:break-all;">{{url}}</a>
  </td></tr>
</table>
{{/each}}
<p style="${SMALL}">Recibes este aviso porque lo activaste en tu perfil de WDC. Las ofertas las ha revisado el equipo, pero compruébalas en el enlace de la empresa antes de aplicar.</p>
<p style="${SMALL}"><a href="{{unsubscribe_url}}" style="color:${C.secondary};">Darte de baja</a></p>`);

const offersText = `Hola:

Estas son tus ofertas nuevas:

{{#each offers}}• {{title}} — {{company}}
  Retribución: {{pay}}
  Lugar: {{place}}
  {{url}}

{{/each}}Recibes este aviso porque lo activaste en tu perfil de WDC. Las ofertas las ha revisado el equipo, pero compruébalas en el enlace de la empresa antes de aplicar.
Darte de baja: {{unsubscribe_url}}`;

const engineAlertHtml = layout(`
<p style="${EYEBROW}">Aviso interno del motor</p>
<h1 class="title" style="${H1}">{{headline}}</h1>
<p style="${P}">{{what}}</p>
{{#if detail}}<p style="${SMALL}">{{detail}}</p>{{/if}}
{{#if when}}<p style="${SMALL}">Detectado: {{when}}.</p>{{/if}}
<p style="${P}">{{impact}}</p>
<p style="margin:22px 0 22px;"><a href="{{panel_url}}" style="${BUTTON}">Ver el panel</a></p>
<p style="${SMALL}">Recibes este aviso una sola vez por estado: no se repite en cada comprobación. Solo se envía al propietario.</p>`);

const engineAlertText = `{{headline}}

{{what}}
{{#if detail}}
{{detail}}
{{/if}}{{#if when}}
Detectado: {{when}}.
{{/if}}
{{impact}}

Puedes ver el estado y comprobarlo cuando quieras en: {{panel_url}} (pestaña Fuentes).
Recibes este aviso una sola vez por estado: no se repite en cada comprobación.`;

const reminderHtml = layout(`
<p style="${EYEBROW}">Tu espacio de alumnas</p>
<h1 class="title" style="${H1}">Tu siguiente paso te espera.</h1>
<p style="${P}">Hola:</p>
<p style="${P}">Hace unos días que no entras en tu espacio de Women Digital Closers. Las oportunidades revisadas, tus candidaturas y la práctica siguen ahí cuando quieras retomarlas.</p>
<p style="margin:24px 0 24px;"><a href="{{portal_url}}" style="${BUTTON}">Entrar en mi espacio</a></p>
<p style="${SMALL}">Entra en <a href="{{portal_url}}" style="color:${C.accent};">{{portal_url}}</a>. Si no quieres recibir más recordatorios, puedes <a href="{{unsubscribe_url}}" style="color:${C.accent};">darte de baja aquí</a> o desde tu perfil.</p>`);

const reminderText = `Hola:

Hace unos días que no entras en tu espacio de Women Digital Closers. Las oportunidades revisadas, tus candidaturas y la práctica siguen ahí cuando quieras retomarlas.

Entra en {{portal_url}}

Si no quieres recibir más recordatorios, date de baja aquí: {{unsubscribe_url}}`;

export const DEFAULT_TEMPLATES: Record<EmailKey, EmailTemplate> = {
  access: { key: 'access', subject: 'Tu acceso a Women Digital Closers: crea tu contraseña', preheader: 'Ya tienes acceso a tu espacio de alumnas. Crea tu contraseña para entrar.', html: accessHtml, text_body: accessText },
  recovery: { key: 'recovery', subject: 'Recupera el acceso a tu espacio de Women Digital Closers', preheader: 'Elige una contraseña nueva para entrar en tu espacio de alumnas.', html: recoveryHtml, text_body: recoveryText },
  welcome: { key: 'welcome', subject: 'Ya estás dentro de tu espacio WDC', preheader: 'Tu cuenta de alumnas está activa. Empieza por completar tu perfil.', html: welcomeHtml, text_body: welcomeText },
  offers: { key: 'offers', subject: '{{subject_count}} para ti en WDC', preheader: 'Ofertas aprobadas que encajan con tu perfil.', html: offersHtml, text_body: offersText },
  reminder: { key: 'reminder', subject: '¿Retomamos tu espacio de Women Digital Closers?', preheader: 'Tu siguiente paso te espera. Entra cuando quieras.', html: reminderHtml, text_body: reminderText },
  engine_alert: { key: 'engine_alert', subject: '[WDC] {{headline}}', preheader: 'Aviso interno del estado del motor de ofertas.', html: engineAlertHtml, text_body: engineAlertText },
};

// ── Flujos de correo editables desde el panel ─────────────────────────────────────────────────────────
// `transactional` no se puede apagar: acceso y recuperación son la puerta de entrada de la alumna.
export type EmailFlowKey = 'welcome' | 'offers_alerts' | 'reminders' | 'engine_alerts';
export type EmailFlowMeta = {
  key: EmailFlowKey | 'access' | 'recovery'; name: string; description: string; template: EmailKey;
  transactional?: boolean; internal?: boolean; defaultEnabled: boolean; delayDays?: number;
};
export const EMAIL_FLOW_META: Record<EmailFlowMeta['key'], EmailFlowMeta> = {
  access: { key: 'access', name: 'Acceso al portal', description: 'Se envía al invitar o pulsar «Enviar acceso».', template: 'access', transactional: true, defaultEnabled: true },
  recovery: { key: 'recovery', name: 'Recuperación de contraseña', description: 'Se envía cuando la alumna pide una contraseña nueva.', template: 'recovery', transactional: true, defaultEnabled: true },
  welcome: { key: 'welcome', name: 'Bienvenida', description: 'Se envía una vez, en la primera entrada al portal.', template: 'welcome', defaultEnabled: true },
  offers_alerts: { key: 'offers_alerts', name: 'Ofertas nuevas', description: 'Resumen de ofertas para alumnas que dieron su consentimiento.', template: 'offers', defaultEnabled: true },
  reminders: { key: 'reminders', name: 'Recordatorios de práctica', description: 'Recordatorio a alumnas con recordatorios activados que llevan días sin entrar. Cada correo lleva una baja.', template: 'reminder', defaultEnabled: false, delayDays: 7 },
  engine_alerts: { key: 'engine_alerts', name: 'Aviso del motor (solo propietario)', description: 'Correo interno al propietario si el motor se pausa o deja de responder. Nunca se envía a alumnas.', template: 'engine_alert', internal: true, defaultEnabled: true },
};
export const EDITABLE_FLOW_KEYS = ['welcome', 'offers_alerts', 'reminders', 'engine_alerts'] as const;
