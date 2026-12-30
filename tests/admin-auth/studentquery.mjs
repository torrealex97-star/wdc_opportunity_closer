// La definición de «lo que ve una alumna» es una sola y ninguna pantalla puede escribir una variante a mano:
// el titular del Resumen cuenta con ella y la vista de la alumna también. El caso que se cerró: un enlace
// filtrado ponía `include_extra_roles: true`, así que enseñaba AE/SDR/mando que su vista por defecto oculta.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/studentquery.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { studentQuery, studentQueryFromParams, savedStudentQuery } from '../../apps/web/lib/studentQuery.ts';

const component = new URL('../../apps/web/components/', import.meta.url);
const source = name => readFileSync(new URL(name, component), 'utf8');

// 1) La definición por defecto: sin extra roles, con bilingües, 10 días, cualquier mercado.
{
  const q = studentQuery();
  assert.deepEqual(q, { role: null, market: 'any', days: 10, include_bilingual: true, starred_only: false, include_extra_roles: false, modality: 'any', sales_motion: 'any' });
}

// 2) El titular del Resumen: perfil closer y mercado España, misma regla de visibilidad.
{
  const q = studentQuery({ role: 'closer', market: 'ES' });
  assert.equal(q.role, 'closer');
  assert.equal(q.market, 'ES');
  assert.equal(q.include_extra_roles, false, 'el titular no puede contar perfiles que ella no ve');
  assert.equal(q.include_bilingual, true, 'excluir las bilingües resta ofertas que ella sí ve');
}

// 3) La URL de la alumna: mismos filtros, misma visibilidad. Sin parámetros no hay filtro que aplicar.
{
  assert.equal(studentQueryFromParams(''), null);
  const q = studentQueryFromParams('?role=setter&market=ES&days=7&bilingual=0&modality=remote&motion=inbound');
  assert.equal(q.role, 'setter');
  assert.equal(q.market, 'ES');
  assert.equal(q.days, 7);
  assert.equal(q.include_bilingual, false, 'la casilla de la alumna se respeta');
  // La alumna ya no ve estos filtros: un enlace viejo no debe restringir la búsqueda.
  assert.equal(q.modality, 'any');
  assert.equal(q.sales_motion, 'any');
  assert.equal(q.include_extra_roles, false, 'un enlace filtrado no enseña perfiles que su vista oculta');
}

// 4) Basura en la URL: se cae a la definición, no a valores inventados.
{
  const q = studentQueryFromParams('?role=astronauta&market=MARTE&days=99&modality=teletransporte&motion=ninguna');
  assert.deepEqual(q, studentQuery());
}

// 5) Guardadas: la única variante deliberada, y solo pide perfiles extra para no perder una guardada.
{
  const hosted = savedStudentQuery(true);
  assert.equal(hosted.include_extra_roles, true);
  assert.equal(hosted.starred_only, false);
  assert.equal(savedStudentQuery(false).starred_only, true);
  assert.equal(hosted.include_bilingual, true);
}

// 6) Ninguna pantalla decide la visibilidad ni copia los valores por defecto: todo pasa por la lib.
{
  for (const name of ['SummaryTab.tsx', 'StudentOpportunities.tsx']) {
    const text = source(name);
    assert.match(text, /from '\.\.\/lib\/studentQuery'/, `${name} importa la definición única`);
    // Un override explícito (un booleano que viene de fuera) se permite; lo que no se permite es que la
    // pantalla decida la visibilidad con un valor fijo, que es cómo se separó el titular de la vista.
    assert.doesNotMatch(text, /include_(extra_roles|bilingual)\s*:\s*(true|false)/, `${name} no fija la visibilidad por su cuenta`);
    assert.doesNotMatch(text, /market: 'any', days: 10/, `${name} no copia los valores por defecto`);
  }
  assert.match(source('StudentOpportunities.tsx'), /const defaults: Query = studentQuery\(\)/);
  assert.match(source('StudentOpportunities.tsx'), /return studentQueryFromParams\(/, 'la URL se interpreta en la lib');
  assert.match(source('StudentOpportunities.tsx'), /savedStudentQuery\(hosted\)/, 'guardadas usa la variante con nombre');
}
