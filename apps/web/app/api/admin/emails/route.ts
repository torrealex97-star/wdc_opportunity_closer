import { NextRequest } from 'next/server';
import { authenticate, originBlocked, withCookies } from '../../../../lib/adminAuth';
import { jsonObject } from '../../../../lib/jsonBody';
import { DEFAULT_FROM_ADDRESS, fromAddress, sendTemplatedEmail } from '../../../../lib/email';
import { EMAIL_MIGRATION, defaultStored, getEmailVersion, listEmailVersions, loadEmailTemplate, loadEmailTemplates, recentEmailLog, resetEmailTemplate, saveEmailTemplate } from '../../../../lib/emailTemplateStore';
import { addEmailSuppression, loadEmailFlows, loadEmailHealth, reminderOverview, removeEmailSuppression, saveEmailFlow } from '../../../../lib/emailFlowStore';
import { EMAIL_META, isEmailKey, sampleDataFor, validateTemplateInput } from '../../../../lib/emailTemplates';
import { alertRecipients } from '../../../../lib/engineAlert';
import { listConnections } from '../../../../lib/integrations';
import { normalizeEmail } from '../../../../lib/supabaseAuth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Correos del portal: cualquier operador ve las plantillas, flujos, salud, el estado de Resend y el registro;
// solo el propietario edita, restaura, manda pruebas, cambia flujos o bloquea direcciones.
async function gate(request: NextRequest, write: boolean) {
  if (write && originBlocked(request)) return { error: Response.json({ detail: 'Origen no permitido' }, { status: 403 }) };
  const auth = await authenticate(request);
  if (!auth.ok) return { error: Response.json({ detail: auth.detail }, { status: auth.status }) };
  if (write && auth.admin.role !== 'owner') {
    return { error: Response.json({ detail: 'Solo el propietario puede cambiar las plantillas, los flujos, los bloqueos y enviar pruebas.' }, { status: 403 }) };
  }
  return { auth };
}
const reply = (auth: { setCookies: string[] }, body: unknown, status = 200) =>
  withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);

export async function GET(request: NextRequest) {
  const { auth, error } = await gate(request, false);
  if (error) return error;
  const keyParam = request.nextUrl.searchParams.get('key');
  const key = isEmailKey(keyParam) ? keyParam : null;
  const [loaded, connections, log, history, flows, health, reminderOverviewData] = await Promise.all([
    loadEmailTemplates(),
    listConnections().catch(() => null),
    recentEmailLog(10),
    key ? listEmailVersions(key) : Promise.resolve(null),
    loadEmailFlows(),
    loadEmailHealth(),
    reminderOverview(),
  ]);
  // `key_saved: null` = no se pudo leer la tabla de conexiones (no es un «sin clave»).
  const resend = connections ? connections.some(row => row.provider === 'resend') : null;
  return reply(auth!, {
    available: loaded.available, problem: loaded.problem, migration: EMAIL_MIGRATION,
    templates: loaded.templates, meta: EMAIL_META,
    resend: { key_saved: resend, from: fromAddress(), default_from: fromAddress() === DEFAULT_FROM_ADDRESS },
    log, history, flows, health, reminder_overview: reminderOverviewData,
  });
}

export async function PUT(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const body = await request.json().catch(() => null) as { key?: unknown } | null;
  if (!body || !isEmailKey(body.key)) return Response.json({ detail: 'Tipo de correo no válido.' }, { status: 422 });
  const out = await saveEmailTemplate(body.key, body, auth!.admin.email);
  if (!out.ok) return Response.json({ detail: out.detail }, { status: out.status });
  const history = await listEmailVersions(body.key);
  return reply(auth!, { ok: true, template: out.template, version_recorded: out.version_recorded, history });
}

export async function DELETE(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const key = request.nextUrl.searchParams.get('key');
  if (!isEmailKey(key)) return Response.json({ detail: 'Tipo de correo no válido.' }, { status: 422 });
  const out = await resetEmailTemplate(key);
  if (!out.ok) return Response.json({ detail: out.detail }, { status: out.status });
  return reply(auth!, { ok: true, template: defaultStored(key) });
}

export async function POST(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const body = await jsonObject(request) as {
    action?: unknown; key?: unknown; to?: unknown; version_id?: unknown; template?: unknown;
    flow_key?: unknown; enabled?: unknown; delay_days?: unknown; email?: unknown;
  };

  if (body.action === 'save_flow') {
    const out = await saveEmailFlow(body.flow_key, body, auth!.admin.email);
    if (!out.ok) return Response.json({ detail: out.detail }, { status: out.status });
    const flows = await loadEmailFlows();
    return reply(auth!, { ok: true, flow: out.flow, flows });
  }

  if (body.action === 'suppress' || body.action === 'unsuppress') {
    const out = body.action === 'suppress'
      ? await addEmailSuppression(body.email, 'manual', 'Bloqueado desde el panel.', auth!.admin.email)
      : await removeEmailSuppression(body.email);
    if (!out.ok) return Response.json({ detail: out.problem }, { status: out.problem?.includes('no válido') ? 422 : 503 });
    const health = await loadEmailHealth();
    return reply(auth!, { ok: true, health });
  }

  if (!isEmailKey(body.key)) return Response.json({ detail: 'Tipo de correo no válido.' }, { status: 422 });

  if (body.action === 'test') {
    const to = body.to === undefined || body.to === null || body.to === '' ? auth!.admin.email : normalizeEmail(body.to);
    if (!to) return Response.json({ detail: 'Email de prueba no válido.' }, { status: 422 });
    if (body.key === 'engine_alert') {
      const owners = new Set((await alertRecipients().catch(() => [])).map(email => email.toLowerCase()));
      if (!owners.has(to.toLowerCase())) {
        return Response.json({ detail: 'El aviso del motor es interno: solo puede enviarse al propietario.' }, { status: 403 });
      }
    }
    const source = body.template !== undefined
      ? validateTemplateInput(body.key, body.template)
      : { ok: true as const, template: (await loadEmailTemplate(body.key)).template };
    if (!source.ok) return Response.json({ detail: source.detail }, { status: 422 });
    const out = await sendTemplatedEmail({ key: body.key, to, data: sampleDataFor(body.key), kind: 'test', template: source.template });
    if (out.skipped) return Response.json({ detail: out.detail }, { status: out.blocked ? 403 : 503 });
    return reply(auth!, { ok: out.ok, email_sent: out.ok, detail: out.detail, subject: out.subject }, out.ok ? 200 : 502);
  }
  if (body.action === 'restore') {
    if (typeof body.version_id !== 'string') return Response.json({ detail: 'Falta la versión que restaurar.' }, { status: 422 });
    const version = await getEmailVersion(body.version_id, body.key);
    if (!version) return Response.json({ detail: 'Esa versión no existe para este correo.' }, { status: 404 });
    const out = await saveEmailTemplate(body.key, { ...version, text_body: version.text_body ?? '' }, auth!.admin.email);
    if (!out.ok) return Response.json({ detail: out.detail }, { status: out.status });
    const history = await listEmailVersions(body.key);
    return reply(auth!, { ok: true, template: out.template, version_recorded: out.version_recorded, history });
  }
  return Response.json({ detail: 'Acción no válida.' }, { status: 422 });
}
