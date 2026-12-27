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
const { workableTerms, WORKABLE_TERMS_ES, WORKABLE_TERMS_LATAM, declaredTerms, SOURCES } = worker.__test;

// 1) Vocabularios medidos con los gates reales (2026-12-18/19): España se queda con los términos que
//    suman cualificadas (`comercial`, `account executive`); LATAM añade `ventas` y `setter`.
{
  assert.deepEqual(WORKABLE_TERMS_ES, ['comercial', 'account executive']);
  assert.deepEqual(WORKABLE_TERMS_LATAM, ['comercial', 'ventas', 'setter', 'account executive']);
  for (const term of [...WORKABLE_TERMS_ES, ...WORKABLE_TERMS_LATAM]) {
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

// 3) Los DOS conectores de Workable usan vocabularios separados y medidos: España 2 términos,
//    LATAM 4 términos (4 países).
{
  const es = SOURCES.find(s => s.code === 'workable-es');
  const latam = SOURCES.find(s => s.code === 'workable-latam');
  assert.ok(es, 'workable-es sigue en el catálogo');
  assert.ok(latam, 'el segundo conector de Workable vuelve al catálogo');
  assert.equal(es.kind, 'workable'); assert.equal(latam.kind, 'workable');
  assert.deepEqual(es.termsList, WORKABLE_TERMS_ES, 'workable-es pide el vocabulario de España');
  assert.equal(es.termsPerRun, 2, 'workable-es: 2 términos por pasada');
  assert.deepEqual(latam.termsList, WORKABLE_TERMS_LATAM, 'workable-latam pide su vocabulario medido');
  assert.equal(latam.termsPerRun, 4, 'workable-latam: 4 términos por pasada');
  for (const term of workableTerms(es, new Date('2026-12-07T00:00:00Z'))) assert.ok(WORKABLE_TERMS_ES.includes(term), `ES pide español: ${term}`);
  for (const term of workableTerms(latam, new Date('2026-12-07T00:00:00Z'))) assert.ok(WORKABLE_TERMS_LATAM.includes(term), `LATAM pide español: ${term}`);
  assert.deepEqual(es.locations, ['Spain'], 'workable-es sigue mirando España');
  assert.deepEqual(latam.locations, ['Mexico', 'Colombia', 'Argentina', 'Chile'], 'workable-latam mira LATAM');
}

// 3-bis) La rotación cubre todo el vocabulario de España y todo el de LATAM sin dejar ninguno sin turno.
{
  const pedidos = new Set();
  for (const day of ['2026-12-07', '2026-12-08']) {
    for (const term of workableTerms({ termsPerRun: 2, termsList: WORKABLE_TERMS_ES }, new Date(`${day}T00:00:00Z`))) pedidos.add(term);
  }
  assert.deepEqual([...pedidos].sort(), [...WORKABLE_TERMS_ES].sort(), `la rotación cubre España: ${[...pedidos].join(',')}`);
  const latam = new Set(workableTerms({ termsPerRun: 4, termsList: WORKABLE_TERMS_LATAM }, new Date('2026-12-07T00:00:00Z')));
  assert.deepEqual([...latam].sort(), [...WORKABLE_TERMS_LATAM].sort(), `la pasada cubre LATAM: ${[...latam].join(',')}`);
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

console.log('PASS  Workable España y LATAM buscan con su vocabulario medido y lo declaran en el run');
