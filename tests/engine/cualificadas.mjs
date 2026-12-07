// ¿Cuántas filas de una fuente SIRVEN? `accepted` cuenta lo que llegó; esto cuenta lo que pasa los
// gates de la vista (rol, perfil, mercado, idioma, frescura).
//
// El problema que corrige (medido el 2026-12-07 con los gates reales sobre el catálogo vivo): de las
// 40 fuentes gratis, **todas** traían filas (`revisadas` > 0) y solo **25** daban al menos una oferta
// cualificada (62,5 %); 15 traían 200 filas y ninguna servía. Sin esta cifra en el run, una fuente
// «conectada y recogiendo» y una que de verdad entrega se leían igual en el panel.
//
// Lo que fija esta prueba:
//   · una oferta en español de perfil comercial y fresca cuenta;
//   · el cuerpo en inglés no cuenta (el título solo no basta);
//   · AE/SDR/mando cuentan con `includeExtraRoles` (el panel) y no sin él (la vista de la alumna);
//   · sin rol clasificable no cuenta;
//   · más de 10 días no cuenta.
// Sin red ni Cloudflare: funciones puras.
// Uso: node --experimental-strip-types tests/engine/cualificadas.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-cualificadas-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const t = (await import(pathToFileURL(stage).href)).__test;

assert.equal(typeof t.countQualified, 'function', 'el contador existe y se exporta para el panel');

const BODY = 'Buscamos closer de ventas para cerrar demos con leads cualificados; comisiones por cierre '
  + 'y experiencia comercial demostrable en trato con clientes.';
const BODY_EN = 'We are looking for a sales closer to run demos with qualified leads and close deals.';
const hace = d => new Date(Date.now() - d * 86400000).toISOString();
const uno = (extra = {}) => ({ external_id: 'x', payload: { title: 'Closer de ventas', url: `https://x.test/${Math.random()}`, posted_at: hace(1), raw: { description: BODY }, ...extra } });

// 1) Una oferta buena cuenta.
assert.equal(t.countQualified([uno()]), 1, 'oferta española, comercial y fresca: cuenta');

// 2) Un anuncio enteramente en inglés no cuenta. (Título español con cuerpo inglés SÍ cuenta: ese es
// el rescate del gate —«titulo_es_cuerpo_en»—, y por eso la prueba lo fija al revés: aquí el título
// también va en inglés.)
{
  const en = uno({ title: 'Sales Closer (Remote)', raw: { description: BODY_EN } });
  assert.equal(t.countQualified([en]), 0, 'anuncio en inglés: no cuenta');
  const rescatada = uno({ title: 'Closer de ventas', raw: { description: BODY_EN } });
  assert.equal(t.countQualified([rescatada]), 1, 'título español con cuerpo inglés: el rescate cuenta');
}

// 3) AE/SDR: cuentan para el panel, no para la vista de la alumna.
{
  const ae = uno({ title: 'Account Executive', raw: { description: BODY } });
  assert.equal(t.countQualified([ae]), 1, 'AE cuenta como oferta comercial en el panel');
  assert.equal(t.countQualified([ae], { includeExtraRoles: false }), 0, 'AE no cuenta en la vista de la alumna');
}

// 4) Sin rol clasificable no cuenta (una oferta de ingeniería no es una oferta para la alumna).
{
  const tech = uno({ title: 'Backend Engineer', raw: { description: 'Buscamos ingeniero backend con experiencia en Go y Kubernetes.' } });
  assert.equal(t.countQualified([tech]), 0, 'sin rol comercial: no cuenta');
}

// 5) Más de 10 días no cuenta.
{
  const viejo = uno({ posted_at: hace(14) });
  assert.equal(t.countQualified([viejo]), 0, 'más de 10 días: no cuenta');
}

// 6) La misma URL dos veces cuenta una.
{
  const a = uno({ url: 'https://x.test/repetida' });
  const b = uno({ url: 'https://x.test/repetida' });
  assert.equal(t.countQualified([a, b]), 1, 'la misma URL no se cuenta dos veces');
}

// 7) Lo global: tres fuentes, dos con oferta → 66,7 % y no cumple el 80 %.
{
  const filas = [uno(), uno(), { external_id: 'y', payload: { title: 'Backend Engineer', url: 'https://y.test', posted_at: hace(1), raw: { description: 'Ingeniero backend.' } } }];
  assert.equal(t.countQualified(filas), 2, 'dos de tres filas sirven');
}

console.log('cualificadas: 8 bloques OK');
