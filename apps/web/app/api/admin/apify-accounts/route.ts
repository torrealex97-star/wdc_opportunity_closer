import { NextRequest } from 'next/server';
import { authenticate, originBlocked, withCookies } from '../../../../lib/adminAuth';
import { apifyToken, mainSpent, monthSpent } from '../../../../lib/apify';
import { ACCOUNT_ID_RE, assignSource, deleteAccount, listAccounts, saveAccount } from '../../../../lib/apifyAccounts';
import { PORTALS, portalById } from '../../../../lib/apifyCatalog';
import { jsonObject } from '../../../../lib/jsonBody';
import { readBudget } from '../../../../lib/paidBudget';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Cuentas de Apify. Ver: cualquier operador, sin claves (solo sus últimos 4 caracteres). Cambiar: solo el propietario.
async function gate(request: NextRequest, ownerOnly: boolean) {
  if (originBlocked(request)) return { error: Response.json({ detail: 'Origen no permitido' }, { status: 403 }) };
  const auth = await authenticate(request);
  if (!auth.ok) return { error: Response.json({ detail: auth.detail }, { status: auth.status }) };
  if (ownerOnly && auth.admin.role !== 'owner') return { error: Response.json({ detail: 'Solo el propietario puede cambiar las cuentas de Apify.' }, { status: 403 }) };
  return { auth };
}
const reply = (auth: { setCookies: string[] }, body: unknown, status = 200) => withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
const fail = (result: { status: number; error: string }) => Response.json({ detail: result.error }, { status: result.status });

export async function GET(request: NextRequest) {
  const { auth, error } = await gate(request, false);
  if (error) return error;
  const [accounts, budget, spent, token] = await Promise.all([listAccounts(), readBudget(), mainSpent(), apifyToken()]);
  if (!accounts) return Response.json({ detail: 'No se pudieron leer las cuentas de Apify.' }, { status: 503 });
  const extra = await Promise.all(accounts.rows.map(async account => ({ ...account, spent_usd: await monthSpent(account.id) })));
  return reply(auth!, {
    ready: accounts.ready, main: { connected: Boolean(token), last4: token?.slice(-4) ?? null, monthly_usd: budget.usd, spent_usd: spent }, accounts: extra,
    portals: PORTALS.map(portal => ({ id: portal.id, name: portal.name, account: accounts.rows.find(row => row.sources.includes(portal.source))?.id ?? null })),
  });
}

export async function POST(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const body = await jsonObject(request), by = auth!.admin.email;
  if (body.action === 'assign') {
    const portal = typeof body.portal === 'string' ? portalById(body.portal) : undefined, account = body.account;
    if (!portal || !(account === null || (typeof account === 'string' && ACCOUNT_ID_RE.test(account)))) return Response.json({ detail: 'Portal o cuenta no válidos.' }, { status: 422 });
    const accounts = await listAccounts();
    if (!accounts) return Response.json({ detail: 'No se pudieron leer las cuentas de Apify.' }, { status: 503 });
    if (account !== null && !accounts.rows.some(row => row.id === account)) return Response.json({ detail: 'Esa cuenta ya no existe. Recarga la página.' }, { status: 404 });
    const result = await assignSource(portal.source, account as string | null, by);
    return result.ok ? reply(auth!, { ok: true }) : fail(result);
  }
  const id = body.id === undefined ? null : body.id;
  if (id !== null && !(typeof id === 'string' && ACCOUNT_ID_RE.test(id))) return Response.json({ detail: 'Cuenta no válida.' }, { status: 422 });
  const result = await saveAccount(id, { name: body.name, secret: body.secret, monthly_usd: body.monthly_usd, enabled: body.enabled }, by, body.secret === undefined ? null : await apifyToken());
  return result.ok ? reply(auth!, { ok: true }, id ? 200 : 201) : fail(result);
}

export async function DELETE(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const id = request.nextUrl.searchParams.get('id') ?? '';
  if (!ACCOUNT_ID_RE.test(id)) return Response.json({ detail: 'Cuenta no válida.' }, { status: 422 });
  const result = await deleteAccount(id);
  return result.ok ? reply(auth!, { ok: true }) : fail(result);
}
