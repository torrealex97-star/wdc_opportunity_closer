import type { NextRequest } from 'next/server';
import { externalForStudent, mergeStudentSearch, type StudentSearchItem } from '../../../../lib/externalSurface';
import { authenticateStudent, studentLoginRequired } from '../../../../lib/studentAuth';
import { authenticate as authenticateAdmin } from '../../../../lib/adminAuth';
import { engineFetch } from '../../../../lib/engineTransport';

export const dynamic = 'force-dynamic';
const allowed = new Set(['127.0.0.1:3100', 'localhost:3100']);
// Superficie hospedada: solo la vista de alumna. El admin de edición sigue siendo local.
const HOSTED_PATHS = new Set(['opportunities/search']);
async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const host = request.headers.get('host') ?? '';
  const origin = request.headers.get('origin');
  const engine = process.env.CAREER_ENGINE_URL;
  const upstreamOrigin = engine || 'http://127.0.0.1:8100';
  const local = !engine;
  if (local && (!allowed.has(host) || request.headers.get('sec-fetch-site') === 'cross-site' ||
      (origin && origin !== `http://${host}`))) {
    return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  }
  // En producción solo https del mismo host; en una máquina de desarrollo (loopback) también http.
  const loopback = /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host);
  if (engine && (request.headers.get('sec-fetch-site') === 'cross-site' ||
      (origin && origin !== `https://${host}` && !(loopback && origin === `http://${host}`)))) {
    return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  }
  const { path } = await context.params;
  // Login de alumnas activado: la búsqueda hospedada tampoco responde sin sesión (no basta con ocultar la página).
  let sessionCookies: string[] = [];
  if (engine && studentLoginRequired() && path.join('/') === 'opportunities/search') {
    const auth = await authenticateStudent(request);
    if (auth.ok) sessionCookies = auth.setCookies; // si la sesión se renovó, los tokens nuevos deben llegar al navegador
    else {
      // La vista previa del panel (/admin/alumna) usa la misma búsqueda con sesión de operador: misma proyección permitida para la alumna.
      const admin = await authenticateAdmin(request);
      if (!admin.ok) return Response.json({ detail: 'Inicia sesión como alumna.' }, { status: auth.status });
      sessionCookies = admin.setCookies;
    }
  }
  if (local && !process.env.CAREER_LOCAL_TOKEN) return Response.json({ detail: 'Inicia la aplicación con npm run dev desde la raíz.' }, { status: 503 });
  if (path.some(p => !/^[a-zA-Z0-9_-]+$/.test(p))) return new Response(null, { status: 400 });
  if (engine) {
    const key = path.join('/');
    // Hosted: solo lectura de la superficie alumna. star es mutación con credencial
    // admin en el engine (fix audit run-1 finding 2); la vista alumna guarda en su
    // navegador, así que el proxy ya no reenvía star en modo hospedado.
    if (!HOSTED_PATHS.has(key)) {
      return Response.json({ detail: 'No disponible en el despliegue hospedado: la vista de alumna es la superficie pública.' }, { status: 404 });
    }
  }
  const token = !engine ? process.env.CAREER_LOCAL_TOKEN : null;
  const requestBody = ['GET', 'HEAD'].includes(request.method) ? '' : await request.text();
  try {
    // Los parámetros de consulta son parte del contrato (p. ej. editorial_status del listado WDC).
    const upstream = await engineFetch(`${upstreamOrigin}/v1/${path.join('/')}${request.nextUrl.search}`, {
      method: request.method,
      headers: token ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
                     : { 'Content-Type': 'application/json' },
      body: requestBody || undefined,
      cache: 'no-store', signal: AbortSignal.timeout(path[0] === 'source-assistant' ? 55000 : 45000),
    });
    const headers = new Headers({ 'Cache-Control': 'no-store' });
    for (const value of sessionCookies) headers.append('Set-Cookie', value);
    for (const name of ['content-type', 'content-disposition']) {
      const value = upstream.headers.get(name);
      if (value) headers.set(name, value);
    }
    // Cabeceras de las respuestas que construye ESTE proxy. No se copia el `content-type` del motor: cuando
    // está en pausa por cuota responde 429 con `text/plain`, y etiquetar así un cuerpo que es JSON deja al
    // navegador sin poder leerlo (mostraba un error genérico incluso con las ofertas externas delante).
    const jsonHeaders = new Headers({ 'Cache-Control': 'no-store' });
    for (const value of sessionCookies) jsonHeaders.append('Set-Cookie', value);
    // Motor caído (pausa de cuota, 503): sus ofertas no llegan, pero las externas
    // aprobadas siguen en Supabase. Ocultarlas convertiría un fallo del motor en
    // «no hay ofertas»; se sirven solas y la vista lo declara (`degraded`).
    if (engine && !upstream.ok && path.join('/') === 'opportunities/search' && request.method === 'POST') {
      try {
        const body = JSON.parse(requestBody) as { role?: string | null; market?: string; days?: number; include_bilingual?: boolean; starred_only?: boolean; modality?: 'any' | 'remote' | 'hybrid' | 'onsite'; sales_motion?: 'any' | 'outbound' | 'inbound' };
        const extra = await externalForStudent({ role: body.role ?? null, market: body.market ?? 'any', days: Number(body.days) || 10, include_bilingual: Boolean(body.include_bilingual), starred_only: Boolean(body.starred_only), modality: body.modality ?? 'any', sales_motion: body.sales_motion ?? 'any' });
        if (extra.length) return Response.json({ items: extra, total: extra.length, selection_total: 0, degraded: 'motor' }, { headers: jsonHeaders });
      } catch { /* sin externas no hay nada que servir: se devuelve el fallo del motor, pero explicado */ }
      // Sin externas que ofrecer, el fallo del motor se declara en JSON con su causa. Reenviar el cuerpo tal cual
      // (la plataforma responde 429 con TEXTO PLANO cuando el motor está en pausa por cuota) hacía que la alumna
      // leyera «Revisa los campos e inténtalo otra vez»: un mensaje que la culpa de un problema del servidor.
      const text = await upstream.clone().text().catch(() => '');
      const paused = upstream.status === 429 || /allowance/i.test(text);
      return Response.json({
        items: [], total: 0, selection_total: 0, degraded: 'motor', engine_down: true,
        detail: paused
          ? 'El catálogo no responde ahora mismo: el motor está en pausa por cuota de hosting y se reactiva solo cuando la plataforma reinicia la cuota del mes. Vuelve a intentarlo más tarde.'
          : 'El catálogo no responde ahora mismo. Vuelve a intentarlo en unos minutos.',
      }, { status: 503, headers: jsonHeaders });
    }
    // Hosted: la búsqueda de alumna suma las ofertas externas aprobadas a las del motor (sin duplicar enlaces).
    if (engine && upstream.ok && path.join('/') === 'opportunities/search' && request.method === 'POST') {
      try {
        const body = JSON.parse(requestBody) as { role?: string | null; market?: string; days?: number; include_bilingual?: boolean; starred_only?: boolean; modality?: 'any' | 'remote' | 'hybrid' | 'onsite'; sales_motion?: 'any' | 'outbound' | 'inbound' };
        const mine = await upstream.clone().json() as { items: StudentSearchItem[]; total: number };
        const extra = await externalForStudent({ role: body.role ?? null, market: body.market ?? 'any', days: Number(body.days) || 10, include_bilingual: Boolean(body.include_bilingual), starred_only: Boolean(body.starred_only), modality: body.modality ?? 'any', sales_motion: body.sales_motion ?? 'any' }).catch(() => []);
        // Sin duplicados, y sin reconstruir las externas: el aviso (`caution`) viaja dentro de cada oferta.
        const items = mergeStudentSearch(mine.items, extra);
        return Response.json({ ...mine, items, total: items.length }, { headers });
      } catch { /* si algo falla, se devuelve la respuesta del motor tal cual */ }
    }
    return new Response(upstream.body, { status: upstream.status, headers });
  } catch {
    return Response.json({ detail: 'El motor no está disponible. Comprueba que el lanzador sigue abierto.' }, { status: 503 });
  }
}
export { proxy as GET, proxy as POST, proxy as PATCH, proxy as PUT };
