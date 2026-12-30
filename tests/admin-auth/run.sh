#!/usr/bin/env bash
# Prueba del acceso al panel: arranca la app (next start) con Supabase y motor simulados y lanza flow.mjs.
# Requiere `npm run build` previo. Uso: bash tests/admin-auth/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
export NODE_NO_WARNINGS=1
# Antes de arrancar nada: ninguna prueba puede llamar a una ruta o fichero que no esté en el repositorio (y el chequeo se prueba a sí mismo).
node tests/orphan-refs.selftest.mjs
node tests/orphan-refs.mjs
# Comprobación en seco de la retirada masiva: cuenta motivos y se aborta si el motor no simula.
node tests/withdraw-preview.mjs
export PORT=3199
SUPABASE_URL=http://127.0.0.1:8791 SUPABASE_PUBLISHABLE_KEY=anon-key SUPABASE_SERVICE_ROLE_KEY=service-key \
CAREER_ENGINE_URL=http://127.0.0.1:8792 CAREER_ADMIN_TOKEN=engine-token ADMIN_PUBLIC_URL=https://app.test.dev \
URL_GUARD_TEST_ALLOW=127.0.0.1:8792 STUDENT_ALERTS_ENABLED=1 ALERTS_SECRET=alerts-secret-0123456789abcdef RESEND_WEBHOOK_SECRET=whsec_MDEyMzQ1Njc4OWFiY2RlZmdoaWprbA== STUDENT_AUTH_CACHE_MS=0 APIFY_MONTHLY_BUDGET_USD=5 INGEST_TOKEN=ingest-token-0123456789abcdef0123 CRON_SECRET=cron-secret-0123456789 INFOJOBS_API_BASE=http://127.0.0.1:8791 ADZUNA_API_BASE=http://127.0.0.1:8791 JOOBLE_API_BASE=http://127.0.0.1:8791 APIFY_API_BASE=http://127.0.0.1:8791 SERPAPI_API_BASE=http://127.0.0.1:8791 BRIGHTDATA_API_BASE=http://127.0.0.1:8791 BRIGHTDATA_PROBE_WAITS_MS=300,300 SERPAPI_JOBS_MAX_DORKS=0 COMPANY_PAGES_MAX=0 COMPANY_REVIEW_FIXTURE="$PWD/tests/fixtures/bastida-careers.html" GROQ_API_BASE=http://127.0.0.1:8791 OPENAI_API_BASE=http://127.0.0.1:8791 RESEND_API_BASE=http://127.0.0.1:8791 \
  npx --no-install next start apps/web --hostname 127.0.0.1 --port "$PORT" > /tmp/admin-auth-next.log 2>&1 &
