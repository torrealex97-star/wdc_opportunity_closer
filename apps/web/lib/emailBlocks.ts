// Editor visual de plantillas de correo: bloques simples que generan HTML de marca sin escribir código.
// Es puro (sin red ni BD) porque lo usan el panel y las pruebas. Las plantillas guardadas desde el editor
// visual llevan un comentario con los bloques para poder reabrirlas tal cual.
import { emailLayout, type EmailKey } from './emailTemplates';

export type EmailBlockType = 'heading' | 'paragraph' | 'button' | 'note' | 'link' | 'divider' | 'offers';
export type EmailBlock = { id: string; type: EmailBlockType; text?: string; label?: string; url?: string };

export const BLOCK_LABELS: Record<EmailBlockType, string> = {
  heading: 'Título', paragraph: 'Párrafo', button: 'Botón', note: 'Nota pequeña', link: 'Enlace', divider: 'Separador', offers: 'Lista de ofertas',
};
export const BLOCK_HINTS: Record<EmailBlockType, string> = {
  heading: 'Titular grande en letra editorial.',
  paragraph: 'Texto normal del correo.',
  button: 'Botón de acción con un enlace.',
  note: 'Letra pequeña para avisos y condiciones.',
  link: 'Enlace de texto, sin botón.',
  divider: 'Línea fina para separar secciones.',
  offers: 'Lista automática de las ofertas del aviso.',
};

let seq = 0;
const uid = () => `b${Date.now().toString(36)}${(seq++).toString(36)}`;

export function makeBlock(type: EmailBlockType): EmailBlock {
  if (type === 'heading') return { id: uid(), type, text: 'Nuevo titular' };
  if (type === 'button') return { id: uid(), type, label: 'Entrar en mi espacio', url: '{{portal_url}}' };
  if (type === 'link') return { id: uid(), type, label: 'Darme de baja', url: '{{unsubscribe_url}}' };
  if (type === 'divider' || type === 'offers') return { id: uid(), type };
  if (type === 'note') return { id: uid(), type, text: 'Escribe aquí una nota breve.' };
  return { id: uid(), type, text: 'Escribe aquí tu párrafo.' };
}

const block = (type: EmailBlockType, fields: Partial<EmailBlock>): EmailBlock => ({ id: uid(), type, ...fields });

