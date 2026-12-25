// Accesos según la app de ventas: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/access.mjs
import assert from 'node:assert/strict';
import { parseClients, pauseCap, planAccess, shrunk } from '../../apps/web/lib/accessPlan';
import { parseSalesUrl } from '../../apps/web/lib/accessSync';
let n = 0; const ok = name => { n += 1; console.log(`PASS  ${name}`); };
const client = (name, estado = 'al_dia', dias_impago = 0, acceso_retirado = false) => ({ email: `${name}@ejemplo.test`, estado, dias_impago, acceso_retirado });
const account = (name, status = 'active', access_by = null, user_id = 'u') => ({ id: `id-${name}`, email: `${name}@ejemplo.test`, status, user_id, access_by });
const does = (accounts, clients, days = 10) => planAccess(accounts, clients, days).changes.map(c => `${c.action}:${c.email.split('@')[0]}→${c.to}`);

assert.deepEqual(does([account('a')], [client('a')]), []);
assert.deepEqual(does([account('a')], [client('a', 'impago', 10)]), [], 'el día 10 sigue dentro del margen');
assert.deepEqual(does([account('a')], [client('a', 'impago', 11)]), ['pause:a→paused']);
for (const gone of ['devolucion', 'contracargo', 'cancelacion']) assert.deepEqual(does([account('a')], [client('a', gone)]), ['pause:a→paused'], gone);
assert.deepEqual(does([account('a')], [client('a', 'al_dia', 0, true)]), ['pause:a→paused'], 'retirado a mano en ventas'); ok('pausa: margen, devolución, contracargo, cancelación y retirada');

assert.deepEqual(does([account('a', 'paused', 'scalix'), account('b', 'paused', 'scalix', null)], [client('a'), client('b')]), ['resume:a→active', 'resume:b→invited']);
assert.deepEqual(does([account('a', 'paused')], [client('a')]), [], 'una pausa anterior del equipo se respeta');
assert.deepEqual(does([account('a', 'paused', 'manual'), account('b', 'active', 'manual')], [client('a'), client('b', 'devolucion')]), [], 'lo decidido a mano manda'); ok('vuelve sola solo quien pausó la sincronización');

const plan = planAccess([account('fuera'), account('Mayus')], [client('nueva'), client('mayus'), client('reserva', 'reserva'), client('debe', 'impago', 30), client('baja', 'cancelacion')], 10);
assert.deepEqual(plan.changes.map(c => c.email), ['nueva@ejemplo.test'], 'solo entra quien está al día'); assert.deepEqual(plan.unlisted, ['fuera@ejemplo.test'], 'quien no está en la lista no se toca'); assert.equal(plan.reserved, 1);
assert.deepEqual(does([account('r')], [client('r', 'reserva')]), [], 'una reserva ni da ni quita'); ok('altas, reservas y cuentas sin venta');

const body = clientes => ({ version: 1, total: clientes.length, clientes });
assert.equal(parseClients(body([client('a')])).length, 1);
for (const bad of [null, 'x', {}, { ...body([client('a')]), total: 2 }, { ...body([client('a')]), version: 2 }, body([client('a', 'nuevo_estado')]), body([client('a', 'impago', -1)]), body([{ email: 'a@ejemplo.test' }]), body([client('a'), client('A')]), body([{ ...client('a'), email: 'sin-correo' }])]) assert.equal(parseClients(bad), null, JSON.stringify(bad));
assert.equal(shrunk(69, 100), true); assert.equal(shrunk(70, 100), false); assert.equal(shrunk(1, null), false); assert.equal(pauseCap(10), 5); assert.equal(pauseCap(100), 15); ok('una lista rara, a medias o encogida no vale');

assert.equal(parseSalesUrl(' https://ventas.ejemplo.com/api/conexiones/clientes '), 'https://ventas.ejemplo.com/api/conexiones/clientes');
for (const bad of ['http://ventas.ejemplo.com/x', 'file:///etc/passwd', 'https://u:p@ejemplo.com/', 'https://127.0.0.1/', 'https://[::1]/', 'https://2130706433/', 'https://localhost/', 'https://x.internal/', 'https://ejemplo.com:8443/', 'https://ejemplo.com/?clave=1', '', null]) assert.equal(parseSalesUrl(bad), null, String(bad)); ok('la clave solo viaja a una dirección https pública');
console.log(`${n}/${n} accesos según ventas OK`);