NEXT_PID=$!
trap 'kill $NEXT_PID 2>/dev/null || true' EXIT
for _ in $(seq 1 40); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.5; done
BASE="http://127.0.0.1:$PORT" node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/flow.mjs
# Motor en pausa por cuota (429 + texto plano, como responde la plataforma de verdad) o caído (500): la
# causa tiene que llegar en JSON al panel y a la alumna, sin ceros falsos ni mensajes que culpen a quien usa la app.
BASE="http://127.0.0.1:$PORT" node tests/admin-auth/enginepause.mjs
# Aviso del motor: un aviso por estado, al propietario y por correo solo si hay clave de Resend; sin
# historial (migración sin aplicar) se declara y no se envía nada en vez de repetirlo en cada comprobación.
BASE="http://127.0.0.1:$PORT" node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/enginealert.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/parity.mjs
node --experimental-strip-types tests/admin-auth/csv.mjs
node --experimental-strip-types tests/admin-auth/salary.mjs
# Títulos y compensaciones de presentación: español legible, sin mayúsculas gritadas ni volcados.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/offertext.mjs
# Comisión, OTE y ticket medio por reglas fijas, con la frase literal del anuncio.
node --experimental-strip-types tests/admin-auth/offerpay.mjs
# «Probar ruta» recoge de verdad: qué cuenta como recogida y cuántas vías se prueban.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/probecascade.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/score.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/aireview.mjs
# Guardián SSRF sin APIs de Node: allowlist medida, IP literales y redirecciones revalidadas salto a salto.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/urlguard.mjs
# Ningún host se compara por subcadena (`includes`/`startsWith`): el fallo de CodeQL no vuelve.
node tests/admin-auth/urlsubstring.mjs
# Cualificación automática: lo claro se aprueba y lo dudoso ACABA en la cola humana (no en borrador).
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/autoreview.mjs
# Auditoría del catálogo (SOLO LECTURA): lo ya aprobado que la regla retiraría, con su motivo y sin escribir nada.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/ruleaudit.mjs
# Reproceso de ofertas guardadas: recalcula mercado/idioma/score en seco o aplicado, sin tocar el estado editorial.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/reprocess.mjs
# Botón de Fuentes: reproceso en seco y aplicado por lotes con el cursor, nunca con estado editorial.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/reprocess-run.mjs
# Diccionario único de estados y dueños de cada cifra: ninguna pantalla re-evalúa la definición.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/offerstates.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/metrics.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/funnel.mjs
# Resumen y Resultados por fuente: periodos, filtros, reparto y lectura sin datos personales.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/insights.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/studentjourney.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/sourceboard.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/searchboard.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/faults.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/access.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/rules.mjs
# Bandeja: con cuántas alumnas encaja cada duda, qué cumple y cuáles no vería nadie aunque se aprueben.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/inbox.mjs
# Probar ofertas: lo que vería un perfil de prueba y por qué no ve el resto, con las reglas de la app de alumnas.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/preview.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apiboard.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voiceboard.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/emailboard.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/companyboard.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/loginlimit.mjs
# Cifras por fuente: las cuenta la base (count=exact), sin traer la tabla ni cortarse en 5.000.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/sources.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/agreement.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/reviewfase3.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/hardening.mjs
# Revisión fase 1: timeout y tope del enlace de revisión, origen en voz, recuperación de admin limitada y linkStudent por organización.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/reviewfase1.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/ingest.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/tiers_b2b.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/application.mjs
# Marcar como aplicada una oferta desde la vista de alumna: crea o pasa a enviada sin duplicar.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/applications-mark.mjs
# Candidaturas por páginas: PostgREST corta en 1.000 filas y el recuento salía corto sin decirlo.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/applications-paging.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/matching.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/cronbudget.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apistep.mjs
# InfoJobs oficial: paginar y filtrar (provincia, categoría, antigüedad, teletrabajo) y pedir ficha solo a lo que puntúa alto.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/infojobs.mjs
# Adzuna y Jooble: campos de la documentación vigente y una respuesta cambiada se declara, no se lee como 0.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/api-shapes.mjs
# Formación importable: plantilla CSV, validación estricta, dry-run y frase diaria determinista.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/training-curriculum.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/training-quiz.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/training.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/activity.mjs
node --experimental-strip-types tests/admin-auth/voiceecho.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/dashboard.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/studentmetrics.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/retention.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/googlejobs.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/rapidapi.mjs
# Páginas de empleo de empresas en el cron: cascada directa → navegador propio → de pago, extractor de enlaces y Fetch API.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/companypages.mjs
# Muestra por fuente: 1.000 ofertas recogidas antes de juzgar una fuente de pago; un hueco no es un cero.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/sourcesample.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/sourcetargets.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/sourcecontrol.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/enginesources.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/sourcehealth.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/spendfloor.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/closerpriority.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/spendpace.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/employer.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/alerts.mjs
# Plantillas de correo editables: motor puro, variables, validación, valores por defecto y datos de ejemplo.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/email-templates.mjs
# Bloques visuales, salud de correo, webhook firmado y recordatorios con baja.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/email-flows.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apifyerror.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/commandcenter.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/runoutcome.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/freelance.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/descriptionenrich.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/modelkey.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/sourcekinds.mjs
# Rutas por fuente: orden por coste, contrato de Bright Data, extractor y cascada sin gastar sin clave/tope.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/source-routes.mjs
# Cliente de Bright Data: contrato, Unlocker, reintento único en 5xx, errores y tope, sin red ni clave.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/brightdata.mjs
# Buscadores de repuesto de Apify: validación desde la tienda, cascada con añadidos y retirada de los caídos.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apify-store.mjs
# Waterfall: objetivo de ofertas cualificadas con origen declarado, hueco del día y plan por etapas.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/waterfall.mjs
# Tope mensual: todas las ejecuciones desde el día 1, paginadas; nunca las últimas 200.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/spend-window.mjs
# Tope por organización: `monthly_usd` de provider_budget manda y el entorno queda como respaldo declarado.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/provider-budget-org.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/fallback.mjs
# Workana como portal de Apify: plantilla propia, sin país ISO roto y presupuesto que no es salario.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/workana.mjs
# Búsquedas de LinkedIn y Workana: rotación diaria de términos canónicos y plantilla por buscador.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apify-queries.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/autotune.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/autotune-cron.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/company-discovery.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/autotune-view.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/searchbank.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/searchrules.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apify-memory.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apifyparallel.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/mission.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/platformhealth.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/sourceincidents.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/derivedfields.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/tavily.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/brightdatafeeds.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apify-inputs.mjs
# Cascada de Upwork: la receta que arranca de verdad y su repuesto llevan el filtro de España + LatAm.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apify-upwork-cascade.mjs
# Sonda de páginas de empleo: filtros de URL y lista semilla del motor (la lectura real va aparte).
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/probe-company-pages.mjs
# Panel: los conectores del motor se cruzan con el catálogo por portal (Himalayas no es «fuera del cloud»).
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/families.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/roleui.mjs
# Aviso en la tarjeta de la alumna: `caution` viaja de Supabase a la búsqueda, al modo degradado y a las
# recomendaciones sin que ninguna fusión lo recorte.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/caution.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/surface.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/market.mjs
# El motor retira en bloque lo que descarta (no lo deja en la cola humana): prueba de conducta con D1 simulado.
# Arnés de auditoría del vocabulario (scripts/vocabulary-audit.mjs): solo lee y cuenta bien.
node --experimental-strip-types tests/engine/bucket.mjs
# Informe de rol: la elegibilidad se mide con la vista real (studentSurface); el AE no es «familia_extra».
node --experimental-strip-types tests/engine/role-audit.mjs
node --experimental-strip-types tests/engine/discards.mjs
node --experimental-strip-types tests/vocabulary-audit.mjs
# Asistente de la academia: índice íntegro, respuestas con fuentes reales y sin inventar fuera del método.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/academy-assistant.mjs
# Recuperación medida con 60 preguntas reales de alumna: sección y lección esperadas, sin llamar al modelo.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/academy-retrieval.mjs
# «¿Dónde se enseña esto?»: el mapa del Classroom (12 módulos, 130 lecciones, 64 temas) sin modelo ni red.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/classroom-search.mjs
node --experimental-strip-types tests/engine/activate.mjs
# openradar: API pública sin clave con vacantes y encargos; campos del OpenAPI y sin inventar salario.
node --experimental-strip-types tests/engine/openradar.mjs
# Workable: bolsa pública del ATS con búsqueda global, país por país y sin clave (verificada 2026-11-20).
node --experimental-strip-types tests/engine/workable.mjs
# SmartRecruiters: búsqueda global sin clave + detalle público, con presupuesto de detalles declarado.
node --experimental-strip-types tests/engine/smartrecruiters.mjs
# Búsquedas de closer del motor: vocabulario en español, rotación por día y extractores con `q`.
node --experimental-strip-types tests/engine/terms.mjs
# Cuota de escritura de la plataforma (100.000 filas/mes): el motor se para antes de que la pausa deje el sitio sin servir.
node --experimental-strip-types tests/engine/writebudget.mjs
# Cuota configurable por entorno: el techo sube con el plan (variables), no con un despliegue de código.
node --experimental-strip-types tests/engine/quota-config.mjs
# Exportación para mover la base a otra cuenta: solo ADMIN_TOKEN, sin write_ledger y sin gastar cuota.
node --experimental-strip-types tests/engine/export.mjs
# Presupuesto de subrequests por plan: con el techo de pago caben las 16 fuentes en UNA pasada (antes, 9).
node --experimental-strip-types tests/engine/subrequests.mjs
# Catálogo del panel vs motor: ninguna entrada puede pedir configuración para un portal que el motor ya recoge.
node --experimental-strip-types tests/engine/catalog.mjs
# Forma de escritura del catálogo (índices incluidos): coste medido por candidato, índices de lectura intactos y migración reanudable.
node --experimental-strip-types tests/engine/writeshape.mjs
# Paso crudo → catálogo por fila: cada fila toma un camino y el resto (`pendiente`) se declara.
node --experimental-strip-types tests/engine/ingeststep.mjs
# /api/status publica ese desglose por fuente, y `null` en la que no corrió (nunca ceros inventados).
node --experimental-strip-types tests/engine/status.mjs
# Contador del rescate de idioma por fuente y por RUN en /api/funnel y /api/status (hueco = null, no 0).
node --experimental-strip-types tests/engine/funnelidioma.mjs
# Embudo caído: responde con causa, cachea la medición buena 120 s, reintenta cada lectura y sirve la última buena (borde o aislado).
node --experimental-strip-types tests/engine/funnelcaido.mjs
# Coste en D1 del embudo: pool de 800 por índice y payload compacto, recuento por fuente sin joins, fuente escrita y relleno único.
node --experimental-strip-types tests/engine/funnelcost.mjs
# Panel de fuentes: la celda del rescate de idioma dice «—» con su causa cuando no hay medida.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/idiomacounter.mjs
# Titular del Resumen: cuenta con la misma definición que la vista de alumna (sin perfiles extra, con bilingües).
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/studentquery.mjs
# Idioma con título y cuerpo por separado: «título ES + cuerpo EN» entra como español y se cuenta.
node --experimental-strip-types tests/engine/language.mjs
# Rol por título o cuerpo: solo se descarta cuando ninguno lo menciona, y se declara dónde se vio.
node --experimental-strip-types tests/engine/rolematch.mjs
# Lease y latido del run: uno colgado se recupera como truncated con su fase, y el embudo no pinta ceros.
node --experimental-strip-types tests/engine/runlease.mjs
# Code review fase 4: claim atómico de /api/collect, coste con reintentos, JobToday ciudades honesto, filtro de rol y fechas seguras.
node --experimental-strip-types tests/engine/reviewfase4.mjs
# Una sola regla de idioma: la recuperación de retiradas también recibe el título, y la etiqueta de una fila rescatada no dice «inglés».
node --experimental-strip-types tests/engine/langrecover.mjs
node --experimental-strip-types tests/engine/latam.mjs
# Filtros separados de la vista de alumna: modalidad (incluida presencial) y prospección declarada.
node --experimental-strip-types tests/engine/filters.mjs
node --experimental-strip-types tests/engine/location.mjs
node --experimental-strip-types tests/engine/roles.mjs
node --experimental-strip-types tests/engine/activationquota.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/offerrisk.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/offertags.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voice.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voicequota.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voiceusage.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voicecascade.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voiceworker.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voicesettings.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voicesession.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voiceagent.mjs
# Datos para aplicar, de uno en uno.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/applykit.mjs
# Estrellas y paso siguiente tras practicar.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/practicestars.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/retrymoment.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/callreview.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/trainingprogress.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/savedoffers.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/voicesessions.mjs
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/practice.mjs
# Umbral de cierre de la sala: el guion con cierre cierra en todas las situaciones y el que no cierra, en ninguna.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/practice-umbral.mjs
# Criterios de las skills: pesos por fase, BANT con evidencia y una sola corrección prioritaria.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/practice-rubrics.mjs
# Salón del éxito: las trece alumnas, cada vídeo con su id y ninguna tarjeta sin aprendizaje ni mensaje.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/successstories.mjs
# Panel → persistencia local (SQLite temporal) → nota: el peso guardado manda en el feedback.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/practice-persistence.mjs
# Formulario de cualificación: ocho preguntas, una respuesta de autoridad por pregunta y presentación revisada sin IA.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/qualification.mjs
# Práctica de una candidatura: solo el anuncio y la parte profesional del formulario viajan al modelo.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/practicecontext.mjs
# «Tu siguiente práctica»: elección determinista (eje flojo, categoría menos practicada, días sin practicar).
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/nextpractice.mjs
# Retos asignados: escenario, nota mínima, plazo y nota del coach; el estado sale de student_activity.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/challenges.mjs
# Topes de la sala: la IP del limitador no puede salir de una cabecera que elija el cliente.
node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/practicebudget.mjs
node tests/secrets.mjs
node tests/admin-auth/gate.mjs
node spikes/voice/tests/voice.mjs
BASE="http://127.0.0.1:$PORT" node tests/admin-auth/ui.mjs
# Interactivo: «Probar ruta» (Bright Data simulado) y «Revisar ahora» (fixture JSON-LD) de punta a punta.
BASE="http://127.0.0.1:$PORT" node tests/admin-auth/interactive.mjs
# Llamada de práctica completa con ElevenLabs simulado en el navegador.
BASE="http://127.0.0.1:$PORT" node tests/admin-auth/voicecall.mjs
