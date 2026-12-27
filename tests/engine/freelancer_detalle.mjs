// Freelancer: el cuerpo real está en el DETALLE, no en la lista (2026-12-07).
// La lista devuelve `preview_description` vacío en 83 de 85 fichas vivas, así que todas caían por el gate
// de idioma aunque el título fuera español. El detalle público (`?full_description=true`) sí trae el
// encargo: medido en vivo, los 2 títulos en español devuelven 1.876 y 1.365 caracteres y aprueban el gate.
// Lo que se fija aquí: se paga el detalle SOLO en las que pueden cambiar de veredicto (cuerpo vacío +
// título español), nunca en las inglesas, y con presupuesto acotado por pasada.
// Red→green: contra HEAD no se pide ningún detalle y `countQualified` sobre la misma oferta da 0.
// Uso: node --experimental-strip-types tests/engine/freelancer_detalle.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const stage = join(mkdtempSync(join(tmpdir(), 'wdc-freelancer-detalle-')), 'worker.mjs');
copyFileSync(fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url)), stage);
const worker = await import(pathToFileURL(stage).href);
const { sourceFreelancer, countQualified, freelancerDetailBudget, filteredByReasonOf, resetExtractFiltered } = worker.__test;

const realFetch = globalThis.fetch;
const HOUR = 1765000000; // epoch fijo y reciente respecto de la ventana de 10 días
const ahora = Math.floor(Date.now() / 1000);

const LISTA = {
  result: {
    projects: [
      {
        id: 40846490,
        title: 'Especialista en Prospección Telefónica B2b para Empresa Tecnológica',
        seo_url: 'freelancer.com/projects/telemarketing/Especialista-Prospecci',
        preview_description: '',
        time_submitted: ahora - 3600,
        location: { country: { name: 'Spain' } },
      },
      {
        id: 40852311,
        title: 'Cold Calling for Michigan Cleaning Leads',
        seo_url: 'freelancer.com/projects/b2b-marketing/Cold-Calling',
        preview_description: '',
        time_submitted: ahora - 7200,
        location: { country: { name: 'United States' } },
      },
      {
        // Título español pero YA trae cuerpo: no se paga detalle.
        id: 40859999,
        title: 'Closer de ventas para academia',
        seo_url: 'freelancer.com/projects/sales/Closer-ventas',
        preview_description: 'Buscamos un closer de ventas con experiencia en cierre de llamadas de venta y seguimiento de clientes. Trabajo remoto, comisiones sobre ventas cerradas, formación incluida y reuniones diarias con el equipo comercial.',
        time_submitted: ahora - 10800,
        location: { country: { name: 'Spain' } },
      },
    ],
  },
};

const DETALLE_ES = {
  result: {
    projects: [{
      title: 'Especialista en Prospección Telefónica B2b para Empresa Tecnológica',
      description: 'Buscamos un especialista en prospección telefónica B2B para una empresa tecnológica. El trabajo consiste en llamar a clientes potenciales, cualificar oportunidades de venta, agendar reuniones con el equipo comercial y mantener actualizado el seguimiento en el CRM. Se valora experiencia previa en ventas telefónicas, prospección en frío y trato con clientes. Trabajo en remoto, horario flexible y comisiones por reunión agendada.',
    }],
  },
};

