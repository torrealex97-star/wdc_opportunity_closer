// Repetir un momento: dónde empieza, y que la frase citada sea de verdad suya.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/retrymoment.mjs
import assert from 'node:assert/strict';
const { retryPoint } = await import('../../apps/web/lib/retryMoment.ts');
const { cleanDebrief } = await import('../../apps/web/app/api/practice/debrief.ts');
const { axesFor, buildVoicePrompt } = await import('../../apps/web/app/api/practice/prompts.ts');
const { scenarioById } = await import('../../apps/web/components/practiceScenarios.ts');
let n = 0; const step = (name, fn) => { fn(); n += 1; console.log('PASS ', name); };
const her = content => ({ role: 'user', content }), them = content => ({ role: 'coach', content });
const talk = [them('Hola, cuéntame.'), her('Vengo de hostelería.'), them('¿Y un número tuyo?'), her('Pues muchos.'), her('No sé, la verdad.'), them('Vale.'), her('Gracias.')];
step('empieza en la frase a la que contestó, aunque su respuesta llegara en trozos', () => {
  assert.deepEqual(retryPoint(talk, 'no se, la verdad'), talk.slice(0, 3)); assert.deepEqual(retryPoint(talk, 'muchos. No sé'), talk.slice(0, 3));
  assert.deepEqual(retryPoint(talk, 'Vengo de hostelería.'), talk.slice(0, 1));
});
step('sin frase, con una que no dijo o sin nadie antes, no se ofrece', () => {
  for (const said of [undefined, '', 'Esto no lo dije']) assert.equal(retryPoint(talk, said), null);
  assert.equal(retryPoint([her('Buenas, llamaba por el anuncio.')], 'llamaba por el anuncio'), null); assert.equal(retryPoint(talk, '¿Y un número tuyo?'), null, 'la frase del personaje no es suya');
});
step('una cita inventada se descarta y no se pierde el feedback', () => {
  const s = scenarioById('entrevista-closer'), raw = said => JSON.stringify({ summary: 'ok', focus: 'f', strengths: [], improvements: [], next: 'n', said, model: 'Subí el ticket medio.', axes: axesFor(s).map(a => ({ id: a.id, score: 50, note: '', quote: '' })) });
  assert.equal(cleanDebrief(raw('No sé, la verdad.'), talk, s).said, 'No sé, la verdad.'); const made = cleanDebrief(raw('Vendí un millón de euros.'), talk, s); assert.ok(made); assert.equal('said' in made, false);
});
step('al repetir, el personaje sigue la conversación y no habla de cortes', () => {
  const s = scenarioById('entrevista-closer'), p = buildVoicePrompt(s, null, { history: talk.slice(0, 3), retry: true });
  assert.match(p, /sin volver a saludar/); assert.doesNotMatch(p, /SE HABÍA CORTADO/); assert.match(p, /TÚ: ¿Y un número tuyo\?/);
});
console.log(`${n}/4 OK`);
