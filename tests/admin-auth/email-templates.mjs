// Plantillas de correo editables: motor puro (variables escapadas, HTML crudo, each/if), validación,
// valores por defecto y datos de ejemplo. Sin red ni Supabase (eso lo cubre flow.mjs contra los mocks).
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/email-templates.mjs
import assert from 'node:assert/strict';
import {
  DEFAULT_TEMPLATES, EMAIL_KEYS, EMAIL_META, engineAlertData, offerEmailData, renderEmail,
  sampleDataFor, unsafeHtml, validateTemplateInput,
} from '../../apps/web/lib/emailTemplates.ts';

let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };
const tpl = (over = {}) => ({ key: 'access', subject: 'Hola {{email}}', preheader: 'Previo', html: '<p>Hola {{email}}</p>', text_body: 'Hola {{email}}', ...over });

await step('todas las plantillas por defecto se renderizan sin variables colgadas', () => {
  for (const key of EMAIL_KEYS) {
    const out = renderEmail(DEFAULT_TEMPLATES[key], sampleDataFor(key));
    assert.ok(out.subject.trim().length > 0, `${key}: asunto`);
    assert.ok(out.html.includes('<html'), `${key}: html completo`);
    assert.ok(out.text.trim().length > 0, `${key}: texto`);
    assert.equal(/\{\{[^}]+\}\}/.test(out.subject + out.html + out.text), false, `${key}: sin variables sin resolver`);
    assert.equal(unsafeHtml(out.html), null, `${key}: html seguro`);
  }
});
await step('los asuntos por defecto son los esperados y los textos no inventan retribución', () => {
  assert.equal(renderEmail(DEFAULT_TEMPLATES.access, sampleDataFor('access')).subject, 'Tu acceso a Women Digital Closers: crea tu contraseña');
  assert.equal(renderEmail(DEFAULT_TEMPLATES.welcome, sampleDataFor('welcome')).subject, 'Ya estás dentro de tu espacio WDC');
  assert.match(renderEmail(DEFAULT_TEMPLATES.offers, offerEmailData([{ original_title: 'A' }], 'https://x.dev/u')).subject, /1 oferta nueva/);
  assert.match(renderEmail(DEFAULT_TEMPLATES.offers, offerEmailData([{ original_title: 'A' }, { original_title: 'B' }], 'https://x.dev/u')).subject, /2 ofertas nuevas/);
  const one = renderEmail(DEFAULT_TEMPLATES.offers, offerEmailData([{ original_title: 'Closer <b>x</b>', company: 'Acme & Co' }], 'https://x.dev/u'));
  assert.equal(one.html.includes('<b>x</b>'), false, 'el HTML de la oferta se escapa');
  assert.match(one.html, /Closer &lt;b&gt;x&lt;\/b&gt;/);
  assert.match(one.text, /No publicado/); assert.match(one.text, /https:\/\/x\.dev\/u/);
  assert.doesNotMatch(one.text, /\d+\s?€|salario|sueldo de/i, 'no inventa cifras');
});
await step('avisos del motor: pausa, caída y recuperación conservan las frases que ya se esperaban', () => {
  const today = '2026-10-27 06:00 UTC';
  const pause = renderEmail(DEFAULT_TEMPLATES.engine_alert, engineAlertData({ kind: 'outage', headline: 'El motor en pausa por cuota (HTTP 429)', what: 'El motor está EN PAUSA por cuota de hosting (HTTP 429).', detail: 'Responde 429.', when: today, impact: 'No se pierde ninguna oferta: su catálogo sigue guardado.', panelUrl: 'https://app.test.dev/admin' }));
  assert.match(pause.subject, /pausa/); assert.match(pause.text, /No se pierde ninguna oferta/); assert.match(pause.text, new RegExp(today)); assert.match(pause.text, /\/admin/);
  const down = renderEmail(DEFAULT_TEMPLATES.engine_alert, engineAlertData({ kind: 'outage', headline: 'El motor no responde (HTTP 500)', what: 'El motor NO responde (HTTP 500).', detail: '', when: today, impact: 'X', panelUrl: 'https://app.test.dev/admin' }));
  assert.match(down.subject, /no responde/);
  const back = renderEmail(DEFAULT_TEMPLATES.engine_alert, engineAlertData({ kind: 'recovery', headline: 'El motor vuelve a responder', what: 'Volvió.', detail: '', when: '', impact: 'Nada que hacer.', panelUrl: 'https://app.test.dev/admin' }));
  assert.match(back.subject, /vuelve a responder/);
});
await step('variables: {{x}} escapa, {{{x}}} no, cada lista repite y cada condición decide', () => {
  const t = tpl({
    subject: '{{name}}', preheader: '',
    html: '<p>{{name}}</p><div>{{{raw}}}</div><ul>{{#each items}}<li>{{title}}</li>{{/each}}</ul>{{#if has}}<b>sí</b>{{else}}<b>no</b>{{/if}}<i>{{missing}}</i>',
    text_body: '{{name}}',
  });
  const out = renderEmail(t, { name: '<b>Ana</b>', raw: '<em>ok</em>', items: [{ title: 'A & B' }, { title: 'C' }], has: true });
  assert.equal(out.subject, '<b>Ana</b>'); assert.match(out.html, /&lt;b&gt;Ana&lt;\/b&gt;/); assert.match(out.html, /<em>ok<\/em>/);
  assert.match(out.html, /<li>A &amp; B<\/li><li>C<\/li>/); assert.match(out.html, /<b>sí<\/b>/); assert.doesNotMatch(out.html, /no<\/b>/);
  assert.match(out.html, /<i><\/i>/, 'variable desconocida vacía');
  assert.match(renderEmail({ ...t, html: '{{#if has}}<b>sí</b>{{else}}<b>no</b>{{/if}}' }, { has: false }).html, /<b>no<\/b>/);
  assert.match(renderEmail({ ...t, html: '{{#if has}}<b>sí</b>{{else}}<b>no</b>{{/if}}' }, {}).html, /<b>no<\/b>/);
  const proto = renderEmail({ key: 'access', subject: '{{constructor}}', preheader: '', html: '<p>{{__proto__.x}}|{{constructor}}|{{toString}}</p>', text_body: '' }, { name: 'Ana' });
  assert.equal(proto.subject, ''); assert.equal(proto.html.includes('function'), false); assert.match(proto.html, /^<p>\|\|<\/p>/);
});
await step('plantilla rota o sin texto plano no lanza y genera texto del HTML', () => {
  const out = renderEmail({ key: 'access', subject: 'Hola', preheader: '', html: '<p>Uno</p>{{#each items}}<p>sin cerrar {{x}}</p>', text_body: '' }, {});
  assert.ok(out.text.includes('Uno'), 'el texto se deriva del HTML');
  const out2 = renderEmail(tpl({ text_body: '' }), { email: 'ana@x.dev' });
  assert.match(out2.text, /Hola ana@x\.dev/);
});
await step('validación: asunto/HTML obligatorios, límites y HTML peligroso fuera', () => {
  assert.equal(validateTemplateInput('access', { subject: 'Hola', html: '<p>ok</p>' }).ok, true);
  assert.equal(validateTemplateInput('nope', { subject: 'Hola', html: '<p>ok</p>' }).ok, false);
  assert.equal(validateTemplateInput('access', { subject: '', html: '<p>ok</p>' }).ok, false);
  assert.equal(validateTemplateInput('access', { subject: 'Hola', html: '   ' }).ok, false);
  assert.equal(validateTemplateInput('access', { subject: 'x'.repeat(301), html: '<p>ok</p>' }).ok, false);
  for (const html of ['<script>alert(1)</script>', '<iframe src="x"></iframe>', '<img onerror="x">', '<a href="javascript:alert(1)">x</a>', '<form></form>', '<meta http-equiv="refresh">', '<base href="https://evil.test">', '<a href="vbscript:x">x</a>', '<a href="data:text/html,<b>x</b>">x</a>']) {
    assert.equal(validateTemplateInput('access', { subject: 'Hola', html }).ok, false, html);
    assert.ok(unsafeHtml(html), html);
  }
  const clean = validateTemplateInput('access', { subject: '  Hola  ', preheader: '  ', html: '  <p>ok</p>  ', text_body: '' });
  assert.equal(clean.ok, true); assert.equal(clean.template.subject, 'Hola'); assert.equal(clean.template.html, '<p>ok</p>');
});
await step('metadatos: cada variable anunciada se usa en la plantilla o en los datos de ejemplo, y los ejemplos existen', () => {
  for (const key of EMAIL_KEYS) {
    const meta = EMAIL_META[key];
    assert.ok(meta.name && meta.trigger && meta.description && meta.audience, key);
    assert.ok(meta.variables.length > 0, key);
    const data = sampleDataFor(key);
    for (const v of meta.variables) {
      if (['title', 'company', 'pay', 'place', 'url'].includes(v.name)) { assert.ok(Array.isArray(data.offers), `${key}: lista de ofertas de ejemplo`); continue; }
      assert.ok(v.name in data, `${key}: falta ${v.name} en sampleDataFor`);
    }
  }
  assert.equal(offerEmailData([], 'https://x.dev/u').subject_count, '0 ofertas nuevas');
  assert.equal(Object.keys(DEFAULT_TEMPLATES).sort().join(','), [...EMAIL_KEYS].sort().join(','));
});

console.log(`\n${passed} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
