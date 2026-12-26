// Guardadas en la cuenta: subida única de lo que había en el navegador, dos dispositivos y fallos sin perder nada.
// node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/savedoffers.mjs
import assert from 'node:assert/strict';
import { changeSaved, loadSaved, localSaved } from '../../apps/web/lib/savedOffers.ts';
import { STUDENT_LOCAL_KEYS } from '../../apps/web/lib/studentLocalData.ts';
import { cleanRefs } from '../../apps/web/lib/savedOffersStore.ts';

let ok = 0; const step = async (name, fn) => { await fn(); ok++; console.log(`ok   ${name}`); };
const device = (initial = {}) => { const m = new Map(Object.entries(initial)); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k) }; };
let account = [], status = 200;
globalThis.fetch = async (_url, init) => {
  if (status === 0) throw new Error('sin red');
  if (status !== 200) return Response.json({ detail: 'motivo' }, { status });
  if (init.method === 'PATCH') { const { add = [], remove = [] } = JSON.parse(init.body); account = [...new Set([...account.filter(id => !remove.includes(id)), ...add])]; }
  return Response.json({ saved: account });
};

await step('lo guardado antes en el navegador se suma a la cuenta', async () => {
  account = ['a']; const phone = device({ wdc_saved_offers: '["b"]' });
  assert.deepEqual(await loadSaved(phone), { ids: ['a', 'b'], account: true }); assert.deepEqual(account, ['a', 'b']);
});
await step('quitar en un dispositivo la quita en el otro: no resucita', async () => {
  account = ['a', 'b']; const phone = device(), laptop = device(); await loadSaved(laptop);
  await changeSaved(await loadSaved(phone), { remove: ['a'] }, phone);
  assert.deepEqual((await loadSaved(laptop)).ids, ['b']); assert.deepEqual(account, ['b']);
});
await step('si la cuenta falla, se dice el motivo y no cambia nada', async () => {
  account = ['a']; const phone = device(); const now = await loadSaved(phone); status = 503;
  await assert.rejects(changeSaved(now, { add: ['z'] }, phone), /motivo/); assert.deepEqual(localSaved(phone), ['a']); status = 200;
});
await step('sin sesión o sin red se guarda aquí y sube al volver', async () => {
  account = ['a']; const phone = device(); await loadSaved(phone);
  for (const down of [401, 0]) {
    status = down; const now = await loadSaved(phone); assert.equal(now.account, false);
    await changeSaved(now, { add: [`n${down}`] }, phone); status = 200;
    assert.ok((await loadSaved(phone)).ids.includes(`n${down}`)); assert.ok(account.includes(`n${down}`));
  }
});
await step('la sesión caduca a mitad: se guarda aquí en vez de perderse', async () => {
  account = ['a']; const phone = device(); const now = await loadSaved(phone); status = 401;
  assert.deepEqual(await changeSaved(now, { add: ['b'] }, phone), { ids: ['a', 'b'], account: false }); status = 200;
  assert.deepEqual((await loadSaved(phone)).ids, ['a', 'b']);
});
await step('marcador corrupto y referencias raras no rompen nada', async () => {
  assert.deepEqual(localSaved(device({ wdc_saved_offers: '{mal' })), []);
  assert.equal(cleanRefs(['a"),x']), null); assert.equal(cleanRefs('a'), null); assert.deepEqual(cleanRefs(['a', 'a', 'ext-1']), ['a', 'ext-1']);
});
await step('al salir se borra también la copia y el avance de formación', () => {
  for (const key of ['wdc_saved_offers', 'wdc_saved_offers_synced', 'wdc_training_quiz_best']) assert.ok(STUDENT_LOCAL_KEYS.includes(key), key);
});
console.log(`${ok} pruebas de guardadas`);
