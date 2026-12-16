// Mercado, candidatura, contacto y regla de cualificación:
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/market.mjs
import assert from 'node:assert/strict';
import { currencyOf, marketFor } from '../../apps/web/lib/market.ts';
import { companyUrlIn, contactsIn } from '../../apps/web/lib/external.ts';
import { inMarket } from '../../apps/web/lib/externalSurface.ts';
import { judgeOffer } from '../../apps/web/lib/autoReview.ts';
import { isCanadaLocation, isForeignLocation } from '../../apps/web/lib/usPlaces.ts';

const results = [];
const step = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

await step('moneda: euros y dólares, y el euro gana si el anuncio trae los dos', async () => {
  assert.equal(currencyOf('30.000 € brutos/año'), 'EUR');
  assert.equal(currencyOf('3.000 euros al mes'), 'EUR');
  assert.equal(currencyOf('3.000 USD al mes'), 'USD');
  assert.equal(currencyOf('$2,500 a month'), 'USD');
  assert.equal(currencyOf('2.500 dólares mensuales'), 'USD');
  assert.equal(currencyOf('30.000 € (≈ 32.000 $) al año'), 'EUR');
  assert.equal(currencyOf('Salario a convenir'), null);
  assert.equal(currencyOf(null, undefined), null);
});

await step('mercado: manda la ubicación; la moneda solo rellena el hueco', async () => {
  // Contradicción: ubicación España con importe en dólares ⇒ España (decisión del propietario).
  assert.deepEqual(marketFor({ title: 'Closer', location: 'Madrid, España', salary: '$3.000/mes' }), { market: 'ES', basis: 'ubicacion_espana', currency: 'USD' });
  assert.deepEqual(marketFor({ title: 'Closer', location: 'Remoto, LATAM', salary: '30.000 €' }), { market: 'LATAM', basis: 'ubicacion_latam', currency: 'EUR' });
  assert.deepEqual(marketFor({ title: 'Closer', location: 'Córdoba, Argentina', salary: 'USD 2.000' }), { market: 'LATAM', basis: 'ubicacion_latam', currency: 'USD' });
  assert.deepEqual(marketFor({ title: 'Closer', location: 'Austin, Texas', salary: '$90k' }), { market: 'US_LATINO', basis: 'ubicacion_estados_unidos', currency: 'USD' });
  // Sin ubicación útil: decide el importe.
  assert.deepEqual(marketFor({ title: 'Closer', location: 'Remoto', salary: '3.000 USD/mes' }), { market: 'US_LATINO', basis: 'moneda_usd', currency: 'USD' });
  assert.deepEqual(marketFor({ title: 'Closer', location: null, salary: '30.000 €/año' }), { market: 'ES', basis: 'moneda_eur', currency: 'EUR' });
  assert.deepEqual(marketFor({ title: 'Closer', location: null }), { market: null, basis: 'sin_senal', currency: null });
  // Gazetteer: un municipio pequeño ya cuenta como España.
  assert.equal(marketFor({ title: 'Closer', location: 'Boiro, A Coruña' }).market, 'ES');
  assert.equal(marketFor({ title: 'Closer', location: 'Córdoba, España' }).market, 'ES');
});

await step('filtro de la alumna: España/Europa, LatAm y dólares', async () => {
  const es = { title: 'Closer', location: 'Sevilla, España', market: 'ES' };
  const latam = { title: 'Closer', location: 'Bogotá, Colombia', market: 'LATAM' };
  const usd = { title: 'Closer', location: 'Remoto', market: 'US_LATINO' };
  assert.equal(inMarket(es, 'ES'), true); assert.equal(inMarket(latam, 'ES'), false);
  assert.equal(inMarket(latam, 'LATAM'), true); assert.equal(inMarket(usd, 'LATAM'), true);
  assert.equal(inMarket(usd, 'US'), true); assert.equal(inMarket(es, 'US'), false);
  assert.equal(inMarket(es, 'any'), true); assert.equal(inMarket(es, 'MARTE'), false);
  assert.equal(inMarket({ title: 'Closer', location: 'Madrid' }, 'ES'), true);
});

