// Gate de idioma con TÍTULO y CUERPO por separado.
//
// El problema que corrige (medido el 2026-12-05 con SQL de solo lectura sobre los últimos 7 días):
// el idioma es el primer descartador —**1.051 de 2.642** filas nuevas, y **319 de 400** en
// `apify-linkedin`— porque el gate leía SOLO el cuerpo. Una oferta con el puesto en español («Comercial
// telefónico», «Asesor de ventas») y la descripción copiada en inglés desde un ATS global se tiraba
// como «idioma», aunque el título —lo que nombra el trabajo— es español.
//
// Lo que fija esta prueba:
//   · «título ES + cuerpo EN» entra como español y se marca (`tituloEsCuerpoEn`), para poder contarlo;
//   · un anuncio con título en inglés y cuerpo en inglés SIGUE fuera;
//   · el cuerpo en español manda igual que siempre (la regla nueva no puede quitar nada);
//   · portugués nunca entra, ni con título español;
//   · «English required» se respeta: si el anuncio EXIGE inglés, el título español no lo rescata;
//   · el contador del run cuenta exactamente las filas rescatadas, y no cuenta las que no tienen cuerpo.
// Sin red ni Cloudflare: el gate es una función pura.
// Uso: node --experimental-strip-types tests/engine/language.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-language-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const { spanishBodyGate, exclusionReason, countTitleEsBodyEn } = (await import(pathToFileURL(stage).href)).__test;

// Cuerpo en inglés de verdad (≥5 lexemas corrientes) y sin lexemas españoles.
const EN_BODY = 'We are looking for a closer to join our sales team. You will work with inbound leads, '
  + 'run discovery calls and close deals. Salary plus commission. Remote friendly.';
// Cuerpo en español de verdad (≥3 lexemas distintivos).
const ES_BODY = 'Buscamos closer para cerrar ventas high ticket con leads cualificados, comisiones y '
  + 'experiencia en llamadas. Nuestro equipo te forma.';

// 1) Título ES + cuerpo EN: la causa medida. Antes era `idioma`; ahora entra y se declara.
{
  const gate = spanishBodyGate(EN_BODY, false, 'Comercial telefónico');
  assert.equal(gate.langES, false, 'el cuerpo sigue siendo inglés: no se finge que sea español');
  assert.equal(gate.titleES, true, 'el título se lee por separado y está en español');
  assert.equal(gate.tituloEsCuerpoEn, true, 'la pareja se declara: es lo que se cuenta');
  assert.equal(gate.ok, true, 'título ES + cuerpo EN entra como español');

  // Y en el embudo: antes devolvía «idioma».
  const payload = { title: 'Comercial telefónico', location: 'Madrid, España', url: 'https://x.test/a', raw: { description: EN_BODY } };
  assert.equal(exclusionReason(payload, { market: 'ES' }), null, 'el embudo deja de contarla como descarte de idioma');
}

// 2) Título EN + cuerpo EN: sigue fuera (la regla no abre la puerta al inglés).
{
  const gate = spanishBodyGate(EN_BODY, false, 'Account Executive');
  assert.equal(gate.titleES, false);
  assert.equal(gate.tituloEsCuerpoEn, false);
  assert.equal(gate.ok, false, 'un anuncio en inglés no se rescata por su título');
  assert.equal(exclusionReason({ title: 'Account Executive', location: 'Madrid, España', url: 'https://x.test/a', raw: { description: EN_BODY } }, { market: 'ES' }), 'idioma');
}

// 3) Cuerpo ES: manda igual que antes, con título en inglés o sin título.
{
  assert.equal(spanishBodyGate(ES_BODY, false, 'Closer').ok, true);
  assert.equal(spanishBodyGate(ES_BODY, false, '').ok, true, 'sin título el cuerpo decide como siempre');
  assert.equal(spanishBodyGate(ES_BODY, false, 'Closer').tituloEsCuerpoEn, false, 'no se marca lo que ya era español');
}

// 4) «English required» se respeta: el título español no rescata una exigencia de inglés.
{
  const gate = spanishBodyGate(`${EN_BODY} English required.`, false, 'Asesor de ventas');
  assert.equal(gate.enRequired, true, 'la exigencia se ve');
  assert.equal(gate.tituloEsCuerpoEn, false, 'una exigencia de inglés no se tapa con el título');
  assert.equal(gate.ok, false);
}

// 5) Portugués nunca entra, ni con título español.
{
  const pt = 'Vagas de vendas para nosso time. Procuramos closer com comissoes.';
  const gate = spanishBodyGate(pt, false, 'Comercial de ventas');
  assert.equal(gate.portuguese, true);
  assert.equal(gate.tituloEsCuerpoEn, false);
  assert.equal(gate.ok, false, 'portugués no es español');
}

// 6) El contador del run: cuenta las rescatadas y solo esas.
{
  const candidates = [
    { payload: { title: 'Comercial telefónico', raw: { description: EN_BODY } } },      // rescatada
    { payload: { title: 'Account Executive', raw: { description: EN_BODY } } },          // sigue fuera
    { payload: { title: 'Closer', raw: { description: ES_BODY } } },                     // ya era español
    { payload: { title: 'Asesor de ventas', raw: { description: 'Muy corto.' } } },      // sin cuerpo: no se juzga
    { payload: { title: 'Comercial', raw: { description: `${EN_BODY} English required.` } } }, // exige inglés
  ];
  assert.equal(countTitleEsBodyEn(candidates), 1, 'una sola fila se rescata: la del título ES y cuerpo EN');

  // Un payload sin cuerpo no se cuenta como rescatado ni como descarte de idioma.
  assert.equal(countTitleEsBodyEn([{ payload: { title: 'Comercial' } }]), 0, 'sin cuerpo no hay rescate que contar');
  assert.equal(countTitleEsBodyEn(), 0, 'una tanda vacía cuenta 0, no falla');
}

// 7) `bodyOnlyOk` es la decisión SIN el título y el contador no la repite: una fila que ya entraba
//    por el cuerpo (aquí, porque el anuncio pide español) no se cuenta como rescate aunque el título
//    sea español. Es el caso que el contador distinguía llamando al gate dos veces.
{
  const ASKS_SPANISH = 'We are looking for a closer to join our team. You must be a Spanish speaker and work with clients. Salary plus commission.';
  const gate = spanishBodyGate(ASKS_SPANISH, false, 'Comercial de ventas');
  assert.equal(gate.langES, false, 'el cuerpo sigue siendo inglés');
  assert.equal(gate.enRequiresSpanish, true, 'entraba ya por exigir español');
  assert.equal(gate.bodyOnlyOk, true, 'sin el título ya entraba: no es un rescate');
  assert.equal(gate.tituloEsCuerpoEn, true, 'y la pareja también se cumple: por eso había que restarla');
  assert.equal(gate.ok, true);
  assert.equal(countTitleEsBodyEn([{ payload: { title: 'Comercial de ventas', raw: { description: ASKS_SPANISH } } }]), 0,
    'el contador no cuenta dos veces la misma decisión');
}

// 8) El opt-in bilingüe sigue funcionando igual (inglés ya entraba con la bandera).
{
  assert.equal(spanishBodyGate(EN_BODY, true, '').ok, true, 'con includeBilingual el inglés entra como siempre');
}

console.log('PASS  idioma: título ES + cuerpo EN entra como español (con contador), el inglés sigue fuera y portugués nunca entra');
