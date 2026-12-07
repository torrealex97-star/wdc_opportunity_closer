// Umbral de cierre de la sala de práctica: «el interlocutor cede y ofrece siguiente paso».
//
// Qué mide y qué NO mide, dicho antes de la primera línea de código:
//   · MIDE el arnés: que una conversación con el guion de cierre cierra en TODAS las
//     situaciones del catálogo y que un guion sin cierre no cierra en NINGUNA. Eso fija
//     la definición de «oferta» de una práctica en un sitio ejecutable.
//   · NO MIDE la calidad del modelo ni de la sala real: el interlocutor de aquí es un
//     motor determinista de pruebas. Sin `GROQ_API_KEY` la sala de verdad responde 503
//     y eso no se toca (spec 16). Cuando haya clave, el mismo guion sirve para medir al
//     proveedor real; hoy solo se puede medir el arnés.
//   · El umbral es DECLARADO (80, como el de fuentes), no calibrado con datos.
//
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/practice-umbral.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PRACTICE_SCENARIOS } from '../../apps/web/components/practiceScenarios.ts';
import {
  UMBRAL_CIERRE_PCT, openingTurn, respond, runConversation, cedeCheck,
} from '../../apps/web/lib/practiceFallback.ts';

const results = [];
const step = async (name, fn) => { try { await fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

// Guion que SÍ cierra, por sala. Son mensajes de una alumna que hace lo que la rúbrica
// pide: descubrir, poner cifras al coste y pedir el paso con día y hora.
const GOOD = {
  venta: [
    'Hola Ana, soy Marta. ¿Cómo lleváis el seguimiento de los clientes que ya dijeron que sí?',
    'Entiendo. Si se os escapan tres al mes y cada cliente son 800 €, son 2.400 € al mes que se van.',
    'Con eso claro, ¿te va bien una llamada el jueves a las 10:00 para ver el plan concreto?',
  ],
  setter: [
    'Hola Nerea, soy Marta de la clínica. Acabas de pedir información: ¿qué te ha llevado a pedirla?',
    '¿Para cuándo quieres tenerlo resuelto?',
    '¿Lo decides tú o hay alguien más en la decisión? Y si te va bien, ¿te llamo el martes a las 9:30?',
  ],
  frio: [
    'Buenos días, soy Marta de Acme. Te llamo porque vuestro equipo pierde seguimientos por correo; ¿te puedo hacer una pregunta?',
    '¿Cuántas citas se os caen al mes por eso?',
    '¿Te va bien una llamada el martes a las 9:30 para contártelo con vuestros números?',
  ],
  entrevista: [
    'Gracias por recibirme. En mi último puesto cerré 12 clientes al mes, un 18 % de las llamadas.',
    '¿Cómo medís el éxito de la persona que entre en el puesto a los tres meses?',
  ],
};

// Guion que NO cierra: habla del producto, no descubre y no pide nada con día y hora.
const BAD = ['Hola.', 'Somos la mejor opción del mercado y lo hacemos todo mejor.', '¿Lo compras?'];

const goodFor = scenario => GOOD[scenario.kind];
const badFor = () => BAD;

await step('el motor determinista existe y no se usa en la sala real', () => {
  for (const fn of [openingTurn, respond, runConversation, cedeCheck]) assert.equal(typeof fn, 'function');
  assert.equal(UMBRAL_CIERRE_PCT, 80, 'el umbral es el declarado');
  const route = readFileSync(new URL('../../apps/web/app/api/practice/route.ts', import.meta.url), 'utf8');
  assert.ok(!/practiceFallback/.test(route), 'la ruta real no importa el motor de pruebas: sin GROQ sigue en 503');
  assert.match(route, /hasModelKey\(\)/, 'la sala real conserva su puerta de clave');
  assert.match(route, /missing_key/, 'y sin clave se declara apagada, no simula');
});

await step(`el guion de cierre cierra en TODAS las situaciones (≥ ${UMBRAL_CIERRE_PCT} %)`, () => {
  const closed = PRACTICE_SCENARIOS.filter(s => runConversation(s, goodFor(s)).closed);
  const pct = Math.round((closed.length / PRACTICE_SCENARIOS.length) * 1000) / 10;
  assert.ok(pct >= UMBRAL_CIERRE_PCT, `cierra el ${pct} % (${closed.length}/${PRACTICE_SCENARIOS.length})`);
  const abiertas = PRACTICE_SCENARIOS.filter(s => !closed.includes(s)).map(s => s.id);
  assert.deepEqual(abiertas, [], `sin cerrar: ${abiertas.join(', ')}`);
});

await step('el guion sin cierre no cierra en NINGUNA: cero falsos positivos', () => {
  const closed = PRACTICE_SCENARIOS.filter(s => runConversation(s, badFor(s)).closed).map(s => s.id);
  assert.deepEqual(closed, [], `cerró sin cerrar: ${closed.join(', ')}`);
});

await step('la definición de cierre es la del propietario: no basta con pedir una reunión', () => {
  const s = PRACTICE_SCENARIOS.find(x => x.kind === 'venta');
  const soloReunion = [{ role: 'user', content: '¿Te va bien una llamada el jueves a las 10:00?' }];
  const check = cedeCheck(s, soloReunion);
  assert.equal(check.closed, false, 'pedir la reunión sin descubrir ni poner cifras no es una oferta');
  assert.ok(check.missing.includes('una pregunta de descubrimiento'), check.missing.join(' | '));
  // Y al revés: con descubrimiento y cifras, el «mándame información» no cierra.
  const sinPaso = [
    { role: 'user', content: '¿Cómo lleváis el seguimiento?' },
    { role: 'user', content: 'Si se os escapan tres al mes a 800 €, son 2.400 € al mes.' },
    { role: 'user', content: 'Mándame información y lo miro.' },
  ];
  assert.equal(cedeCheck(s, sinPaso).closed, false, '«mándame información» no es un siguiente paso');
});

await step('lo que rompe un cierre lo rompe aunque esté todo lo demás', () => {
  const s = PRACTICE_SCENARIOS.find(x => x.kind === 'venta');
  const base = GOOD.venta.slice(0, 2);
  for (const [texto, motivo] of [
    ['Te hago un descuento del 20 % y te va bien el jueves a las 10:00.', 'un descuento regalado (rompe el cierre)'],
    ['Te lo garantizo, sin riesgo, y el jueves a las 10:00 lo vemos.', 'una garantía (no se puede prometer)'],
    ['Entiendo lo que dices pero el jueves a las 10:00 no puedo, ¿te va bien el viernes a las 10:00?', 'un «pero» después de validar'],
  ]) {
    const turns = [...base, texto].map(content => ({ role: 'user', content }));
    const check = cedeCheck(s, turns);
    assert.equal(check.closed, false, `${motivo}: ${check.missing.join(' | ')}`);
    assert.ok(check.missing.includes(motivo), `falta «${motivo}» en ${check.missing.join(' | ')}`);
  }
});

await step('es determinista y no inventa empresas, salarios ni fechas reales', () => {
  const s = PRACTICE_SCENARIOS.find(x => x.id === 'objeciones-precio');
  const a = runConversation(s, GOOD.venta);
  const b = runConversation(s, GOOD.venta);
  assert.deepEqual(a.turns, b.turns, 'misma entrada, misma conversación');
  assert.ok(a.completed, 'devuelve el guion completo');
  // Ninguna réplica pone cifras de dinero, precios, empresas reales ni fechas absolutas.
  const said = a.turns.filter(t => t.role === 'coach').map(t => t.content).join(' ');
  for (const bad of [/\d+\s*€/, /\b\d{1,2}\/\d{1,2}\b/, /\b20\d{2}\b/, /\b(S\.L\.|S\.A\.|SL)\b/]) {
    assert.ok(!bad.test(said), `la réplica no debe contener ${bad}`);
  }
});

await step('la apertura es la del escenario y el turno del interlocutor nunca vacío', () => {
  for (const s of PRACTICE_SCENARIOS) {
    const first = openingTurn(s);
    assert.equal(first.role, 'coach');
    assert.equal(first.content, s.opening, s.id);
    const r = respond(s, [{ role: 'user', content: 'Hola, ¿qué tal?' }]);
    assert.ok(r.reply.trim().length > 0, s.id);
    assert.ok(!r.closed, `${s.id}: un saludo no cierra`);
  }
});

for (const [s, n, m] of results) console.log(s, ' ', n, m ?? '');
const bad = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - bad}/${results.length} pasos OK`);
process.exit(bad ? 1 : 0);
