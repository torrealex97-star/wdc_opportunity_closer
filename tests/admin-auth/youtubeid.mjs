// El id de YouTube solo sale de `youtu.be` exacto: `notyoutu.be` no es YouTube.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/youtubeid.mjs
import assert from 'node:assert/strict';
import { youtubeId } from '../../apps/web/lib/youtube.ts';

const results = [];
const step = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

step('youtu.be exacto da el id', () => {
  assert.equal(youtubeId(new URL('https://youtu.be/abc123')), 'abc123');
});
step('un host que termina en youtu.be no es YouTube', () => {
  assert.equal(youtubeId(new URL('https://notyoutu.be/abc123')), '');
});
step('youtube.com usa el parámetro v', () => {
  assert.equal(youtubeId(new URL('https://www.youtube.com/watch?v=xyz')), 'xyz');
});
step('shorts y embed', () => {
  assert.equal(youtubeId(new URL('https://www.youtube.com/shorts/s1')), 's1');
  assert.equal(youtubeId(new URL('https://www.youtube.com/embed/e1')), 'e1');
});

for (const [state, name, detail] of results) console.log(`${state} ${name}${detail ? ` — ${detail}` : ''}`);
const failed = results.filter(([s]) => s === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasan`);
process.exit(failed ? 1 : 0);
