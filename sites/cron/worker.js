// Reloj diario de la plataforma, en la cuenta propia (ADR-018).
//
// Vive aparte de la web porque el Worker que genera OpenNext solo exporta `fetch`: un cron de
// Cloudflare invoca `scheduled`, y añadirlo dentro obligaría a parchear el bundle generado en cada
// build. Este Worker no tiene lógica de negocio: llama a los crons de la web con el secreto
// compartido y deja el resultado en Observability, que es donde se mira si un día la recogida, los
// avisos o los recordatorios se cortaron o fallaron.
//
// El secreto NO va en `[vars]`: se sube con `wrangler secret put CRON_SECRET` y es el mismo que
// tiene `closer-web`, porque las rutas lo comparan con `timingSafeEqual`.
//
// Tres horarios (UTC), los mismos que tenía Vercel antes de pasar los relojes a Cloudflare:
//   - 06:00 recogida diaria y salud del motor (`/api/cron/collect`)
//   - 07:30 avisos de ofertas a alumnas (`/api/cron/alerts`, apagado por defecto)
//   - 08:00 recordatorios de inactividad (`/api/cron/reminders`, apagado por defecto)
const JOBS = {
  '0 6 * * *': { path: '/api/cron/collect', event: 'cron_collect' },
  '30 7 * * *': { path: '/api/cron/alerts', event: 'cron_alerts' },
  '0 8 * * *': { path: '/api/cron/reminders', event: 'cron_reminders' },
};

export default {
  async scheduled(controller, env, _ctx) {
    const schedule = controller?.cron ?? '';
    // Una invocación manual sin `cron` (p. ej. pruebas) mantiene el trabajo principal de recogida.
    const key = schedule || '0 6 * * *';
    const job = JOBS[key];
    if (!job) {
      console.log(JSON.stringify({ event: 'cron_unknown', cron: schedule }));
      return;
    }
    const started = Date.now();
    try {
      const response = await fetch(`${env.APP_URL}${job.path}`, {
        headers: { authorization: `Bearer ${env.CRON_SECRET}`, 'user-agent': 'closer-cron' },
        // La ruta se da 40 s de presupuesto; 120 s deja margen para el arranque en frío sin que la
        // invocación se quede colgada si la web deja de responder.
        signal: AbortSignal.timeout(120_000),
      });
      const text = await response.text();
      // `truncated` es la LISTA de pasos que se cortaron, no un booleano: buscarlo como texto
      // (`"truncated":true`) daba «sin cortes» casi siempre, que es justo lo contrario de lo que
      // este registro tiene que detectar.
      let cut = [];
      let motorTruncated = null;
      try {
        const body = JSON.parse(text);
        cut = Array.isArray(body?.truncated) ? body.truncated : [];
        motorTruncated = body?.motor ? Boolean(body.motor.truncated) : null;
      } catch { /* respuesta no JSON (p. ej. un 5xx en texto plano): queda el cuerpo y el estado */ }
      console.log(JSON.stringify({
        event: job.event,
        cron: schedule,
        status: response.status,
        ms: Date.now() - started,
        cut,
        motor_truncated: motorTruncated,
        body: text.slice(0, 800),
      }));
    } catch (error) {
      console.log(JSON.stringify({
        event: `${job.event}_failed`,
        cron: schedule,
        ms: Date.now() - started,
        error: String(error?.message ?? error),
      }));
    }
  },

  // Sin superficie pública: si alguien abre la URL, no hay nada que ver.
  async fetch() {
    return new Response('closer-cron: solo cron', { status: 404 });
  },
};
