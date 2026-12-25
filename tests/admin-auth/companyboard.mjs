// Empresas que contratan: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/companyboard.mjs
import assert from 'node:assert/strict';
import { companyKey, hiringCompanies, inCompanyView, sortCompanies } from '../../apps/web/lib/companyBoard';
let n = 0; const ok = name => { n += 1; console.log(`PASS  ${name}`); };
for (const name of ['Salesland', 'Salesland, S.L.', 'SALESLAND SL', 'salesland.com']) assert.equal(companyKey(name), 'salesland');
assert.equal(companyKey('Bastida & Farina'), companyKey('Bastida Farina')); assert.equal(companyKey('Autopublicación'), companyKey('autopublicacion.com')); assert.notEqual(companyKey('Talent'), companyKey('Talent Search')); assert.equal(companyKey('Casa'), 'casa', 'no corta palabras');
ok('una empresa, un nombre');

const now = new Date('2026-12-25T12:00:00Z'), at = d => new Date(now - d * 864e5).toISOString();
const offer = (company, title, d, extra) => ({ company, title, source: 'a', url: `https://x.test/${title}`, role: 'closer', market: 'ES', editorial_status: 'approved', first_seen_at: at(d), expires_at: at(-5), ...extra });
const watch = (code, name, kind = 'linkedin') => ({ code, name, kind, url: null, source: 'company', note: '', live: null, approved: null, last_review: null });
const offers = [offer('Norte SL', 'Closer', 2), offer('NORTE', 'closer', 4, { source: 'b' }), offer('Norte', 'Setter', 10, { expires_at: at(1) }), offer('Sur', 'Closer', 40), offer('Confidential', 'Closer', 1), offer('Este', 'Closer', 1, { editorial_status: 'draft' }), offer(null, 'Closer', 1)];
const apps = [{ offer_company: 'Norte', status: 'applied' }, { offer_company: 'norte s.l.', status: 'interview' }, { offer_company: 'Norte', status: 'draft' }];
const rows = hiringCompanies(offers, apps, [watch('n', 'Grupo · Norte'), watch('o', 'Oeste')], now), by = Object.fromEntries(rows.map(r => [r.key, r]));
assert.deepEqual(Object.keys(by).sort(), ['norte', 'oeste', 'sur'], 'ni anónimas ni borradores');
assert.deepEqual([by.norte.good, by.norte.live, by.norte.last, by.norte.sent, by.norte.replied], [2, 1, 2, 2, 1], 'el mismo puesto en dos portales cuenta una vez'); assert.equal(by.norte.trend.reduce((a, b) => a + b), 2);
assert.equal(by.norte.watch.code, 'n', 'la vigilada recibe lo que llega por otros portales'); assert.deepEqual([by.oeste.good, by.oeste.last, by.oeste.watch.code], [0, null, 'o']); assert.deepEqual([by.sur.good, by.sur.live, by.sur.last], [0, 1, 40]);
assert.equal(hiringCompanies(offers, null, [], now)[0].sent, null, 'sin leer candidaturas no son 0');
ok('puestos distintos, abiertos, candidaturas y vigiladas');
const count = v => rows.filter(r => inCompanyView(r, v)).length; assert.deepEqual(['abiertas', 'repiten', 'vigiladas', ''].map(count), [2, 1, 2, 3]);
assert.deepEqual(sortCompanies(rows, 'reciente').map(r => r.key), ['norte', 'sur', 'oeste']); ok('vistas y orden');
console.log(`${n}/${n} empresas OK`);
