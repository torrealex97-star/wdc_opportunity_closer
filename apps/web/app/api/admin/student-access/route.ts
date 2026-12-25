import { NextRequest } from 'next/server';
import { authenticate, originBlocked, publicBaseUrl, withCookies } from '../../../../lib/adminAuth';
import { accessOverview, disconnect, followSales, runAccessSync, saveSettings } from '../../../../lib/accessSync';
import { jsonObject } from '../../../../lib/jsonBody';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// Accesos según Scalix. Ver y simular: cualquier operador. Conectar, encender, aplicar o desconectar: solo el propietario.
async function gate(request: NextRequest, write: boolean) {
  if (write && originBlocked(request)) return { error: Response.json({ detail: 'Origen no permitido' }, { status: 403 }) };
  const auth = await authenticate(request);
  return auth.ok ? { auth } : { error: Response.json({ detail: auth.detail }, { status: auth.status }) };
}
const reply = (auth: { setCookies: string[] }, body: unknown, status = 200) => withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
const OWNER = { detail: 'Solo el propietario puede cambiar los accesos automáticos.' };

export async function GET(request: NextRequest) {
  const { auth, error } = await gate(request, false);
  if (error) return error;
  const view = await accessOverview();
  return view ? reply(auth!, view) : reply(auth!, { detail: 'No se pudo leer la conexión con Scalix.' }, 503);
}
export async function POST(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const body = await jsonObject(request) as Record<string, unknown>;
  const owner = auth!.admin.role === 'owner';
  if (body.action === 'check' || body.action === 'apply') {
    const apply = body.action === 'apply';
    if (apply && !owner) return reply(auth!, OWNER, 403);
    const end = Date.now() + 45_000;
    const result = await runAccessSync({ apply, confirm: apply && body.confirm === true, redirectTo: `${publicBaseUrl(request)}/alumna/reset`, outOfTime: () => Date.now() > end });
    if (!result) return reply(auth!, { detail: 'Primero conecta Scalix.' }, 409);
    return result.ok ? reply(auth!, result) : reply(auth!, { detail: result.detail }, 502);
  }
  if (!owner) return reply(auth!, OWNER, 403);
  if (body.action === 'follow') return typeof body.id === 'string' && await followSales(body.id) ? reply(auth!, { ok: true }) : reply(auth!, { detail: 'No se pudo cambiar esa alumna.' }, 422);
  if (body.action !== 'save') return reply(auth!, { detail: 'Acción no válida.' }, 422);
  const saved = await saveSettings(body, auth!.admin.email);
  return saved.ok ? reply(auth!, { ok: true }) : reply(auth!, { detail: saved.detail }, saved.status);
}
export async function DELETE(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  if (auth!.admin.role !== 'owner') return reply(auth!, OWNER, 403);
  return await disconnect() ? reply(auth!, { ok: true }) : reply(auth!, { detail: 'No se pudo desconectar.' }, 503);
}
