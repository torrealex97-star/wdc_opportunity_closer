import { getSecret } from './integrations';
import { DEFAULT_SITE_URL, offerEmailData, renderEmail, type EmailKey, type EmailTemplate, type OfferEmailInput, type RenderedEmail } from './emailTemplates';
import { loadEmailTemplate, logEmailSend } from './emailTemplateStore';
import { isEmailSuppressed, isFlowEnabled } from './emailFlowStore';
import { ensureAuthUser, generateRecoveryLink, listAdmins, sendRecovery } from './supabaseAuth';

// Envío de correo con Resend y plantillas editables. Todo el servidor pasa por aquí para que el remitente,
// el texto y el registro de envíos sean los mismos en acceso, recuperación, bienvenida, ofertas y avisos.
export const EMAIL_TIMEOUT_MS = 15_000;

type Env = Record<string, string | undefined>;

export const siteUrl = (env: Env = process.env) =>
  (env.ADMIN_PUBLIC_URL ?? (env.NODE_ENV === 'production' ? DEFAULT_SITE_URL : 'http://localhost:3000')).replace(/\/$/, '');

export const DEFAULT_FROM_ADDRESS = 'oportunidades@app.womendigitalclosers.com';
export const fromAddress = (env: Env = process.env) => (env.RESEND_FROM ?? '').trim() || DEFAULT_FROM_ADDRESS;

export async function sendWithResend(env: Env, key: string, to: string | string[], message: RenderedEmail, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; detail: string; id?: string }> {
  const base = (env.RESEND_API_BASE ?? 'https://api.resend.com').replace(/\/$/, '');
  const recipients = Array.isArray(to) ? to : [to];
  try {
    const response = await fetchImpl(`${base}/emails`, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: fromAddress(env), to: recipients, subject: message.subject, html: message.html, text: message.text }),
    });
    const data = (await response.json().catch(() => null)) as { id?: string; message?: string } | null;
    if (!response.ok) {
      const why = typeof data?.message === 'string' ? `: ${data.message.replace(/\s+/g, ' ').slice(0, 160)}` : '';
      return { ok: false, detail: `Resend rechazó el envío (HTTP ${response.status}${why}).` };
    }
    return { ok: true, detail: `Enviado${data?.id ? ` (id ${data.id})` : ''}.`, id: typeof data?.id === 'string' ? data.id : undefined };
  } catch {
    return { ok: false, detail: 'No se pudo contactar con Resend.' };
  }
}

export type TemplatedSendResult = { ok: boolean; skipped?: boolean; blocked?: boolean; detail: string; subject: string; id?: string };

export async function sendTemplatedEmail({
  key, to, data, kind = 'send', env = process.env, fetchImpl = fetch, template, log = true,
}: {
  key: EmailKey; to: string; data: Record<string, unknown>; kind?: 'send' | 'test'; env?: Env; fetchImpl?: typeof fetch;
  template?: EmailTemplate; log?: boolean;
}): Promise<TemplatedSendResult> {
  // El aviso del motor es interno: solo puede salir a un propietario de la lista de operadores.
  if (key === 'engine_alert') {
    const owners = new Set(((await listAdmins().catch(() => [])) ?? []).filter(row => row.role === 'owner').map(row => (row.email ?? '').toLowerCase()));
    if (!owners.has(to.trim().toLowerCase())) {
      const detail = 'El aviso del motor es interno y solo puede enviarse al propietario.';
      if (log) await logEmailSend({ template_key: key, recipient: to, subject: '(bloqueado)', kind, status: 'skipped', detail }).catch(() => false);
      return { ok: false, skipped: true, blocked: true, detail, subject: '' };
    }
  }
  // Una dirección con rebote duro o queja no vuelve a recibir correos hasta que se quite el bloqueo.
  if (await isEmailSuppressed(to)) {
    const detail = 'Este correo está bloqueado por un rebote o una queja. Puedes quitar el bloqueo en Correos → Salud y métricas.';
    if (log) await logEmailSend({ template_key: key, recipient: to, subject: '(bloqueado)', kind, status: 'skipped', detail }).catch(() => false);
    return { ok: false, skipped: true, blocked: true, detail, subject: '' };
  }
  const resolved = template ?? (await loadEmailTemplate(key)).template;
  const message = renderEmail(resolved, { ...data, site_url: siteUrl(env) });
  const secret = await getSecret('resend').catch(() => null);
  if (!secret) {
    const result: TemplatedSendResult = { ok: false, skipped: true, detail: 'Falta la clave de Resend (Panel → APIs): no se envía.', subject: message.subject };
    if (log) await logEmailSend({ template_key: key, recipient: to, subject: message.subject, kind, status: 'skipped', detail: result.detail }).catch(() => false);
    return result;
  }
  const sent = await sendWithResend(env, secret, to, message, fetchImpl);
  if (log) await logEmailSend({ template_key: key, recipient: to, subject: message.subject, kind, status: sent.ok ? 'sent' : 'failed', detail: sent.detail, provider_id: sent.id }).catch(() => false);
  return { ...sent, subject: message.subject };
}

