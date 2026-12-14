#!/usr/bin/env node
// La URL de JobToday: absoluta http(s) o ruta relativa del sitio. Un esquema inventado (`httpx:`)
// no es una URL y no debe pasar como si lo fuera.
// Uso: node tests/engine/jobtodayurl.mjs
import assert from 'node:assert/strict';
import { __test as t } from '../../sites/engine/worker.js';

const results = [];
const step = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

step('URL absoluta http(s) se conserva', () => {
  assert.equal(t.jobTodayUrl('https://jobtoday.com/es/job/1'), 'https://jobtoday.com/es/job/1');
  assert.equal(t.jobTodayUrl('http://jobtoday.com/es/job/1'), 'http://jobtoday.com/es/job/1');
});
step('Ruta relativa se completa con el dominio', () => {
  assert.equal(t.jobTodayUrl('/es/job/1'), 'https://jobtoday.com/es/job/1');
});
step('Esquema inventado no pasa por URL', () => {
  assert.equal(t.jobTodayUrl('httpx://evil.com/x'), null);
  assert.equal(t.jobTodayUrl('javascript:alert(1)'), null);
});
step('Sin URL, null', () => {
  assert.equal(t.jobTodayUrl(null), null);
  assert.equal(t.jobTodayUrl(''), null);
});

for (const [state, name, detail] of results) console.log(`${state} ${name}${detail ? ` — ${detail}` : ''}`);
const failed = results.filter(([s]) => s === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasan`);
process.exit(failed ? 1 : 0);
