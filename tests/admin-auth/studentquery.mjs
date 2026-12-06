// El titular del Resumen cuenta lo MISMO que la vista de la alumna: sus filtros por defecto, sin perfiles extra
// (AE, SDR, mando) y con las bilingües incluidas. Antes pedía perfiles extra y excluía las bilingües, así que
// sumaba ofertas que ella no verá y restaba otras que sí ve.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/studentquery.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { studentQuery, STUDENT_DEFAULTS } from '../../apps/web/lib/studentQuery.ts';

const component = new URL('../../apps/web/components/', import.meta.url);

// 1) La definición por defecto es la de su vista: sin extra roles, con bilingües, 10 días, cualquier mercado.
{
  const q = studentQuery();
  assert.equal(q.include_extra_roles, false, 'por defecto la alumna no ve AE/SDR/mando');
  assert.equal(q.include_bilingual, true, 'por defecto las bilingües sí se ven');
  assert.equal(q.starred_only, false);
  assert.equal(q.days, 10);
  assert.equal(q.market, 'any');
  assert.equal(q.role, null);
  assert.deepEqual(q, STUDENT_DEFAULTS, 'sin overrides la consulta ES la definición');
}

// 2) El titular del Resumen: perfil closer y mercado España, pero la misma regla de visibilidad.
{
  const q = studentQuery({ role: 'closer', market: 'ES' });
  assert.equal(q.role, 'closer');
  assert.equal(q.market, 'ES');
  assert.equal(q.days, 10);
  assert.equal(q.include_extra_roles, false, 'el titular no puede contar perfiles que ella no ve');
  assert.equal(q.include_bilingual, true, 'excluir las bilingües resta ofertas que ella sí ve');
}

// 3) La variante explícita (tarjeta «todos los perfiles») sigue existiendo, y solo si lo pide por su nombre.
{
  assert.equal(studentQuery({ include_extra_roles: true }).include_extra_roles, true);
}

// 4) Ningún componente se escribe su propia definición: la piden a lib/studentQuery.
{
  const summary = readFileSync(new URL('SummaryTab.tsx', component), 'utf8');
  assert.match(summary, /from '\.\.\/lib\/studentQuery'/, 'el Resumen importa la definición única');
  // Ni el idioma ni los perfiles extra se deciden en la pantalla: era exactamente ahí donde el titular se
  // separó de la vista de alumna (`include_extra_roles: true`, `include_bilingual: false`).
  assert.doesNotMatch(summary, /include_(extra_roles|bilingual)\s*:\s*(true|false)/, 'la pantalla no fija visibilidad por su cuenta');

  const student = readFileSync(new URL('StudentOpportunities.tsx', component), 'utf8');
  assert.match(student, /const defaults: Query = studentQuery\(\)/, 'la vista de alumna usa la misma definición');
}