// 1) Se pide el detalle de la española vacía, NO de la inglesa ni de la que ya trae cuerpo.
{
  const urls = [];
  globalThis.fetch = async url => {
    const u = String(url);
    urls.push(u);
    if (u.includes('/projects/active/')) return new Response(JSON.stringify(LISTA), { status: 200 });
    return new Response(JSON.stringify(DETALLE_ES), { status: 200 });
  };
  resetExtractFiltered();
  const rows = await sourceFreelancer({ code: 'freelancer-closer', kind: 'freelancer', terms: true, termsPerRun: 2 });
  globalThis.fetch = realFetch;

  const detalles = urls.filter(u => u.includes('full_description=true'));
  assert.equal(detalles.length, 1, `un solo detalle pagado, no ${detalles.length}`);
  assert.ok(detalles[0].includes('/projects/40846490/'), `el detalle es de la española: ${detalles[0]}`);
  assert.ok(!urls.some(u => u.includes('/projects/40852311/?full')), 'la inglesa no recibe detalle');
  assert.ok(!urls.some(u => u.includes('/projects/40859999/?full')), 'la que ya trae cuerpo no recibe detalle');

  const espanola = rows.find(r => r.external_id === '40846490');
  assert.ok(espanola, 'la oferta española entra');
  assert.ok(String(espanola.payload.raw.description).includes('prospección telefónica'));

  // 2) Y con ese cuerpo la oferta PASA: es lo que la saca del cero.
  assert.ok(countQualified([espanola]) >= 1, 'la oferta con detalle está cualificada');
}

// 3) Presupuesto: se declara y se acota (nunca más de 10 detalles por pasada).
{
  assert.equal(freelancerDetailBudget({}), 8);
  assert.equal(freelancerDetailBudget({ detailBudget: 0 }), 0);
  assert.equal(freelancerDetailBudget({ detailBudget: 50 }), 10);
  assert.equal(worker.__test.fetchCost({ kind: 'freelancer', terms: true, termsPerRun: 2 }), 20, 'coste declarado: 2 búsquedas × 2 intentos + 8 detalles × 2 intentos');
}

// 4) Un detalle caído no rompe la pasada: la oferta entra sin cuerpo y se declara.
{
  globalThis.fetch = async url => {
    const u = String(url);
    if (u.includes('/projects/active/')) return new Response(JSON.stringify(LISTA), { status: 200 });
    return new Response('nope', { status: 500 });
  };
  resetExtractFiltered();
  const rows = await sourceFreelancer({ code: 'freelancer-closer', kind: 'freelancer', terms: true, termsPerRun: 2 });
  globalThis.fetch = realFetch;
  assert.ok(rows.some(r => r.external_id === '40846490'), 'la oferta sigue entrando sin cuerpo');
  assert.ok((filteredByReasonOf('freelancer-closer')?.detalle_caido ?? 0) >= 1, 'el detalle caído se declara');
}

// 5) Vocabulario propio en español (2026-12-19): con `termsList`, las búsquedas son `cierre de
//    ventas` y `comercial remoto` (medido: 6 cualificadas únicas con detalle 8, frente a 4 de
//    `comercial`/`ventas`; el plan compartido `sdr`/`teleoperador` traía encargos en inglés).
{
  const urls = [];
  globalThis.fetch = async url => {
    const u = String(url);
    urls.push(u);
    if (u.includes('/projects/active/')) return new Response(JSON.stringify({ result: { projects: [] } }), { status: 200 });
    return new Response(JSON.stringify(DETALLE_ES), { status: 200 });
  };
  resetExtractFiltered();
  const { SOURCES } = worker.__test;
  const source = SOURCES.find(s => s.code === 'freelancer-closer');
  assert.deepEqual(source.termsList, ['cierre de ventas', 'comercial remoto']);
  await sourceFreelancer(source);
  globalThis.fetch = realFetch;
  const busquedas = urls.filter(u => u.includes('/projects/active/'));
  assert.equal(busquedas.length, 2, 'una búsqueda por término');
  assert.ok(busquedas.some(u => /query=cierre(?:%20|\+| )de(?:%20|\+| )ventas/.test(u)), 'pide `cierre de ventas`');
  assert.ok(busquedas.some(u => /query=comercial(?:%20|\+| )remoto/.test(u)), 'pide `comercial remoto`');
  assert.ok(!busquedas.some(u => u.includes('query=sdr') || u.includes('query=teleoperador')), 'no gasta en el plan compartido');
}

console.log('PASS  Freelancer pide el detalle solo a las candidatas con título español y las cualifica');