await step('candidatura: enlace propio si existe y web publicada que no sea portal', async () => {
  const text = 'Aplica en https://www.infojobs.net/oferta/1 o en https://acme.com/empleo. Dudas: talento@acme.com';
  assert.equal(companyUrlIn(text), 'https://acme.com/empleo');
  assert.equal(companyUrlIn('Solo https://es.indeed.com/viewjob?jk=1'), null);
  assert.equal(companyUrlIn('ATS: https://jobs.lever.co/acme/123'), 'https://jobs.lever.co/acme/123');
  assert.equal(companyUrlIn(null), null);
});

await step('contacto: solo lo publicado, acotado y sin imágenes', async () => {
  assert.deepEqual(contactsIn('Escribe a rrhh@acme.com o llama al +34 600 123 456'), { emails: ['rrhh@acme.com'], phones: ['+34 600 123 456'] });
  assert.deepEqual(contactsIn('logos en logo@2x.png y nada más'), null);
  assert.equal(contactsIn('sin contacto'), null);
  const many = contactsIn('a@a.com b@b.com c@c.com 600111222 600333444 600555666');
  assert.deepEqual(many.emails, ['a@a.com', 'b@b.com']);
  assert.deepEqual(many.phones.length, 2);
});

await step('regla: aprueba lo claro y devuelve a la cola solo lo dudoso', async () => {
  const base = { title: 'Closer high ticket', description: 'Buscamos closer para cerrar ventas del programa en el equipo comercial de la empresa.', location: 'Madrid, España', salary: '30.000 €/año', role: 'closer', score: 78, spain: true, verified_result: null, market: 'ES', market_basis: 'ubicacion_espana', red_flags: [] };
  assert.equal(judgeOffer(base).decision, 'approve');
  assert.equal(judgeOffer({ ...base, role: null }).why, 'sin_perfil');
  // Sin mercado Y sin español suficiente: a la cola humana. En español, LATAM por defecto y sigue su camino.
  assert.equal(judgeOffer({ ...base, title: 'Sales closer', description: 'Sales closer wanted', location: null, salary: null, market: null, market_basis: 'sin_senal' }).why, 'sin_mercado');
  const sinMercado = judgeOffer({ ...base, location: null, salary: null, market: null, market_basis: 'sin_senal' });
  assert.notEqual(sinMercado.why, 'sin_mercado'); assert.equal(sinMercado.market, 'LATAM'); assert.equal(sinMercado.basis, 'sin_senal');
  assert.equal(judgeOffer({ ...base, score: 40 }).why, 'score_bajo');
  assert.equal(judgeOffer({ ...base, description: 'Apply now, our team is hiring a sales closer in Madrid.', spain: true }).why, 'idioma_dudoso');
  assert.equal(judgeOffer({ ...base, verified_result: 'closed' }).why, 'enlace_cerrado');
  assert.equal(judgeOffer({ ...base, red_flags: ['pide_inversion'] }).why, 'banderas_rojas');
  // Mercado en dólares: también se aprueba sola, con la misma exigencia de idioma y perfil.
  const usd = { ...base, location: 'Remoto', market: 'US_LATINO', market_basis: 'moneda_usd', salary: '3.000 USD/mes', spain: null };
  assert.equal(judgeOffer(usd).decision, 'approve');
});

await step('mercado LATAM: palabra completa (no «california» ni «calidad») y formas nuevas', async () => {
  assert.notEqual(marketFor({ title: 'Closer', location: 'California, USA' }).market, 'LATAM');
  assert.notEqual(marketFor({ title: 'Closer de calidad', location: 'Remoto' }).market, 'LATAM');
  assert.equal(marketFor({ title: 'Closer', location: 'Remote LATAM' }).market, 'LATAM');
  assert.equal(marketFor({ title: 'Closer', location: 'Hispanoamérica' }).market, 'LATAM');
  assert.equal(marketFor({ title: 'Closer', location: 'Cali, Colombia' }).market, 'LATAM');
});