export const DEFAULT_BLOCKS: Record<EmailKey, EmailBlock[]> = {
  access: [
    block('heading', { text: 'Tu espacio ya está abierto.' }),
    block('paragraph', { text: 'Hola:' }),
    block('paragraph', { text: 'Ya tienes acceso al espacio de alumnas de Women Digital Closers. Crea tu contraseña para entrar con el email {{email}}.' }),
    block('button', { label: 'Crear mi contraseña', url: '{{action_url}}' }),
    block('note', { text: 'El enlace es personal y caduca. Si el botón no funciona, copia este enlace en tu navegador: {{action_url}}. Si ya no sirve, pide otro desde «¿Has olvidado tu contraseña?» en tu acceso y te llegará uno nuevo.' }),
    block('link', { label: 'Entrar en mi espacio', url: '{{site_url}}/alumna' }),
  ],
  recovery: [
    block('heading', { text: 'Elige una contraseña nueva.' }),
    block('paragraph', { text: 'Hola:' }),
    block('paragraph', { text: 'Hemos recibido una solicitud para cambiar la contraseña de tu espacio de alumnas ({{email}}). Pulsa el botón para elegir una contraseña nueva.' }),
    block('button', { label: 'Crear contraseña nueva', url: '{{action_url}}' }),
    block('note', { text: 'Si el botón no funciona, copia este enlace en tu navegador: {{action_url}}' }),
    block('paragraph', { text: 'El enlace es personal y caduca. Si no has pedido este cambio, ignora este correo: tu contraseña sigue siendo la misma.' }),
    block('link', { label: 'Entrar en mi espacio', url: '{{site_url}}/alumna' }),
  ],
  welcome: [
    block('heading', { text: 'Ya estás dentro.' }),
    block('paragraph', { text: 'Hola:' }),
    block('paragraph', { text: 'Tu cuenta de Women Digital Closers ya está activa. Desde tu espacio puedes ver las oportunidades revisadas, guardar las que te interesen, preparar candidaturas, practicar conversaciones y avanzar en la formación.' }),
    block('paragraph', { text: 'Completa tu perfil con lo que buscas y en qué idiomas trabajas: así las ofertas que te recomendamos encajan mejor contigo.' }),
    block('button', { label: 'Entrar en mi espacio', url: '{{portal_url}}' }),
    block('note', { text: 'Si tienes cualquier duda, responde a este correo.' }),
  ],
  offers: [
    block('heading', { text: '{{subject_count}} para ti.' }),
    block('paragraph', { text: 'Hola:' }),
    block('paragraph', { text: 'Estas son las ofertas aprobadas que encajan con tu perfil:' }),
    block('offers', {}),
    block('note', { text: 'Recibes este aviso porque lo activaste en tu perfil de WDC. Las ofertas las ha revisado el equipo, pero compruébalas en el enlace de la empresa antes de aplicar.' }),
    block('link', { label: 'Darte de baja', url: '{{unsubscribe_url}}' }),
  ],
  reminder: [
    block('heading', { text: 'Tu siguiente paso te espera.' }),
    block('paragraph', { text: 'Hola:' }),
    block('paragraph', { text: 'Hace unos días que no entras en tu espacio de Women Digital Closers. Las oportunidades revisadas, tus candidaturas y la práctica siguen ahí cuando quieras retomarlas.' }),
    block('button', { label: 'Entrar en mi espacio', url: '{{portal_url}}' }),
    block('note', { text: 'Si no quieres recibir más recordatorios, puedes darte de baja desde el enlace de abajo o desde tu perfil.' }),
    block('link', { label: 'Darme de baja de recordatorios', url: '{{unsubscribe_url}}' }),
  ],
  engine_alert: [
    block('heading', { text: '{{headline}}' }),
    block('paragraph', { text: '{{what}}' }),
    block('note', { text: '{{detail}}' }),
    block('note', { text: 'Detectado: {{when}}' }),
    block('paragraph', { text: '{{impact}}' }),
    block('button', { label: 'Ver el panel', url: '{{panel_url}}' }),
    block('note', { text: 'Aviso interno del propietario. No se envía a alumnas.' }),
  ],
};

export const PALETTE_FOR: Record<EmailKey, EmailBlockType[]> = {
  access: ['heading', 'paragraph', 'button', 'note', 'link', 'divider'],
  recovery: ['heading', 'paragraph', 'button', 'note', 'link', 'divider'],
  welcome: ['heading', 'paragraph', 'button', 'note', 'link', 'divider'],
  offers: ['heading', 'paragraph', 'offers', 'button', 'note', 'link', 'divider'],
  reminder: ['heading', 'paragraph', 'button', 'note', 'link', 'divider'],
  engine_alert: ['heading', 'paragraph', 'button', 'note', 'link', 'divider'],
};

const C = { ink: '#2b1418', secondary: '#6d5f5b', accent: '#4a0e1a', sheet: '#fbfaf5', line: '#e4dcd2', paper: '#f3f3ee' };
const H1 = `font-family:Georgia,'Times New Roman',serif;font-size:32px;line-height:1.15;font-weight:400;color:${C.ink};margin:0 0 14px;`;
const P = `font-size:15px;line-height:1.65;color:${C.ink};margin:0 0 14px;`;
const SMALL = `font-size:12px;line-height:1.6;color:${C.secondary};margin:0 0 14px;`;
const BUTTON = `display:inline-block;background:${C.accent};color:${C.sheet};text-decoration:none;font-size:14px;font-weight:600;padding:13px 24px;border-radius:6px;`;

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const lines = (value: string) => esc(value).replace(/\n/g, '<br>');

