// Workable España busca con vocabulario PROPIO en español (2026-12-07).
// Antes usaba el plan compartido: con 2 huecos pedía un término de `sdr` y uno de `cold caller`, y el
// endpoint de Workable filtra por palabra, así que en `location=Spain` devolvía SDR en inglés
// (Teleperformance French/Hebrew/English): 14 filas y 0 cualificadas en las pasadas medidas.
// Medido con la API real el 2026-12-07 (`location=Spain`): `comercial` 16 filas / 14 cualificadas,
// `setter` 20 / 2, `closer` 6 / 1, `ventas` 1 / 0. Los tres primeros son los del vocabulario.
// Red→green: contra HEAD `__test.workableTerms` no existe y `workable-es` no tiene `termsList`.
// Uso: node --experimental-strip-types tests/engine/workable_terminos.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const stage = join(mkdtempSync(join(tmpdir(), 'wdc-workable-terminos-')), 'worker.mjs');
copyFileSync(fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url)), stage);
const worker = await import(pathToFileURL(stage).href);
const { workableTerms, WORKABLE_TERMS_ES, declaredTerms, SOURCES } = worker.__test;

// 1) El vocabulario es el que pidió el propietario: los cuatro términos en español.
{
  assert.deepEqual(WORKABLE_TERMS_ES, ['comercial', 'ventas', 'closer', 'setter']);
  for (const term of WORKABLE_TERMS_ES) {
    assert.ok(/^[a-záéíóúñ ]+$/i.test(term), `término en español: ${term}`);
    assert.ok(!/^(sdr|bdr|cold caller|call center|teleoperador|sales)$/i.test(term), `no inglés: ${term}`);
  }
}

// 2) La rotación devuelve el tamaño pedido, sale del vocabulario y no repite dentro de la pasada.
{
  for (const day of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']) {
    const terms = workableTerms({ termsPerRun: 2, termsList: WORKABLE_TERMS_ES }, new Date(`${day}T00:00:00Z`));
    assert.equal(terms.length, 2, 'dos términos por pasada');
    assert.equal(new Set(terms).size, 2, `sin repetir el ${day}: ${terms.join(',')}`);
    for (const term of terms) assert.ok(WORKABLE_TERMS_ES.includes(term), `${term} sale del vocabulario`);
  }
}

// 3) Los DOS conectores de Workable usan el mismo vocabulario en español.
{
  const es = SOURCES.find(s => s.code === 'workable-es');
  const latam = SOURCES.find(s => s.code === 'workable-latam');
  assert.ok(es, 'workable-es sigue en el catálogo');
  assert.ok(latam, 'el segundo conector de Workable vuelve al catálogo');
  for (const source of [es, latam]) {
    assert.equal(source.kind, 'workable', `${source.code} es un conector de Workable`);
    assert.deepEqual(source.termsList, WORKABLE_TERMS_ES, `${source.code} pide el vocabulario español`);
    assert.equal(source.termsPerRun, 2, `${source.code}: 2 términos por pasada`);
    const terms = workableTerms(source, new Date('2026-12-07T00:00:00Z'));
    for (const term of terms) assert.ok(WORKABLE_TERMS_ES.includes(term), `${source.code} pide español: ${term}`);
  }
  assert.deepEqual(es.locations, ['Spain'], 'workable-es sigue mirando España');
  assert.deepEqual(latam.locations, ['Mexico', 'Colombia', 'Argentina', 'Chile'], 'workable-latam mira LATAM');
}

// 3-bis) En cuatro días de rotación se piden los cuatro términos, sin que ninguno se quede sin turno.
{
  const pedidos = new Set();
  for (const day of ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']) {
    for (const term of workableTerms({ termsPerRun: 2, termsList: WORKABLE_TERMS_ES }, new Date(`${day}T00:00:00Z`))) pedidos.add(term);
  }
  assert.deepEqual([...pedidos].sort(), [...WORKABLE_TERMS_ES].sort(), `la rotación cubre los cuatro: ${[...pedidos].join(',')}`);
}

// 4) El run declara lo que de verdad pide (si no, el registro miente).
{
  const declared = declaredTerms({ terms: true, termsPerRun: 2, termsList: WORKABLE_TERMS_ES }, new Date('2026-12-07T00:00:00Z'));
  assert.equal(declared.terms.length, 2);
  for (const term of declared.terms) assert.ok(WORKABLE_TERMS_ES.includes(term), `declara español: ${term}`);
  assert.equal(Object.values(declared.by_family).reduce((a, b) => a + b, 0), 2, 'las familias suman los términos');
}

// 5) Una fuente sin vocabulario propio sigue con el plan compartido (no se rompe nada más).
{
  const terms = workableTerms({ termsPerRun: 2 }, new Date('2026-12-07T00:00:00Z'));
  assert.equal(terms.length, 2);
  for (const term of terms) assert.equal(typeof term, 'string');
}

console.log('PASS  Workable España busca en español (comercial, closer, setter) y lo declara en el run');