await step('LATAM completo: todos los países y capitales; español sin señal ⇒ LATAM por defecto (base sin_senal)', async () => {
  for (const loc of ['La Habana, Cuba', 'Santo Domingo', 'Asunción, Paraguay', 'Tegucigalpa', 'Managua', 'San Salvador, El Salvador', 'Ciudad de Panamá', 'Montevideo', 'Quito', 'La Paz, Bolivia', 'Caracas', 'San Juan, Puerto Rico', 'Cancún'])
    assert.equal(marketFor({ title: 'Closer', location: loc }).market, 'LATAM', loc);
  const es = 'Buscamos una persona con experiencia en ventas para el equipo comercial de la empresa.';
  assert.deepEqual(marketFor({ title: 'Closer de ventas', description: es }), { market: 'LATAM', basis: 'sin_senal', currency: null });
  // Sin español suficiente no se inventa nada.
  assert.equal(marketFor({ title: 'Closer', description: 'Sales closer wanted' }).market, null);
  // Señal clara de España gana siempre al defecto.
  assert.equal(marketFor({ title: 'Closer', location: 'Madrid, España', description: es }).market, 'ES');
  // Palabras corrientes del español no son ciudades.
  assert.equal(marketFor({ title: 'Closer', location: 'Remoto' , description: 'salta al siguiente nivel, el alto rendimiento' }).market, null);
});

await step('nombres que existen en España y en LatAm: sin país gana España; con país o estado, LatAm', async () => {
  for (const loc of ['Guadalajara, España', 'Guadalajara', 'Guadalajara, Castilla-La Mancha', 'Medellín, Badajoz', 'La Puebla de Cazalla, Sevilla', 'El Rosario, Santa Cruz de Tenerife'])
    assert.equal(marketFor({ title: 'Closer', location: loc }).market, 'ES', loc);
  for (const loc of ['Guadalajara, Jalisco', 'Guadalajara, México', 'Medellín, Colombia', 'Puebla, México', 'Rosario, Argentina', 'Monterrey, Nuevo León'])
    assert.equal(marketFor({ title: 'Closer', location: loc }).market, 'LATAM', loc);
});

await step('ubicaciones reales que se quedaban sin mercado (04-dic): departamentos de Colombia, estados de México y su abreviatura, «• a través de…»', async () => {
  // Muestra real: 34 closers/setters de 7 días con mercado vacío y 0 aprobadas.
  for (const loc of ['Sopetrán, Antioquia', 'Chía, Cundinamarca', 'Tuluá, Valle del Cauca', 'Xico, Ver.', 'Zapopan, Jal.', 'San Pedro Garza García, N.L.', 'León, Gto.', 'Mérida, Yuc.', 'Boca del Río, Veracruz', 'Hermosillo, Sonora', 'Mexicali, Baja California', 'Oaxaca de Juárez, Oaxaca'])
    assert.equal(marketFor({ title: 'Closer de ventas', location: loc }).market, 'LATAM', loc);
  assert.equal(marketFor({ title: 'Closer De Ventas (High Ticket)', location: 'La Coruña, A Coruña • a través de JobLeads' }).market, 'ES', 'el «• a través de» del agregador no tapa la ciudad');
  assert.equal(marketFor({ title: 'Closer', location: 'Madrid · vía InfoJobs' }).market, 'ES');
  // Sin falsos positivos: Durango (Bizkaia), Santander, Caldas de Reis o «Col.» en medio del texto no son México/Colombia.
  assert.equal(marketFor({ title: 'Closer', location: 'Durango, Bizkaia' }).market, 'ES');
  assert.equal(marketFor({ title: 'Closer', location: 'Santander, Cantabria' }).market, 'ES');
  assert.equal(marketFor({ title: 'Closer para Meta Ads', location: 'Remoto' }).market, null);
  assert.equal(marketFor({ title: 'Closer', location: 'Columbus, OH' }).market, 'US_LATINO', 'una abreviatura de EE. UU. no es de México');
});

