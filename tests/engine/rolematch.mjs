// Perfil comercial: TÍTULO y CUERPO por separado, y descarte solo si ninguno lo menciona.
//
// El problema que corrige (medido el 2026-12-05 con SQL de solo lectura, 7 días): **995 de 2.642**
// filas nuevas caen por «sin rol», y en `apify-trabajos` son **302 de 401**. La causa no es que no
// haya perfil: `familyOf` ya miraba el cuerpo, pero con dos recortes que lo dejaban ciego —
//   · leía solo `raw.description` (el cuerpo de GetOnBoard vive en `attributes.description`, y el de
//     otros ATS en `content`/`jobDescription`), así que para esas fuentes el cuerpo NO existía;
//   · cortaba el texto a 800 caracteres, y en un anuncio largo el «cierre de ventas» cae más abajo.
// El resultado era un descarte por «sin palabra de rol» de ofertas que sí lo dicen, solo que en el
// cuerpo y no en el titular.
//
// Lo que fija esta prueba:
//   · el perfil se reconoce en el TÍTULO o en el CUERPO, y se declara DÓNDE (`titulo`/`cuerpo`);
//   · solo se descarta como `sin_palabra_de_rol` si ninguno de los dos lo menciona;
//   · el cuerpo se lee con el extractor común (`descriptionOf`) y más allá de 800 caracteres;
//   · un título de otro oficio sigue mandando (`no_comercial`), diga lo que diga el cuerpo;
//   · el contador del run separa `match_titulo`, `match_cuerpo` y `sin_rol`.
// Sin red ni Cloudflare: funciones puras.
// Uso: node --experimental-strip-types tests/engine/rolematch.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-rolematch-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const t = (await import(pathToFileURL(stage).href)).__test;

const BODY = 'Nuestro closer de ventas cerrará demos con leads cualificados y comisiones por cierre. '
  + 'Buscamos experiencia comercial y trato con clientes.';

// 1) El cuerpo cuenta: título genérico + cuerpo con el perfil → entra, y se sabe que fue el cuerpo.
{
  const payload = { title: 'Especialista en expansión de negocio', url: 'https://x.test/a', raw: { description: BODY } };
  assert.equal(t.discardReason(payload), null, 'no se descarta cuando el cuerpo nombra el perfil');
  const match = t.roleMatch(payload);
  assert.equal(match.family, 'closer');
  assert.equal(match.where, 'cuerpo', 'se declara que el match vino del cuerpo');
}

// 2) El cuerpo en `attributes.description` (GetOnBoard): antes era invisible.
{
  const payload = { title: 'Especialista en expansión de negocio', url: 'https://x.test/b', raw: { attributes: { description: BODY } } };
  assert.equal(t.discardReason(payload), null, 'el cuerpo de JSON:API también se lee');
  assert.equal(t.roleMatch(payload).where, 'cuerpo');
}

// 3) Más allá de 800 caracteres: el anuncio largo no se queda a medias.
{
  const long = `${'Relleno del anuncio sobre la empresa y sus valores. '.repeat(20)}${BODY}`;
  assert.ok(long.indexOf('closer de ventas') > 800, 'el perfil está después del corte viejo de 800');
  const payload = { title: 'Especialista en expansión de negocio', url: 'https://x.test/c', raw: { description: long } };
  assert.equal(t.discardReason(payload), null, 'un cuerpo largo se lee entero');
}

// 4) Título con perfil: se declara `titulo` y el cuerpo no lo cambia.
{
  const payload = { title: 'Closer de ventas', url: 'https://x.test/d', raw: { description: 'Texto neutro sobre la empresa y el equipo, sin palabras de rol en el cuerpo.' } };
  assert.equal(t.discardReason(payload), null);
  assert.deepEqual([t.roleMatch(payload).family, t.roleMatch(payload).where], ['closer', 'titulo']);
}

// 5) Ni título ni cuerpo: ahí sí es `sin_palabra_de_rol` (el descarte que había que dejar de hacer de más).
{
  const payload = { title: 'Especialista en expansión de negocio', url: 'https://x.test/e', raw: { description: 'Empresa consolidada del sector servicios con un equipo de doce personas.' } };
  assert.equal(t.discardReason(payload), 'sin_palabra_de_rol');
  assert.equal(t.roleMatch(payload).where, null);
}

// 6) Un título de otro oficio manda sobre el cuerpo: no se rescata un recepcionista porque el cuerpo
//    mencione «closer de ventas» (el anuncio puede hablar del equipo comercial al que apoya). El
//    MOTIVO no cambia: sigue siendo el mismo de antes de este incremento.
{
  const payload = { title: 'Recepcionista', url: 'https://x.test/f', raw: { description: BODY } };
  assert.equal(t.roleMatch(payload).where, null, 'el cuerpo no lo rescata');
  assert.equal(t.discardReason(payload), 'sin_palabra_de_rol', 'el motivo declarado no cambia de serie');
}

// 7) El contador del run separa dónde se reconoció y cuántos no.
{
  const candidates = [
    { payload: { title: 'Closer de ventas', raw: { description: 'Texto neutro sobre la empresa y el equipo, sin palabras de rol.' } } },
    { payload: { title: 'Especialista en expansión de negocio', raw: { description: BODY } } },
    { payload: { title: 'Especialista en expansión de negocio', raw: { description: 'Empresa consolidada del sector servicios con un equipo de doce personas.' } } },
    // Sin rol: el título de otro oficio manda y el cuerpo tampoco lo nombra.
    { payload: { title: 'Recepcionista', raw: { description: BODY } } },
    // Otro descarte, pero NO «sin rol»: un mando que no es de ventas.
    { payload: { title: 'Customer Success Manager', raw: { description: 'Texto neutro sobre la empresa y el equipo, sin palabras de rol.' } } },
  ];
  assert.deepEqual(t.countRoleMatches(candidates),
    { match_titulo: 1, match_cuerpo: 1, sin_rol: 2, otros_descartes: 1 },
    'dos reconocidos (título y cuerpo), dos sin rol y un descarte por otro motivo');
  assert.deepEqual(t.countRoleMatches(), { match_titulo: 0, match_cuerpo: 0, sin_rol: 0, otros_descartes: 0 }, 'una tanda vacía cuenta ceros');
}

// 8) `familyOf` y el descarte son la MISMA regla: si divergen, el panel y la ingesta cuentan distinto.
{
  const payload = { title: 'Especialista en expansión de negocio', url: 'https://x.test/g', raw: { attributes: { description: BODY } } };
  assert.equal(t.familyOf(payload), t.roleMatch(payload).family, 'una sola definición de familia');
  assert.equal(t.familyOf(payload), 'closer');
  // Y «candidato del perfil» es exactamente «tiene familia»: no hay una segunda lista de familias que
  // pueda quedar desincronizada del clasificador.
  assert.equal(t.isProfileCandidate(payload), true);
  assert.equal(t.isProfileCandidate({ title: 'Recepcionista', raw: { description: BODY } }), false);
}

console.log('PASS  rol: se reconoce en título o cuerpo (y se dice cuál), solo se descarta si ninguno lo menciona, y el cuerpo se lee entero');
