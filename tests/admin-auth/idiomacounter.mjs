// Panel de fuentes: el contador del rescate de idioma (título ES + cuerpo EN) se enseña por fuente y
// por run, y un hueco se declara. Sin esto, saber si la regla rescata algo exigía leer D1 a mano.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/idiomacounter.mjs
import assert from 'node:assert/strict';
import { idiomaCell } from '../../apps/web/lib/idiomaCounter.ts';
import { groupByFamily } from '../../apps/web/lib/sourceFamilies.ts';

// La serie es solo números: la identidad de cada pasada la publica `/api/status`, no la celda.

// 1) Última pasada + serie de cinco, de la más reciente a la más vieja.
{
  const cell = idiomaCell(2, [2, 0, null, 1, 0]);
  assert.equal(cell.latest, 2);
  assert.equal(cell.series, '2 · 0 · — · 1 · 0', 'una pasada que no midió es «—» dentro de la serie');
  assert.equal(cell.cause, null, 'con alguna pasada medida no hay causa que declarar');
  assert.match(cell.label, /últimas 5 pasadas/);
}

// 2) Build anterior: sin serie. Dice por qué, y no inventa un cero.
{
  const cell = idiomaCell(null, null);
  assert.equal(cell.latest, null);
  assert.equal(cell.series, null);
  assert.match(cell.cause, /build anterior/);
}

// 3) Pasadas que no midieron: hay serie, pero toda de huecos, con su causa.
{
  const cell = idiomaCell(null, [null, null]);
  assert.equal(cell.latest, null);
  assert.equal(cell.series, '— · —');
  assert.match(cell.cause, /no midieron el idioma/);
}

// 4) Un valor negativo o no numérico del motor no se cuela como cifra.
{
  assert.equal(idiomaCell(-1, [-1]).latest, null);
  assert.equal(idiomaCell('3', ['3']).latest, null);
}

// 5) Familias: un solo conector conserva su serie; varios conectores suman la última pasada y la
//    serie se declara como no disponible (no se pueden alinear pasadas de conectores distintos).
{
  const base = { name: 'JobToday', run_status: 'completed', fetched: 1, catalog: 1, eligible: 1, selected: 0, warning: null };
  const one = groupByFamily([{ ...base, code: 'jobtoday', idioma: 3, idioma_runs: [3] }]);
  assert.equal(one.get('jobtoday').idioma, 3);
  assert.equal(one.get('jobtoday').idioma_runs.length, 1);

  const many = groupByFamily([
    { ...base, name: 'FreeHire', code: 'freehire-latam-closer', idioma: 2, idioma_runs: [2] },
    { ...base, name: 'FreeHire', code: 'freehire-closer', idioma: 1, idioma_runs: [1] },
  ]);
  assert.equal(many.get('freehire').idioma, 3, 'la familia suma lo rescatado por sus conectores');
  assert.equal(many.get('freehire').idioma_runs, null, 'series de conectores distintos no se alinean: se declara el hueco');
  assert.equal(many.get('freehire').idioma_cause, null, 'con todos los conectores medidos no hay causa');

  const unmeasured = groupByFamily([{ ...base, code: 'jobtoday', idioma: null, idioma_runs: [null] }]);
  assert.equal(unmeasured.get('jobtoday').idioma, null, 'sin dato sigue siendo null, no 0');

  // El caso que importaba: un conector mide 0 y el otro NO mide. Sumar solo el que sí pintaría un 0
  // con aire de total; va «—» y se dice cuántos conectores faltan.
  const partial = groupByFamily([
    { ...base, name: 'JobToday', code: 'jobtoday-closers', idioma: 0, idioma_runs: [0] },
    { ...base, name: 'JobToday', code: 'jobtoday-vendedor', idioma: null, idioma_runs: [null] },
  ]);
  assert.equal(partial.get('jobtoday').idioma, null, 'un 0 medido en un conector no es el total del portal');
  assert.match(partial.get('jobtoday').idioma_cause, /1 de 2 conectores sin contador: no se suma/);
}

console.log('PASS  idioma: el panel enseña el rescate por fuente y por run, con «—» y causa para lo no medido');
