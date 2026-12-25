// Bandeja: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/inbox.mjs
import assert from 'node:assert/strict';
import { decidedToday, inboxOffer, inboxOrder } from '../../apps/web/lib/inbox';
let n = 0; const ok = name => { n += 1; console.log(`PASS  ${name}`); };
const day = d => new Date(Date.now() - d * 864e5).toISOString(), none = new Set();
const base = { id: 'a', source: 'indeed', external_id: 'a', title: 'Closer de ventas', company: 'Taller Brisa', location: 'Madrid, España', url: 'https://ejemplo.test/a', role: 'closer', score: 70, spain: true, market: 'ES', salary: '24.000 € al año', posted_at: day(1), first_seen_at: day(1), description: 'Buscamos una persona con experiencia en ventas para el equipo comercial. Sueldo fijo y comisiones.', auto_review: { why: 'mercado_dudoso' } };
const who = (target_roles, languages = ['es'], consent_at = day(5)) => ({ consent_at, city: null, target_roles, languages });
const state = (offer, label) => offer.checks.find(c => c.label.startsWith(label)).state;

const people = [who(['closer']), who(['closer', 'setter']), who(['setter']), who(['closer'], ['es'], null), who([]), who(['closer'], ['pt'])];
const good = inboxOffer(base, people, none);
assert.equal(good.fits, 2, 'solo perfiles completos, con ese puesto y que hablan español o inglés'); assert.equal(good.blocked, null);
assert.deepEqual([state(good, 'Es un puesto'), state(good, 'Está en español'), state(good, 'Explica'), state(good, 'Publicada'), state(good, 'Es para')], ['ok', 'ok', 'ok', 'ok', 'unknown']);
assert.equal(inboxOffer(base, null, none).fits, null, 'perfiles sin leer no son cero alumnas'); ok('encaje y comprobaciones');

const old = inboxOffer({ ...base, posted_at: day(12) }, people, none);
assert.match(old.blocked, /10 días/); assert.equal(old.fits, 0, 'lo que no se verá no encaja con nadie');
assert.match(inboxOffer(base, people, new Set(['indeed'])).blocked, /pausa/);
assert.match(inboxOffer({ ...base, title: 'Enfermera', role: null }, people, none).blocked, /puesto de ventas/);
const german = inboxOffer({ ...base, title: 'Closer', description: 'Wir suchen eine Person mit Erfahrung im Vertrieb für unser Team in Berlin und bieten ein Gehalt' }, people, none);
assert.ok(german.blocked, 'en otro idioma no llegaría a verse'); ok('lo que ninguna alumna vería');

const english = { ...base, description: 'We are looking for a sales person with experience to join the team and work with our customers every day' };
assert.equal(inboxOffer(english, people, none).fits, 0); assert.equal(inboxOffer(english, [who(['closer'], ['es', 'en'])], none).fits, 1, 'en inglés, solo quien lo habla');
const bare = inboxOffer({ ...base, description: null, salary: null, posted_at: null, auto_review: { why: 'sin_descripcion' } }, people, none);
assert.deepEqual([state(bare, 'Está en español'), state(bare, 'Explica'), state(bare, 'Publicada'), state(bare, 'Sin señales')], ['unknown', 'unknown', 'unknown', 'unknown'], 'sin texto no se afirma nada');
assert.equal(bare.blocked, null); assert.equal(bare.waiting, false, 'título en español y España bastan para verse');
const later = inboxOffer({ ...base, title: 'Closer high ticket', description: null }, people, none);
assert.deepEqual([later.blocked, later.waiting, later.fits], [null, true, 0], 'su texto puede llegar: no se da por perdida ni entra en «Ya no sirven»');
assert.equal(inboxOffer({ ...base, title: 'Closer high ticket', description: null, posted_at: day(15) }, people, none).waiting, false, 'vieja y sin texto sí está perdida'); ok('inglés y anuncio sin texto');

const order = [{ ...old, id: 'z' }, { ...good, id: 'b', fits: 1, score: 90 }, { ...later, id: 'w', score: 99 }, { ...good, id: 'c', fits: 3, score: 40 }].sort(inboxOrder).map(o => o.id);
assert.deepEqual(order, ['c', 'b', 'w', 'z'], 'por alumnas; lo que no sirve, al final'); ok('orden');

const now = new Date('2026-12-25T10:00:00Z'), row = (editorial_status, reviewed_by, reviewed_at) => ({ editorial_status, reviewed_by, reviewed_at });
assert.deepEqual(decidedToday([row('approved', 'persona@ejemplo.test', '2026-12-25T08:00:00Z'), row('withdrawn', 'persona@ejemplo.test', '2026-12-24T23:30:00Z'), row('withdrawn', 'persona@ejemplo.test', '2026-12-24T22:30:00Z'), row('approved', 'auto-reglas', '2026-12-25T08:00:00Z'), row('withdrawn', 'auto-retira', '2026-12-25T08:00:00Z')], now), { approved: 1, discarded: 1 }, 'solo personas y el día de Madrid');
ok('decididas hoy'); console.log(`${n}/${n} OK`);