// Exactitud por lugar (04-dic, code review): el último tramo (estado/país) manda sobre los nombres de ciudad, el código de país de LatAm gana a
// la abreviatura de estado, lo que no encaja en España ni en EE. UU. se queda en LatAm y un país extranjero explícito queda sin mercado.
await step('exactitud por lugar: el estado/país manda sobre la ciudad, el código de LatAm gana al de estado y lo que no encaja se queda en LatAm', async () => {
  const m = (location) => marketFor({ title: 'Closer', location }).market;
  const casos = {
    US_LATINO: ['Detroit, Mich.', 'Denver, Col.', 'Sonora, California', 'Durango, Colorado', 'New Mexico, USA', 'Albuquerque, NM', 'Panama City, FL', 'Austin, TX',
      'Portland, OR', 'Atlanta, GA, United States', 'Columbus, OH', 'Tampa, Fla.', 'Nueva York, Nueva York', 'Miami, Florida, EE. UU.', 'Washington, DC', 'Texas',
      'Orlando, FL', 'Madison, WI', 'Sonora, CA', 'Lima, Ohio', 'Doral, FL'],
    LATAM: ['Buenos Aires, AR', 'Bogota, CO', 'Ciudad de Panamá, PA', 'Sonora, México', 'Durango, México', 'Xico, Ver.', 'Zapopan, Jal.', 'Mexico', 'Lima, Perú',
      'Medellín, Colombia', 'Cali, Valle del Cauca', 'San José, Costa Rica', 'Asunción, Paraguay', 'Santiago, Chile', 'Córdoba, Argentina', 'Pueblo Chico, Provincia X',
      'Quito', 'Sopetrán, Antioquia'],
    ES: ['Catalonia, Spain', 'Illes Balears', 'Islas Canarias', 'Canary Islands', 'Andalusia', 'Seville', 'Majorca', 'Comunidad de Madrid', 'Región de Murcia',
      'Castilla-La Mancha', 'Las Palmas de Gran Canaria', 'Durango, Bizkaia', 'Santander, Cantabria', 'Vigo, Pontevedra', 'Madrid · vía InfoJobs', 'A Coruña, Galicia',
      'Córdoba, España', 'Guadalajara, España'],
  };
  for (const [esperado, lugares] of Object.entries(casos)) for (const lugar of lugares) assert.equal(m(lugar), esperado, `${lugar} → ${esperado}`);
  // «Remoto» a secas no es un lugar: sigue sin mercado.
  assert.equal(m('Remoto'), null);
  assert.equal(m(null), null);
  // Una palabra de EE. UU. en el título no mueve la oferta si la ubicación es otra.
  assert.equal(marketFor({ title: 'Mobile sales closer', location: 'Bogotá, Colombia' }).market, 'LATAM');
});