// Lo que sale por el correo de Supabase también se anota: si no, el panel diría que esa alumna nunca recibió nada.
const logSupabaseSend = (key: EmailKey, email: string) =>
  logEmailSend({ template_key: key, recipient: email, subject: 'Enlace de acceso', kind: 'send', status: 'sent', detail: 'Enviado con el correo propio de Supabase.' }).catch(() => false);

export type AccessSendResult = { ok: boolean; via: 'resend' | 'supabase' | 'none'; detail: string };

/**
 * Enlace para crear o recuperar la contraseña. Primero se asegura que el usuario de Auth exista (la lista
 * `students` es la que autoriza el alta), después se firma el enlace con Supabase Auth y se envía con la
 * plantilla editable por Resend. Sin clave de Resend se cae al correo propio de Supabase para no dejar a
 * nadie fuera; el resultado declara por dónde salió.
 */
export async function sendStudentAccessEmail({
  email, purpose, redirectTo, env = process.env, fetchImpl = fetch,
}: { email: string; purpose: 'access' | 'recovery'; redirectTo: string; env?: Env; fetchImpl?: typeof fetch }): Promise<AccessSendResult> {
  if (await isEmailSuppressed(email)) {
    return { ok: false, via: 'none', detail: 'Este correo está bloqueado por un rebote o una queja. Quita el bloqueo en Correos → Salud y métricas para volver a enviarle.' };
  }
  const ensured = await ensureAuthUser(email).catch(() => false);
  if (!ensured) return { ok: false, via: 'none', detail: 'No se pudo preparar el usuario de Auth.' };
  const key: EmailKey = purpose === 'access' ? 'access' : 'recovery';
  const link = await generateRecoveryLink(email, redirectTo).catch(() => null);
  const secret = await getSecret('resend').catch(() => null);
  if (link && secret) {
    const out = await sendTemplatedEmail({ key, to: email, data: { email, action_url: link }, env, fetchImpl });
    if (out.ok) return { ok: true, via: 'resend', detail: out.detail };
    // Si Resend rechaza el envío (clave caducada, dominio sin verificar…), la alumna no se queda sin enlace:
    // se intenta el correo propio de Supabase y se declara por dónde salió.
    const fallback = await sendRecovery(email, redirectTo).catch(() => false);
    if (fallback) await logSupabaseSend(key, email);
    return fallback
      ? { ok: true, via: 'supabase', detail: `Resend falló (${out.detail}); enviado con el correo propio de Supabase.` }
      : { ok: false, via: 'none', detail: out.detail };
  }
  const sent = await sendRecovery(email, redirectTo).catch(() => false);
  if (sent) {
    await logSupabaseSend(key, email);
    return {
      ok: true, via: 'supabase',
      detail: link ? 'Enviado con el correo propio de Supabase (sin clave de Resend).' : 'Enviado con el correo propio de Supabase (no se pudo generar el enlace propio).',
    };
  }
  return { ok: false, via: 'none', detail: link ? 'No se pudo enviar el correo.' : 'No se pudo generar el enlace ni usar el correo de Supabase.' };
}

/** Bienvenida de la primera entrada. Si no hay clave de Resend no se envía y no rompe el login. */
export async function sendWelcomeEmail(email: string, env: Env = process.env, fetchImpl: typeof fetch = fetch): Promise<{ ok: boolean; skipped?: boolean; detail: string }> {
  if (!(await isFlowEnabled('welcome'))) return { ok: false, skipped: true, detail: 'Bienvenida desactivada en Correos → Flujos y recordatorios.' };
  const secret = await getSecret('resend').catch(() => null);
  if (!secret) return { ok: false, skipped: true, detail: 'Sin clave de Resend: no se envía la bienvenida.' };
  const out = await sendTemplatedEmail({ key: 'welcome', to: email, data: { email, portal_url: `${siteUrl(env)}/alumna` }, env, fetchImpl });
  return out.ok ? { ok: true, detail: out.detail } : { ok: false, detail: out.detail };
}

export async function offerEmailTemplate(): Promise<EmailTemplate> {
  return (await loadEmailTemplate('offers')).template;
}

export function renderOfferEmail(template: EmailTemplate, input: { offers: OfferEmailInput[]; unsubscribeUrl: string; env?: Env }): RenderedEmail {
  return renderEmail(template, offerEmailData(input.offers, input.unsubscribeUrl, siteUrl(input.env ?? process.env)));
}