const OFFERS_HTML = `{{#each offers}}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 14px;background:${C.paper};border:1px solid ${C.line};border-radius:8px;">
  <tr><td style="padding:16px 18px;">
    <p style="font-size:16px;font-weight:700;color:${C.ink};margin:0 0 4px;">{{title}}</p>
    <p style="${SMALL}margin:0 0 8px;">{{company}}</p>
    <p style="font-size:13px;line-height:1.6;color:${C.ink};margin:0 0 4px;"><strong>Retribución:</strong> {{pay}}</p>
    <p style="font-size:13px;line-height:1.6;color:${C.ink};margin:0 0 10px;"><strong>Lugar:</strong> {{place}}</p>
    <a href="{{url}}" style="font-size:12px;color:${C.accent};word-break:break-all;">{{url}}</a>
  </td></tr>
</table>
{{/each}}`;

function blockHtml(item: EmailBlock): string {
  const text = typeof item.text === 'string' ? item.text : '';
  const label = typeof item.label === 'string' ? item.label : '';
  const url = typeof item.url === 'string' ? item.url : '';
  if (item.type === 'heading') return `<h1 class="title" style="${H1}">${lines(text)}</h1>`;
  if (item.type === 'paragraph') return `<p style="${P}">${lines(text)}</p>`;
  if (item.type === 'note') return `<p style="${SMALL}">${lines(text)}</p>`;
  if (item.type === 'button') return `<p style="margin:24px 0 24px;"><a href="${esc(url)}" style="${BUTTON}">${esc(label)}</a></p>`;
  if (item.type === 'link') return `<p style="${P}"><a href="${esc(url)}" style="color:${C.accent};">${esc(label || url)}</a></p>`;
  if (item.type === 'divider') return `<hr style="border:0;border-top:1px solid ${C.line};margin:22px 0;">`;
  if (item.type === 'offers') return OFFERS_HTML;
  return '';
}

const MARKER_PREFIX = '<!--wdc-blocks:';
const encodeBlocks = (blocks: EmailBlock[]) => JSON.stringify(blocks)
  .replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/--/g, '\\u002d\\u002d');
const marker = (blocks: EmailBlock[]) => `${MARKER_PREFIX}${encodeBlocks(blocks)}-->`;

export function decodeBlocks(html: string): EmailBlock[] | null {
  const match = typeof html === 'string' ? html.match(/<!--wdc-blocks:([\s\S]*?)-->/) : null;
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]);
    if (!Array.isArray(parsed)) return null;
    const isStringOrMissing = (value: unknown) => value === undefined || typeof value === 'string';
    const valid = parsed.every(item => item && typeof item === 'object'
      && typeof item.type === 'string' && Object.prototype.hasOwnProperty.call(BLOCK_LABELS, item.type)
      && typeof item.id === 'string' && item.id.length > 0
      && isStringOrMissing(item.text) && isStringOrMissing(item.label) && isStringOrMissing(item.url));
    return valid ? parsed as EmailBlock[] : null;
  } catch { return null; }
}

export function renderBlocksHtml(blocks: EmailBlock[]): string {
  return emailLayout(blocks.map(blockHtml).join('\n') + marker(blocks));
}

export function renderBlocksText(blocks: EmailBlock[]): string {
  const out: string[] = [];
  for (const item of blocks) {
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    const url = typeof item.url === 'string' ? item.url.trim() : '';
    if (item.type === 'heading' || item.type === 'paragraph' || item.type === 'note') { if (text) out.push(text); }
    else if (item.type === 'button') { if (label || url) out.push([label, url].filter(Boolean).join(': ')); }
    else if (item.type === 'link') { if (label || url) out.push(label && url ? `${label}: ${url}` : (label || url)); }
    else if (item.type === 'divider') out.push('---');
    else if (item.type === 'offers') out.push('{{#each offers}}• {{title}} — {{company}}\n  Retribución: {{pay}}\n  Lugar: {{place}}\n  {{url}}\n\n{{/each}}');
  }
  return out.join('\n\n');
}

export function moveBlock(blocks: EmailBlock[], from: number, to: number): EmailBlock[] {
  if (from === to || from < 0 || to < 0 || from >= blocks.length || to >= blocks.length) return blocks;
  const next = blocks.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function updateBlock(blocks: EmailBlock[], id: string, patch: Partial<EmailBlock>): EmailBlock[] {
  return blocks.map(item => item.id === id ? { ...item, ...patch } : item);
}

export function removeBlock(blocks: EmailBlock[], id: string): EmailBlock[] {
  return blocks.filter(item => item.id !== id);
}