await step('país extranjero explícito: Canadá va al mercado en dólares; Andorra es España; Belice y Jamaica son LatAm; el resto queda sin mercado', async () => {
  // Caso medido: 72 ofertas de Upwork con location «Canada» clasificadas ES en 30 días (19 aprobadas).
  // Orden del propietario (2026-12-16): Canadá como US, Andorra como España y Belice/Jamaica como LatAm.
  for (const [loc, salary, currency] of [
    ['Canada', '$3.000/mes', 'USD'], ['Toronto, ON', null, null], ['London, Ontario', null, null], ['Remote, Canada', null, null],
    ['Toronto, CA', null, null], ['Vancouver, British Columbia', null, null],
  ]) assert.deepEqual(marketFor({ title: 'Closer', location: loc, salary }), { market: 'US_LATINO', basis: 'ubicacion_estados_unidos', currency }, loc);
  assert.equal(marketFor({ title: 'Closer', location: 'Canada', description: 'Buscamos closer para el equipo comercial de la empresa.' }).market, 'US_LATINO', 'Canadá no cae a LatAm');
  for (const loc of ['Encamp, Andorra (y otra más)', 'Andorra', 'Andorra la Vella']) assert.equal(marketFor({ title: 'Closer', location: loc }).market, 'ES', loc);
  for (const loc of ['Belize', 'Belice', 'Belize City', 'Jamaica']) assert.equal(marketFor({ title: 'Closer', location: loc }).market, 'LATAM', loc);
  for (const [loc, salary, currency] of [
    ['London, UK', '$90k', 'USD'], ['Paris, France', '30.000 €/año', 'EUR'], ['Berlin, Germany', null, null], ['India', null, null], ['Sydney, Australia', null, null],
    ['Tbilisi, Georgia', null, null], ['Dublín, IE', null, null], ['Dublin, IE', null, null],
  ]) assert.deepEqual(marketFor({ title: 'Closer', location: loc, salary }), { market: null, basis: 'sin_senal', currency }, loc);
  // Dubái/Emiratos en español son buenas ofertas (orden del propietario, 2026-12-16): no se descartan por ubicación.
  for (const loc of ['Dubai, UAE', 'Dubái, Emiratos Árabes Unidos', 'Abu Dhabi, United Arab Emirates']) {
    assert.equal(marketFor({ title: 'Closer de ventas', location: loc, description: 'Buscamos closer con experiencia en ventas para el equipo comercial de la empresa.' }).market, 'LATAM', loc);
    assert.equal(marketFor({ title: 'Closer', location: loc, salary: '$3.000/mes' }).market, 'US_LATINO', loc);
    assert.equal(marketFor({ title: 'Closer', location: loc, salary: '3.000 €/mes' }).market, 'ES', loc);
    assert.equal(isForeignLocation(loc), false, loc);
  }
  assert.equal(marketFor({ title: 'Closer', location: 'Riyadh, Saudi Arabia' }).market, null, 'Arabia Saudí sigue fuera de mercado');
  assert.equal(marketFor({ title: 'Closer', location: 'Madrid, España' }).market, 'ES', 'la ubicación española sigue mandando');
  assert.equal(marketFor({ title: 'Closer', location: 'Bogotá, Colombia' }).market, 'LATAM', 'LatAm sigue siendo mercado objetivo');
});

await step('extranjeros ambiguos: Toronto, CA ya no es California sino Canadá (US); Tbilisi, Georgia y Dublín, IE no caen a LatAm; Cañada, Alicante sigue siendo España', async () => {
  for (const loc of ['Tbilisi, Georgia', 'Dublín, IE', 'Dublin, IE']) {
    assert.deepEqual(marketFor({ title: 'Closer', location: loc }), { market: null, basis: 'sin_senal', currency: null }, loc);
    assert.equal(isForeignLocation(loc), true, loc);
  }
  assert.deepEqual(marketFor({ title: 'Closer', location: 'Toronto, CA', salary: '$3.000/mes' }), { market: 'US_LATINO', basis: 'ubicacion_estados_unidos', currency: 'USD' });
  for (const loc of ['Belize', 'Jamaica']) assert.equal(marketFor({ title: 'Closer', location: loc }).market, 'LATAM', loc);
  assert.deepEqual(marketFor({ title: 'Closer', location: 'Cañada, Alicante' }), { market: 'ES', basis: 'ubicacion_espana', currency: null });
  assert.equal(isForeignLocation('Cañada, Alicante'), false);
  assert.equal(isCanadaLocation('Canada'), true); assert.equal(isCanadaLocation('Cañada, Alicante'), false, 'Cañada (Alicante) no es Canadá');
  assert.equal(isForeignLocation('Canada'), false, 'Canadá ya es mercado objetivo');
  assert.equal(isForeignLocation('Andorra'), false, 'Andorra cuenta como España');
  assert.equal(isForeignLocation('Jamaica'), false, 'Jamaica es LatAm');
  // La abreviatura de California y el estado de Georgia siguen siendo EE. UU.
  for (const loc of ['Los Angeles, CA', 'San Francisco, CA', 'Atlanta, Georgia']) assert.equal(marketFor({ title: 'Closer', location: loc }).market, 'US_LATINO', loc);
});

for (const [s, n, m] of results) console.log(`${s}  ${n}${m ? '\n      ' + m : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
process.exit(failed ? 1 : 0);
