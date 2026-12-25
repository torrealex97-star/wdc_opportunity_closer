// Probar ofertas: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/preview.mjs
import assert from 'node:assert/strict';
import { visibleToStudent } from '../../apps/web/lib/externalSurface';
import { previewBoard, readProfile } from '../../apps/web/lib/preview';
let n = 0; const ok = name => { n += 1; console.log(`PASS  ${name}`); };
const day = d => new Date(Date.now() - d * 864e5).toISOString(), none = new Set();
const ES = 'Buscamos una persona con experiencia en ventas para el equipo comercial y la atención de clientes.';
const EN = 'We are looking for a sales person with experience to join the team and work with our customers every day';
const mk = (id, over = {}) => ({ id, source: 'indeed', external_id: id, title: 'Closer de ventas', company: `Empresa ${id}`, location: 'Madrid, España', url: `https://ejemplo.test/${id}`, role: 'closer', score: 70, spain: true, market: 'ES', salary: null, posted_at: day(5), description: ES, editorial_status: 'approved', ...over });
const p = (text = '') => readProfile(new URLSearchParams(text)), why = board => Object.fromEntries(board.hidden.map(row => [row.reason, row.total]));

assert.deepEqual(p('roles=closer,inventado,closer&days=999&market=XX&modality=raro'), { roles: ['closer'], english: false, city: '', market: 'any', modality: 'any', days: 10 }); ok('un perfil con valores raros no rompe nada');

const rows = [mk('a'), mk('b', { title: 'Setter de ventas', role: 'setter' }), mk('c', { posted_at: day(12) }), mk('d', { title: 'Closer', description: EN }), mk('e', { source: 'jooble' }), mk('f', { title: 'Enfermera', role: null }), mk('g', { company: 'Empresa a', score: 60, url: 'https://ejemplo.test/otro' }), mk('h', { salary: '24.000 €', posted_at: day(1), location: 'Remoto, España' })];
const board = previewBoard(rows, new Set(['jooble']), [], p('roles=closer'));
assert.deepEqual(board.seen.map(o => o.id), ['ext-h', 'ext-a'], 'primero la que mejor encaja');
assert.deepEqual(why(board), { otro_puesto: 1, vieja: 1, solo_ingles: 1, pausada: 1, sin_puesto: 1, repetida: 1 });
assert.match(board.seen[0].description, /Buscamos/); assert.equal(board.seen[0].compensation, '24.000 €', 'la tarjeta lleva lo que ve la alumna'); assert.ok(board.hidden.every(row => row.sample[0].text), 'las ocultas también se pueden juzgar');
assert.equal(board.total, rows.length, 'cada oferta cuenta una vez: vistas y ocultas suman lo publicado'); ok('cada oferta oculta tiene su motivo y todo suma');

assert.ok(previewBoard(rows, none, [], p('roles=closer&english=1')).seen.some(o => o.id === 'ext-d'), 'con inglés la ve');
assert.ok(previewBoard(rows, none, [], p()).seen.some(o => o.id === 'ext-b'), 'sin puesto elegido, ve todos');
assert.equal(why(previewBoard(rows, none, [], p('days=3&roles=closer'))).vieja, 5, 'menos días, más antiguas fuera (la copia también es antigua, no repetida)'); ok('idioma, puesto y días');
// Una copia vieja o de otro puesto, con más puntos, no tapa la buena.
const twin = { company: 'Taller Brisa' };
assert.deepEqual(visibleToStudent([mk('v', { ...twin, score: 95, posted_at: day(12) }), mk('w', twin)], { role: null, market: 'any', days: 10, include_bilingual: false, starred_only: false }).map(row => row.o.id), ['w']);
assert.deepEqual(previewBoard([mk('v', { ...twin, score: 95, title: 'Setter de ventas', role: 'setter' }), mk('w', twin)], none, [], p('roles=closer')).seen.map(o => o.id), ['ext-w']); ok('una copia que no toca no tapa la buena');
const city = previewBoard([mk('x', { location: 'Sevilla, España', score: 90 }), mk('y')], none, [], p('roles=closer&city=madrid'));
assert.deepEqual(city.seen.map(o => o.id), ['ext-y', 'ext-x'], 'la ciudad ordena, no oculta'); ok('ciudad');

const own = { id: 'm1', role: 'closer', role_label: 'Closer', original_title: 'Closer de ventas', company: 'Empresa a', compensation: 'Importe no publicado', modality: 'Remoto', location: 'España', published_at: day(1), source_url: 'https://motor.test/1', description: ES, source_name: 'motor.test' };
const both = previewBoard([mk('a')], none, [own, { ...own, id: 'm2', role: 'setter', original_title: 'Setter', source_url: 'https://motor.test/2' }], p('roles=closer'));
assert.deepEqual([both.seen.map(o => o.id), why(both), both.engine], [['m1'], { otro_puesto: 1, repetida: 1 }, true], 'la misma en el motor y fuera sale una vez; las del motor de otro puesto también se cuentan');
assert.equal(previewBoard([mk('a')], none, null, p()).engine, false, 'sin motor se dice, no se calla'); ok('suma el motor sin repetir');
console.log(`${n}/${n} OK`);
