// Pruebas puras de correo: bloques visuales, salud/rebotes, firma del webhook de Resend y recordatorios.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/email-flows.mjs
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  DEFAULT_BLOCKS, PALETTE_FOR, decodeBlocks, makeBlock, moveBlock, removeBlock, renderBlocksHtml, renderBlocksText, updateBlock,
} from '../../apps/web/lib/emailBlocks.ts';
import { DEFAULT_TEMPLATES, EMAIL_KEYS, renderEmail, sampleDataFor, unsafeHtml } from '../../apps/web/lib/emailTemplates.ts';
import { summarizeEmailHealth } from '../../apps/web/lib/emailFlowStore.ts';
import { normalizeResendEvent, verifyResendSignature } from '../../apps/web/lib/resendWebhook.ts';
import { remindersSecret, runReminders, signReminderUnsub, verifyReminderUnsub } from '../../apps/web/lib/studentReminders.ts';
import { DEFAULT_FROM_ADDRESS, fromAddress } from '../../apps/web/lib/email.ts';

let passed = 0, failed = 0;
const step = async (name, fn) => { try { await fn(); passed++; console.log(`PASS  ${name}`); } catch (err) { failed++; console.log(`FAIL  ${name}\n      ${err.message}`); } };

await step('bloques visuales: cada plantilla tiene bloques, se codifican y se vuelven a abrir igual', () => {
  assert.equal(DEFAULT_FROM_ADDRESS, 'oportunidades@app.womendigitalclosers.com');
  assert.equal(fromAddress({}), 'oportunidades@app.womendigitalclosers.com');
  assert.equal(fromAddress({ RESEND_FROM: 'otro@ejemplo.dev' }), 'otro@ejemplo.dev');
  for (const key of EMAIL_KEYS) {
    const blocks = DEFAULT_BLOCKS[key];
    assert.ok(blocks.length >= 2, `${key}: bloques`);
    assert.ok(PALETTE_FOR[key].length >= 4, `${key}: paleta`);
    const html = renderBlocksHtml(blocks);
    assert.ok(html.includes('<!--wdc-blocks:'), `${key}: marcador`);
    assert.equal(unsafeHtml(html.replace(/<!--wdc-blocks:[\s\S]*?-->/g, '')), null, `${key}: HTML seguro`);
    const decoded = decodeBlocks(html);
    assert.ok(Array.isArray(decoded), `${key}: se decodifica`);
    assert.deepEqual(decoded.map(b => b.type), blocks.map(b => b.type), `${key}: mismos bloques`);
    const rendered = renderEmail({ key, subject: DEFAULT_TEMPLATES[key].subject, preheader: DEFAULT_TEMPLATES[key].preheader, html, text_body: renderBlocksText(blocks) }, sampleDataFor(key));
    assert.equal(rendered.html.includes('wdc-blocks'), false, `${key}: el marcador no viaja en el correo`);
    assert.equal(/\{\{[^}]+\}\}/.test(rendered.subject + rendered.html + rendered.text), false, `${key}: sin variables colgadas`);
    assert.ok(rendered.text.trim().length > 20, `${key}: texto plano`);
  }
  assert.equal(decodeBlocks('<p>sin marcador</p>'), null);
  assert.equal(decodeBlocks('<!--wdc-blocks:{mal-->'), null);
  assert.equal(decodeBlocks('<!--wdc-blocks:{"x":1}-->'), null);
  assert.equal(decodeBlocks('<!--wdc-blocks:[{"id":"x","type":"constructor"}]-->'), null);
  assert.equal(decodeBlocks('<!--wdc-blocks:[{"id":"x","type":"paragraph","text":2}]-->'), null);
});
await step('bloques visuales: editar, reordenar y quitar sin mutar la lista original', () => {
  const original = DEFAULT_BLOCKS.welcome;
  const changed = updateBlock(original, original[0].id, { text: 'Título nuevo' });
  assert.equal(changed[0].text, 'Título nuevo'); assert.notEqual(original[0].text, 'Título nuevo');
  const moved = moveBlock(original, 0, 2);
  assert.equal(moved[2].id, original[0].id); assert.equal(original[0].id, DEFAULT_BLOCKS.welcome[0].id);
  assert.equal(removeBlock(original, original[1].id).length, original.length - 1);
  assert.ok(makeBlock('button').label && makeBlock('link').url);
  assert.equal(moveBlock(original, 0, 99), original);
});
await step('salud: suma envíos reales, separa pruebas y calcula rebotes/quejas sin inventar ceros', () => {
  const now = Date.now();
  const log = (over = {}) => ({ id: 'l' + Math.random(), template_key: 'access', recipient: 'a@b.c', subject: 'x', kind: 'send', status: 'sent', detail: null, created_at: new Date(now).toISOString(), ...over });
  const ev = (event_type, detail = {}) => ({ id: 'e' + Math.random(), event_type, recipient: 'a@b.c', occurred_at: new Date(now).toISOString(), created_at: new Date(now).toISOString(), detail });
  const good = summarizeEmailHealth({
    now, days: 30, webhookConfigured: true,
    logs: { ok: true, problem: null, rows: [log(), log({ template_key: 'reminder' }), log({ status: 'failed' }), log({ status: 'skipped' }), log({ kind: 'test' })] },
    events: { ok: true, problem: null, rows: [ev('email.delivered'), ev('email.bounced', { bounce_type: 'permanent' }), ev('email.bounced', { bounce_type: 'transient' }), ev('email.delivery_delayed'), ev('email.complained')] },
    suppressions: { ok: true, problem: null, rows: [{ email: 'x@y.z', reason: 'bounce', detail: null, created_at: new Date(now).toISOString() }] },
  });
  assert.deepEqual(good.totals, { sent: 2, failed: 1, skipped: 1, tests: 1 });
  assert.deepEqual(good.events, { delivered: 1, bounced: 3, hard_bounced: 1, complained: 1 });
  assert.equal(good.bounce_rate, 100); assert.equal(good.complaint_rate, 33.33);
  assert.equal(good.status, 'watch'); assert.equal(good.suppressions.length, 1);
  assert.ok(good.alerts.some(a => /rebote/i.test(a)) && good.alerts.some(a => /queja/i.test(a)));
  const clean = summarizeEmailHealth({ now, days: 30, webhookConfigured: true, logs: { ok: true, problem: null, rows: [log()] }, events: { ok: true, problem: null, rows: [ev('email.delivered')] }, suppressions: { ok: true, problem: null, rows: [] } });
  assert.equal(clean.status, 'ok'); assert.equal(clean.bounce_rate, 0);
  const softOnly = summarizeEmailHealth({ now, days: 30, webhookConfigured: true, logs: { ok: true, problem: null, rows: [log()] }, events: { ok: true, problem: null, rows: [ev('email.bounced', { bounce_type: 'transient' })] }, suppressions: { ok: true, problem: null, rows: [] } });
  assert.equal(softOnly.events.hard_bounced, 0); assert.equal(softOnly.status, 'watch');
  const missing = summarizeEmailHealth({ now, days: 30, webhookConfigured: false, logs: { ok: true, problem: null, rows: [log()] }, events: { ok: false, problem: 'falta tabla', rows: [] }, suppressions: { ok: false, problem: 'falta tabla', rows: [] } });
  assert.equal(missing.status, 'unknown'); assert.equal(missing.events, null); assert.equal(missing.bounce_rate, null);
  assert.ok(missing.alerts.some(a => /webhook/i.test(a)) && missing.alerts.some(a => /tabla/i.test(a)));
  const partial = summarizeEmailHealth({ now, days: 30, webhookConfigured: true, logs: { ok: true, problem: null, rows: [log()], truncated: true }, events: { ok: true, problem: null, rows: [ev('email.delivered')] }, suppressions: { ok: true, problem: null, rows: [] } });
  assert.equal(partial.status, 'unknown'); assert.ok(partial.alerts.some(a => /parciales/i.test(a)));
});
await step('webhook de Resend: firma Svix válida, caducada o ajena fuera; evento normalizado', () => {
  const secret = 'whsec_MDEyMzQ1Njc4OWFiY2RlZmdoaWprbA==';
  const rawBody = JSON.stringify({ type: 'email.bounced', created_at: '2026-12-16T08:00:00.000Z', data: { email_id: 'em-1', to: ['Alumna@Ejemplo.com'], subject: 'Hola', bounce: { type: 'Permanent', message: 'mailbox does not exist' } } });
  const now = Date.now(), ts = String(Math.floor(now / 1000)), id = 'msg-1';
  const key = Buffer.from(secret.slice(6), 'base64');
  const sig = createHmac('sha256', key).update(`${id}.${ts}.${rawBody}`).digest('base64');
  assert.equal(verifyResendSignature({ secret, id, timestamp: ts, signature: `v1,${sig}`, rawBody, now }).ok, true);
  assert.equal(verifyResendSignature({ secret, id, timestamp: ts, signature: `v1,${'x'.repeat(44)}`, rawBody, now }).ok, false);
  assert.equal(verifyResendSignature({ secret, id, timestamp: String(Math.floor(now / 1000) - 600), signature: `v1,${sig}`, rawBody, now }).ok, false);
  assert.equal(verifyResendSignature({ secret: '', id, timestamp: ts, signature: `v1,${sig}`, rawBody, now }).ok, false);
  const event = normalizeResendEvent(JSON.parse(rawBody), 'msg-1');
  assert.equal(event.id, 'msg-1'); assert.equal(event.type, 'email.bounced'); assert.equal(event.recipient, 'alumna@ejemplo.com');
  assert.equal(event.providerId, 'em-1'); assert.equal(event.detail.bounce_type, 'permanent');
  assert.equal(normalizeResendEvent({ type: 'email.delivery_delayed', data: { to: ['x@y.z'] } }, 'msg-2').type, 'email.delivery_delayed');
  assert.equal(normalizeResendEvent({ data: {} }, null), null);
});
await step('recordatorios: solo a inactivas con consentimiento, una vez, con baja firmada; nunca si se corta o falla la lectura', async () => {
  const secret = 'recordatorios-secreto-0123456789';
  const U1 = 'aaaaaaaa-0000-4000-8000-000000000001', U2 = 'aaaaaaaa-0000-4000-8000-000000000002';
  assert.equal(verifyReminderUnsub(U1, signReminderUnsub(U1, secret), secret), true);
  assert.equal(verifyReminderUnsub(U2, signReminderUnsub(U1, secret), secret), false);
  assert.equal(remindersSecret({ ALERTS_SECRET: 'corto' }), null);
  const sent = [];
  const base = (over = {}) => ({
    env: { EMAIL_UNSUB_SECRET: secret, ADMIN_PUBLIC_URL: 'https://app.test.dev' },
    now: () => Date.UTC(2026, 11, 16, 8), flow: async () => ({ enabled: true, delay_days: 3 }), hasKey: async () => true,
    listOptedIn: async () => [{ user_id: U1, email: 'inactiva@test.dev', student_id: 's1' }, { user_id: U2, email: 'activa@test.dev', student_id: 's2' }],
    hasRecentActivity: async id => id === 's2', recentlyReminded: async () => false,
    send: async input => { sent.push(input); return { ok: true, detail: 'Enviado.' }; }, deadline: () => false, ...over,
  });
  const r = await runReminders(base());
  assert.equal(r.sent, 1); assert.equal(r.skipped_active, 1); assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 'inactiva@test.dev');
  const url = sent[0].data.unsubscribe_url;
  assert.match(url, /\/api\/email\/unsubscribe\?u=/); assert.match(url, /k=reminders/);
  const token = url.match(/t=([0-9a-f]+)/)[1];
  assert.equal(verifyReminderUnsub(U1, token, secret), true);
  assert.equal((await runReminders(base({ flow: async () => ({ enabled: false, delay_days: 3 }) }))).enabled, false);
  assert.match((await runReminders(base({ env: {} }))).reason, /secreto|ALERTS_SECRET|EMAIL_UNSUB/i);
  assert.match((await runReminders(base({ hasKey: async () => false }))).reason, /Resend/);
  const gap = base({ hasRecentActivity: async () => null }); sent.length = 0;
  const rg = await runReminders(gap); assert.equal(rg.unreadable, 2); assert.equal(sent.length, 0);
  const recent = base({ recentlyReminded: async () => true }); sent.length = 0;
  const rr = await runReminders(recent); assert.equal(rr.skipped_recent, 1); assert.equal(rr.skipped_active, 1); assert.equal(sent.length, 0);
  sent.length = 0;
  const failSend = await runReminders(base({ send: async () => ({ ok: false, detail: 'HTTP 422' }) }));
  assert.equal(failSend.failed, 1); assert.equal(failSend.sent, 0);
  sent.length = 0;
  const cut = await runReminders(base({ deadline: () => true }));
  assert.equal(cut.truncated, true); assert.equal(sent.length, 0);
});

console.log(`\n${passed} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
