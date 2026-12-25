// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/emailboard.mjs
import assert from 'node:assert/strict';
const { emailBoard } = await import('../../apps/web/lib/emailBoard.ts');
let n = 0; const step = (name, fn) => { fn(); n += 1; console.log('PASS ', name); };
const now = Date.parse('2026-12-25T12:00:00Z'), ago = h => new Date(now - h * 36e5).toISOString();
const log = (recipient, h, more = {}) => ({ recipient, template_key: 'welcome', kind: 'send', status: 'sent', detail: null, provider_id: 're', created_at: ago(h), ...more });
const ev = (recipient, h, event_type = 'email.delivered', detail = null) => ({ recipient, event_type, detail, occurred_at: ago(h), created_at: ago(h) });
const base = { logs: [], access: [], events: [], suppressions: [], students: [], webhook: true, now };
const kinds = b => b.problems.map(p => [p.email, p.kind]);
step('dice a quién no le llegó, y las alumnas van primero', () => {
  const b = emailBoard({ ...base, students: [{ email: 'Ana@x.dev', status: 'active', created_at: ago(99) }],
    logs: [log('ok@x.dev', 5), log('ana@x.dev', 5), log('fallo@x.dev', 5, { status: 'failed', detail: 'Rechazado' }), log('rebote@x.dev', 5), log('p@x.dev', 1, { kind: 'test' })],
    events: [ev('OK@x.dev', 5), ev('rebote@x.dev', 5, 'email.bounced', { reason: 'Buzón lleno' })], suppressions: [{ email: 'mal@x.dev', reason: 'bounce', detail: null, created_at: ago(50) }] });
  assert.deepEqual(kinds(b), [['ana@x.dev', 'sin_confirmar'], ['mal@x.dev', 'bloqueado'], ['rebote@x.dev', 'rebote'], ['fallo@x.dev', 'fallo']]);
  assert.equal(b.people, 4, 'las pruebas no cuentan'); assert.equal(b.reached, 1); assert.equal(b.status, 'revisar');
});
step('un fallo ya resuelto, un retraso que acabó llegando o un correo recién enviado no son problemas', () => {
  const b = emailBoard({ ...base, logs: [log('a@x.dev', 9, { status: 'failed' }), log('a@x.dev', 3), log('b@x.dev', 4), log('c@x.dev', 0.1)], events: [ev('a@x.dev', 3), ev('b@x.dev', 3.9, 'email.delivery_delayed'), ev('b@x.dev', 3)] });
  assert.deepEqual(kinds(b), []); assert.equal(b.status, 'llegan'); assert.equal(b.reached, 2);
  assert.deepEqual(kinds(emailBoard({ ...base, logs: [log('a@x.dev', 3)], events: [ev('a@x.dev', 9)] })), [['a@x.dev', 'sin_confirmar']], 'una entrega anterior no confirma el último');
});
step('sin aviso de Resend, o si salió por Supabase, no se acusa de no haber llegado', () => {
  assert.deepEqual(kinds(emailBoard({ ...base, webhook: false, logs: [log('a@x.dev', 9)] })), []); assert.deepEqual(kinds(emailBoard({ ...base, logs: [log('a@x.dev', 9, { provider_id: null })] })), []);
});
step('cuenta las invitadas sin correo de acceso; un envío fallido o de prueba no vale', () => {
  const students = ['a', 'b', 'c', 'd'].map((id, i) => ({ email: `${id}@x.dev`, status: i === 3 ? 'paused' : 'invited', created_at: ago(200 - i) }));
  const b = emailBoard({ ...base, students, access: [log('A@x.dev', 900), log('b@x.dev', 5, { status: 'failed' }), log('c@x.dev', 5, { kind: 'test' })] });
  assert.deepEqual(b.no_access, { count: 2, of: 3, since: ago(199) }); assert.equal(b.status, 'revisar');
});
step('sin leer no es «todo llega»', () => {
  for (const key of ['logs', 'events', 'suppressions', 'students', 'access']) assert.equal(emailBoard({ ...base, [key]: null }).status, 'sin_leer', key);
  const b = emailBoard({ ...base, logs: null }); assert.equal(b.problems, null); assert.equal(b.people, null); assert.equal(b.days, null); assert.equal(emailBoard(base).status, 'sin_envios');
});
console.log(`${n}/${n} OK`);
