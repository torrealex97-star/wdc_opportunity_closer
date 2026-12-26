# Fuentes externas: puesta en marcha

Qué hace cada pieza y qué tiene que hacer el operador. Contexto y riesgos: [ADR-011](decisions/ADR-011-external-sources-tos.md).

## 0. Automejora: quién decide qué se busca (2026-12-26)
Dos pasadas al día (04:13 y 15:13 UTC). No sube ningún tope: ordena, reparte y espacia dentro de los que puso el propietario.
- **Medida única**: ofertas aprobadas de closer, setter, cold caller y SDR por dólar gastado, en 30 días. Con poco gasto se acerca a la media.
- **Términos**: tres de cada cuatro búsquedas para lo que trae aprobadas; una para probar algo nuevo. Lo que no trae nada descansa 14 días.
- **Ritmo**: dos al día lo que rinde 1,5 veces la media; una prueba cada 14 días lo que no rinde. Nada se apaga para siempre.
- **Vuelta atrás**: un cambio por portal a la vez. Con 4 búsquedas y 0,05 US$ después, si da menos del 60 % de lo de antes, se recupera lo anterior y se fija 14 días.
- **Semanal**: un solo buscador nuevo a prueba, en el portal que peor rinde, con tope de 0,50 US$ por búsqueda.
- **Barrido por países** (`lib/sweep.ts`): Indeed y LinkedIn de valig, 11 países hispanos cada uno, hasta 24 búsquedas por pasada y **0,15 US$ al día como máximo**. Solo si el portal está encendido y sin pausar. Cada búsqueda lleva su tope duro en Apify.
- **JSearch**: hasta 6 búsquedas al día repartiendo 180 de las 200 gratuitas del mes.
- **Prioridad del propietario** (`PORTAL_PRIORITY`: InfoJobs primero, Elempleo último): sigue mandando sobre la medida.
- **Dónde queda**: una fila por decisión en `external_ingest_runs`, fuente `autotune`, con su texto en `log`. Si deja de correr 4 días, el plan caduca y vuelve el reparto de siempre.
- **Filtros en origen añadidos**: fecha en Trabajos.com (10 días), Computrabajo (7-10) y Upwork (10); fecha, país y título en Indeed y LinkedIn.


### 0.b Mantenimiento que la app hace sola (2026-12-26, orden del propietario)
- **Levantar lo que se rompe:** `autorreparacion.yml`. Una recogida o un vigilante en rojo se repite a los 15 y a los 30 min; si el que falla solo mide (vigilante, revisión, ciclo), antes se pide una pasada nueva al motor. Tras dos intentos se queda en rojo a propósito. El vigilante del motor pasa cuatro veces al día.
- **Portales de Apify con reloj propio:** `/api/cron/apify`, llamado desde `autotune.yml` después de decidir. En la recogida general les quedaban 9 s y muchas pasadas acababan sin arrancar ninguno. Mismas puertas de gasto; el hueco o el gasto ilegibles significan no lanzar.
- **Portales de empresa nuevos, gratis:** el colector de tableros pide a `/api/ingest/empresas` las empresas con ofertas aprobadas en 60 días y comprueba si tienen portal propio en Greenhouse, Ashby, Lever, Recruitee, Teamtailor o SmartRecruiters: cada empresa una vez por semana. El portal que da una oferta pasa a leerse a diario porque la propia oferta lo recuerda (`raw.ats`, `raw.board`): no hay lista que mantener. Que una empresa no tenga portal no es un fallo.
- **Solo lo que se busca:** Workable y los tableros ya no envían ofertas de más de 10 días (el panel las retiraba por caducadas: 243 de 298 en Workable).
- **Workable, descripción:** el feed pasó a dar enlaces cortos sin la cuenta (`/j/<CÓDIGO>`) y ninguna oferta la recibía (0 de 285 el 25-dic). Ahora se sigue la redirección. Lo que esperaba a una persona solo por no tener descripción vuelve a revisión cuando la consigue.
- **Milanuncios, solo empleo:** el buscador de repuesto buscaba en toda la web y «setter» también es una raza de perro: el 26-dic se pagaron 0,15 US$ por 100 anuncios con cachorros, libros y cuchillos. Ahora se le pide la categoría de empleo, y la revisión retira cualquier anuncio de Milanuncios de otra categoría, también los de «cursos» (academias que venden formación de closer como si fuera empleo). **Antes de estrenar un buscador hay que mirar si su esquema tiene categoría.**
- **Cursos disfrazados de empleo: nunca (orden del propietario, 2026-12-26).** Una academia que ofrece «formarte como setter y closer» no es una oferta. La regla `vende_formacion` los retira de cualquier fuente y tiene que cumplir dos señales (te ofrece formarte en el puesto **y** detrás hay un curso), porque muchas academias sí contratan closers para vender matrículas y esas ofertas valen.
- **La revisión va detrás de la búsqueda:** GitHub se salta parte de los horarios programados (de 3 recogidas al día salían 2) y el 26-dic 330 ofertas esperaron 4 h sin revisar; al lanzarla a mano se aprobaron 61. `web-collect.yml` corre ahora detrás de cada «Automejora» y además lo intenta cada 2 h, pero solo recoge si hace 5 h o más de la última recogida real. «Automejora» tiene tres intentos al día. **No hay que fiarse de que un horario de GitHub salga a su hora.**
- **Dónde se ve:** Búsqueda automática → «Lo que la app mejora sola» (`lib/autotuneView.ts`), sin nombres técnicos.
- **Sin automatizar:** contratar o probar buscadores de pago que no estén ya en el catálogo. Cada uno pide sus propios campos; lanzarlo a ciegas gasta sin filtro de fecha, idioma ni puesto. Cada semana se prueba uno de los del catálogo aún sin estrenar.

## 1. APIs oficiales (InfoJobs, Adzuna, Jooble)
Se recogen solas cada día a las 06:00 UTC y desde el botón «Recoger APIs ahora» (Panel → Fuentes externas).
1. **InfoJobs**: cuenta de desarrollador en developer.infojobs.net → crear aplicación → `client_id` y `client_secret`. En Panel → APIs pega `client_id:client_secret`.
2. **Adzuna**: developer.adzuna.com → `app_id` y `app_key`. Pega `app_id:app_key`. (No se ha podido comprobar desde el entorno de desarrollo que Adzuna cubra España: si «Probar» o la recogida devuelven error, es esto.)
3. **Jooble**: es.jooble.org/api/about → clave. **Cada dominio de país emite su propia clave**: la de jooble.org solo devuelve ofertas de EE. UU., así que para España hay que registrarse en es.jooble.org. El plan gratuito son **500 peticiones por clave en total** (no al mes): cada pasada de recogida gasta 7.
4. Pulsa «Probar» en cada una (no gasta crédito) y luego «Recoger APIs ahora».

## 1 bis. Google Jobs (Bright Data → JSearch → SerpApi), la fuente que trae closers de España y de LatAm sin clave nueva
Google Jobs indexa InfoJobs, LinkedIn, Computrabajo, Bumerán, OCCMundial y portales, así que es la vía para acercarse al inventario real de closer mientras no haya más claves conectadas.
1. Las claves de Panel → APIs se usan solas y por coste: Bright Data (0,0015 USD, si tiene zona SERP), JSearch (0,0025 USD) y SerpApi (0,025 USD) como respaldos. Sin ninguna de las tres no hay recogida.
2. El cron recoge **7 dorks** con su país (`gl`) y en español (`hl`): **4 de España** (`closer de ventas España`, `closer high ticket España`, `setter closer España`, `closer remoto España`) y **3 de LatAm** (`closer de ventas remoto` en México, `closer high ticket` en Colombia, `closer de ventas` en Argentina). Una búsqueda cada uno y **sin paginar** (una segunda página se cobra aparte). Hay 3 dorks más definidos que solo corren si se sube el tope.
3. **Coste**: cada dork cuesta 0,0015 USD con Bright Data, 0,0025 con JSearch y 0,025 con SerpApi. Con las tres claves la pasada son 7 × 0,0015 = **0,0105 USD** y SerpApi no se toca; si Bright Data falla, 7 × 0,0025 = **0,0175 USD** por JSearch, y solo si tampoco hay JSearch llega a **0,175 USD/día** por SerpApi. Cada proveedor se para en su tope (`provider_budget`; el entorno con `BRIGHTDATA_MONTHLY_USD`, `JSEARCH_MONTHLY_USD` o `SERPAPI_MONTHLY_USD`): lo que no cabe baja al siguiente escalón y, si no queda ninguno, se declara `skipped_budget`. `SERPAPI_JOBS_MAX_DORKS` fija cuántos dorks se lanzan (7 por defecto, 0 apaga, máximo 10); conserva el nombre viejo aunque ya no sea solo de SerpApi.
4. Sin tiempo en el cron se corta y lo declara (`truncated`); lo ya recogido se guarda y la siguiente pasada continúa.
5. La fuente se pausa como cualquier otra desde Fuentes externas (código `google-jobs`).
6. **Misma cascada en el panel**: «Probar ruta» y la recogida manual (`/api/admin/external`) usan Bright Data → JSearch → SerpApi con los mismos topes; sin clave o sin tope legible no se lanza JSearch.
7. **Un 429 de JSearch no se reintenta**: se devuelve la reserva (no se factura), ese dork baja a SerpApi si queda tope, JSearch se retira para el resto de la pasada y la nota de la ejecución cuenta cuántos hubo (`N búsqueda(s) de JSearch con 429`). Un fallo sin respuesta se anota como peor caso, porque la petición pudo salir y cobrarse.

## 1 ter. Respaldo por portal: si su API oficial falta, se busca en Google acotado a ese portal
Cuando un portal del SOP no tiene API oficial conectada (sin clave, clave rechazada o caída) se busca su inventario con Google + SerpApi (`site:<portal>`), en su país y en español. Así no queda un mercado sin ofertas porque falte una clave: **la API oficial manda y SerpApi solo cubre el hueco**.
1. **Qué portales** ([serpapiFallback.ts](../apps/web/lib/serpapiFallback.ts)): Computrabajo (`co`), OCCMundial (`mx`), Bumerán (`ar`), BeBee (`es`), e InfoJobs, Indeed, LinkedIn, Adzuna y Jooble. Cada uno tiene su patrón de enlace de oferta: una ficha orgánica que no apunte al anuncio del portal se descarta.
2. **Orden y ahorro**: primero los portales cuya API falta; después los que no tienen ninguna otra vía (LatAm y agregadores); y solo al final los que ya tienen API, y únicamente si esa fuente **no trajo nada en 24 h**. Un portal que ya trajo ofertas ayer no se vuelve a pagar hoy. Una fuente **pausada** no cuenta como ausente ni se busca.
3. **Tope**: `SERPAPI_FALLBACK_MAX_SEARCHES` (4 por defecto, 0 lo apaga, máximo 9). Además se detiene solo cuando el día ya cumplió `DAILY_TARGET_OFFERS` (60 por defecto) o cuando cada búsqueda aportaría más de lo que falta.
4. **Coste**: 0,025 USD por búsqueda → **≤0,1 USD/día** con el tope por defecto, dentro de las mismas 250 búsquedas/mes del plan gratuito que usa Google Jobs (7 + 4 = 11 al día como mucho; el tope diario de ofertas y la regla de 24 h lo bajan en la práctica).
5. **Datos**: de una ficha de Google solo se toman título, enlace y el resumen publicado. **Empresa, ubicación y salario no se inventan**: quedan como «no indicado» salvo que el texto los mencione con una cifra literal. Entra como borrador, como todo lo demás.
6. **Visibilidad**: el panel lo declara en cada recogida (`Computrabajo: 6 guardadas · 1 búsqueda (~0,025 USD)`) y un corte por tiempo se anota como `truncated`.

## 1 quater. Búsquedas gratuitas de closer en el motor cloud (sin clave ni coste)
El motor (`sites/engine/worker.js`, Sites) busca por término en las fuentes gratuitas que ya funcionan: **FreeHire España**, **FreeHire LATAM** y **Himalayas**.
1. **Vocabulario** (`CLOSER_TERMS`, 20 términos): `closer`, `closer remoto`, `remote closer`, `closer de ventas`, `sales closer`, `cierre comercial`, `cierre de ventas`, `cierre de negocios`, `cerrador de ventas`, `high ticket`, `inside sales`, `setter`, `agendador`, `comercial remoto`, `asesor comercial remoto`, `agente comercial remoto`, `ejecutivo comercial remoto`, `ventas remotas`, `closing sales`, `televentas remoto`.
2. **Rotación y presupuesto**: cada pasada usa 6 términos en FreeHire ES, 5 en FreeHire LATAM y 4 en Himalayas (1 petición por término), así el vocabulario completo se recorre en 4–5 días. El techo de subrequests lo comparten los `fetch` y el gasto D1 del propio run, así que la pasada reserva un colchón para D1 (**16 `fetch` por invocación**, medido el 2026-10-26 tras ver morir la invocación con 25). Lo que no cabe se **aplaza declarándolo** y **la pasada siguiente abre por lo aplazado o caído**: no se pierde, se reparte.
3. **Filtro de rol en el origen**: un candidato se ingiere solo si su familia (la misma que calcula el motor) es closer, setter, cold caller o sdr. Se descarta antes de escribir: cada candidato cuesta 6 escrituras de D1 (raw, posting, job, catálogo, oportunidad y versión) y el ruido (dependientes de tienda, ingeniería, becarios) nunca podría salir a la alumna. **La familia AE no entra por aquí**: ya llega por el barrido por categoría de FreeHire, que medía 278 candidatos por pasada, 851 en catálogo, 19 elegibles y 0 closers.
4. **Honestidad de las cifras**: el estado de cada fuente en `/api/status` publica `fetched` y `filtered`; lo descartado no se disfraza de vacío.
5. **Coste**: 0. La cuota que sí se gasta es la mensual de escrituras de D1 del motor; el filtro es lo que la mantiene bajo control.
6. **Qué trajo el primer día** (medido en producción el 2026-10-26): `himalayas-closer` **18 ofertas** (2 closers, 13 setters, 3 SDR) y 29 descartadas en el origen; `freehire-latam-closer`, 55 y 246. Con el vocabulario completo, Himalayas da **42 ofertas y 26 closers**. Ojo: están **en inglés**, así que en la vista por defecto de la alumna no aparecen; sí con la casilla «También oportunidades bilingües». La cuota mensual de **escrituras D1** del motor es un techo real (100.000 filas al mes; medido el 2026-10-27: 100.604, sitio en pausa hasta el reinicio del día 1) y al agotarse el sitio **ni sirve ni recoge**. Desde la sesión 126 el motor lleva su propio registro (`write_ledger`) y una puerta con 15% de margen que **detiene la recogida antes** de que la plataforma pause el sitio: se deja de recoger —declarándolo en `/api/status`, campo `write_allowance`— pero el catálogo ya recogido se sigue sirviendo a la alumna. `force` no salta esa puerta (las dos pasadas forzadas del 26-oct son lo que cruzó el techo). El arreglo está en `main` y **entra en el primer despliegue posterior al reinicio de la cuota**: la plataforma rechaza las subidas mientras el sitio está en pausa.
7. **Por qué no se pagina más** (medido 2026-10-26): las búsquedas vienen ordenadas por fecha y la segunda página de 100 filas trae 0–1 candidatos de perfil y **0 closers** (la mediana de antigüedad pasa de 4 días y en varios términos ya no queda nada dentro de la ventana de 10 días). El tope de 100 por término no recorta closers: recortar la ventana de términos sí los recortaría.

## 1 quinquies. Workana (Apify, proyectos freelance de ventas)
Workana publica proyectos de ventas en España y LatAm; su contrato no es el de un portal de empleo: el importe es un **presupuesto por proyecto**, no un sueldo.
1. **Dónde está**: Panel → Búsqueda automática → «Workana». Actor principal `automation-lab/workana-freelance-projects-scraper` (desde 0,96 USD / 1.000 elementos), con dos repuestos si falla.
2. **Plantilla propia** ([apifyCatalog.ts](../apps/web/lib/apifyCatalog.ts)): `{query, locale: 'es', maxItems, maxPages}`. No se le pasa `country` —el actor espera un código ISO de dos letras y «España» rompería el filtro— y por eso el portal no usa el adaptador genérico.
3. **Primera pasada medida (2026-10-26)**: búsqueda `ventas` en español, tope 100 elementos, 5 páginas → **35 proyectos** (el actor devolvió todo lo que su buscador tenía de esa consulta), **0,0645 USD** reales, 35 guardados como borradores. Reparto: 4 closer + 3 setter + 4 ejecutivo comercial + 24 sin perfil claro (proyectos de marketing, e-commerce o desarrollo que mencionan «ventas»).
4. **Presupuesto**: tope duro de 2 USD por ejecución (0,5 en las pruebas de 10) y 10 USD al mes para todo Apify; el panel muestra el gasto antes de lanzar.
5. **Lo que no se inventa**: un presupuesto por proyecto no se guarda como salario (queda literal en `raw.budget_text`), y el país público del cliente se usa como ubicación cuando el actor lo trae.

## 2. JobSpy (Indeed, LinkedIn, Glassdoor, Google Jobs) en GitHub Actions
1. Genera un token: `openssl rand -hex 32`.
2. Vercel → proyecto → Settings → Environment Variables: `INGEST_TOKEN` = ese token (Production).
3. GitHub → repo → Settings → Secrets and variables → Actions: `INGEST_TOKEN` = el mismo token e `INGEST_URL` = `https://closer-ia-ops.vercel.app/api/ingest` (el dominio `app.womendigitalclosers.com` lo sirve el Worker `closer-web` y responde 403 a la ingesta de los workflows; Vercel Producción es donde está el token).
4. Actions → «JobSpy collect» → Run workflow (o espera a las 05:17 UTC). Las ofertas aparecen como borradores en Panel → Fuentes externas.
Los runners de GitHub a veces son bloqueados por LinkedIn/Indeed: un fallo aparece en el log del workflow y en el aviso de la entrada, y no afecta al resto.

## 3. Variables de entorno (Vercel, producción)
`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` o `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (integración de Supabase), `CAREER_ENGINE_URL`, `CAREER_ADMIN_TOKEN`, `CRON_SECRET` (autoriza el cron), `INGEST_TOKEN` (autoriza el recolector de GitHub), opcional `ADMIN_SECRETS_KEY`. Opcionales de la recogida de Google Jobs: `SERPAPI_JOBS_MAX_DORKS` (7 por defecto; 0 apaga) y `SERPAPI_FALLBACK_MAX_SEARCHES` (4 por defecto; 0 apaga el respaldo por portal), más `DAILY_TARGET_OFFERS` (60) para el objetivo diario.

## 4. Control diario
- **Pausar/reanudar** una fuente: Panel → Fuentes externas → tabla de fuentes (solo propietario). Pausada = no se recoge, no se acepta y no se muestra.
- **Vigencia**: cada día el cron revisa las aprobadas y retira las cerradas en origen. LinkedIn/Indeed suelen bloquear la comprobación («no verificable»): esas se mantienen.
- **Exportar**: botón «Exportar CSV» en Probar ofertas y en Fuentes externas.

## 5. Notas de JobSpy (revisado el código de speedyapply/JobSpy)
- El workflow instala un **commit fijado** del repositorio (`1988484`, 2026-10-14), más reciente que PyPI 1.3.0. Para actualizar, revisa los cambios y cambia el SHA en el workflow.
- El país se pasa con `country_indeed='Spain'` (aplica a Indeed y Glassdoor). El nombre de parámetro importa: la versión de GitHub falla con otro nombre y PyPI lo ignoraría y buscaría en EE. UU.
- Indeed busca también en la descripción: se usa **frase exacta** entre comillas. LinkedIn usa `location='Spain'` y descarga la descripción (una petición extra por oferta; se desactiva con la variable `LINKEDIN_FETCH_DESCRIPTION=0`).
- JobSpy informa en `attrs['errors']`/`attrs['warnings']` de qué sitio falló: el recolector lo recoge y lo envía como nota de la entrada, para distinguir «bloqueado» de «sin ofertas».
- LinkedIn limita ráfagas (429) y los runners de GitHub pueden ser bloqueados: el secreto opcional `JOBSPY_PROXIES` (proxies separados por coma) se pasa a JobSpy.
- JobSpy solo extrae salario del texto para EE. UU.; aquí se rescata la frase literal en euros con periodo o bruto/neto (`lib/salary.ts`).
- **Actor de Apify `aakash19/jobspy`** (envoltorio de pago de JobSpy, comunidad, 1 usuario mensual): no se ha integrado. Pros: proxies de Apify, sin bloqueo de IP de GitHub. Contras: coste por uso de plataforma, esquema de entrada no documentado en su ficha y un único mantenedor. Si se quiere, se conecta desde la app local (Fuentes → Apify guiado, que descubre el esquema de entrada) o se añade aquí como fuente de pago desactivada por defecto.

## 6. Apify: scraping a escala sin proxies propios (de pago por uso)
Los actores de Apify corren en la infraestructura de Apify, que ya incluye sus proxies: no hay que montar nada y no se bloquea tu IP. Es la vía para reunir miles de ofertas.
1. **Clave**: Panel → APIs → Apify (token de Apify). Pon también un **límite de gasto en Apify** (Settings → Billing); la app añade su propio tope mensual, que se guarda desde Panel → Apify → «Límite de gasto del mes» (tabla `paid_budget`, 1-5.000 USD, con quién y cuándo lo cambió). Mientras no se guarde uno, usa `APIFY_MONTHLY_BUDGET_USD` y, si tampoco existe, 10 USD por defecto; el panel dice cuál está usando.
2. **Actor**: Panel → Apify → «Añadir actor» (hay un preajuste con `aakash19/jobspy`). Sin plantilla de entrada, la app lee el esquema del actor y rellena búsqueda, ubicación (España), número de resultados, antigüedad (10 días), país y sitios. Si el actor exige campos que no conoce, pega una **plantilla** con marcadores `{{query}}`, `{{location}}`, `{{country}}`, `{{max_items}}`, `{{hours_old}}`, `{{sites}}`. Cualquier actor que devuelva ofertas sirve: el mapeo reconoce los nombres habituales de campos (título, empresa, ubicación, enlace, salario, descripción, fecha).
3. **Límites por ejecución**: máximo de elementos, memoria y tiempo. **Lanzar ahora** (propietario) o «Lanzar cada día» (cron de las 06:00 UTC, una vez al día).
4. **Resultados**: al terminar, Apify avisa por webhook (`/api/apify/webhook`, con token derivado de `CRON_SECRET`) y se recogen por lotes de 300; si no da tiempo, continúa con «Recoger resultados» o el cron. Entran como borradores puntuados en Fuentes externas; el coste real de cada ejecución se suma al gasto del mes.
5. **Presupuesto**: no se lanza nada si el gasto del mes más 1 USD de reserva supera el tope guardado en el panel (o el del entorno si aún no se ha guardado uno); si el gasto del mes no se puede leer, tampoco se lanza.
6. **Portales con buscador de repuesto (los generados salen de la auditoría; a los curados solo se les añade a mano con ficha y esquema leídos)**: `scripts/export_apify_portals.py` lee la auditoría pública de la tienda (`source_audit.json`) y el catálogo, y escribe [`apifyPortals.ts`](../apps/web/lib/apifyPortals.ts) con **27 portales y 83 buscadores** (medido el 2026-12-03 con el catálogo ejecutado en Node; este documento decía 70 el 2026-11-20). Ese mismo día se añadieron **siete repuestos al final de su cascada**, con esquema leído: `igolaizola` (InfoJobs), `bibian/spain-jobs-scraper` (Infoempleo y Trabajos.com), `oswaldocarabano` (Torre), `rastriq` (Milanuncios), `crustapi` (Skool, exige las direcciones de Fuentes) y `khadinakbar` (multi); hoy **ningún portal queda con un solo buscador**: los nueve escritos a mano (Indeed, InfoJobs, LinkedIn, Workana, Upwork, Infoempleo, SimplyHired, Jooble y el multi-portal) y 18 generados por la auditoría. Cada portal trae su primer buscador y hasta tres repuestos —LinkedIn llega a seis porque el 2026-12-03 se le añadió `valig`, igual que uno a Indeed (`valig`) y uno al multi-portal (`openclawai`, porque JobSpy no declara esquema)—. Se descartaron dos actores de la tienda por cobrar **renta mensual** y no precio por oferta (`curious_coder/indeed-scraper`, 20 USD/mes, y `bebity/linkedin-jobs-scraper`, 15 USD/mes): una cascada automática no puede abrir una suscripción sola; si uno no arranca, falla o vuelve sin ofertas, la app prueba el siguiente y lo anota en el historial. Una fuente **sin actor compatible no aparece**: su tarjeta sigue diciendo «sin proveedor verificado» y su bloqueo queda medido en `source_audit.json` (`sweep`: consultas, totales y actores descartados). Google se queda fuera a propósito: sus actores buscan por palabra clave y esta fuente son dorks de SerpApi (ADR-009). Regenerar: `.venv/bin/python scripts/export_apify_portals.py`.
7. **Ensayo en seco antes de gastar**: `scripts/apify_trial.py --portal <id>` imprime la petición exacta que haría la app (`POST /v2/acts/<actor>/runs` con `maxItems`, `memory`, `timeout` y `maxTotalChargeUsd`), la entrada ya adaptada, el precio real por arranque y por resultado del actor, el coste esperado y el tope declarado. Solo lee metadatos públicos: **no lanza nada**. Avisa si el actor no acepta palabra clave o si exige un campo que la app no sabe rellenar. Primera prueba recomendada: `--portal infoempleo` (10 ofertas, 0,0225 USD de eventos, tope 0,5 USD por ejecución).
8. **Quién cobra primero**: el tope mensual se reparte entre los portales con búsqueda diaria por **ofertas aprobadas por dólar** (`approvedPerUsd`, con las mismas fechas que el coste). La tarjeta de cada portal dice su medida y su puesto («3 aprobadas por 0,42 USD (7,14 por dólar) · 2.º en el reparto del mes») o declara que no hay recuento; sin medición va al final, nunca se le supone cero.

## 7. Filtrar miles de ofertas
En Fuentes externas los filtros (estado, perfil, fuente, España, puntuación mínima, búsqueda, orden) y la paginación se hacen **en el servidor**. Cada oferta lleva una **puntuación 0-100** (perfil por título, España explícita, sueldo publicado, comisiones, frescura, calidad del texto) y una **huella** que une el mismo anuncio llegado por varias fuentes (se anota «también en …»). «Aprobar las N mejores» aprueba los borradores que cumplen los filtros por orden de puntuación; es reversible.

## 8. Cualificación automática: solo lo dudoso llega a tu cola
1. **Reglas primero** ([autoReview.ts](../apps/web/lib/autoReview.ts), mismo camino en el cron y en el botón «Aprobar las claras»): se aprueba sola la oferta que tiene **perfil comercial**, **mercado deducido**, **texto en español o en inglés** (≥3 palabras españolas o ≥5 inglesas), **puntuación ≥ 55**, **ninguna bandera roja**, **ningún aviso crítico** (`oferta_peligrosa`) y **enlace no cerrado**. Desde la sesión 209, lo que la máquina no puede arreglar —sin perfil, sin mercado, puntuación baja o idioma no ofrecible— se **retira con su motivo** en vez de ocupar la cola humana; en esa cola quedan solo el riesgo real y la duda de mercado. Las señales **leves** (solo comisión, publicidad a su cargo, sin entrevista, contacto solo por WhatsApp, cifra alta) **no la retiran**: se publica con `cumple_reglas_con_aviso` y sus banderas guardadas, y la alumna ve un banner con lo que debe comprobar. Lo que falle cualquier otra condición se queda en borrador: esa es la cola de excepciones.
2. **Tope de 100 al día** (UTC), contado en la base (`reviewed_by='auto-reglas'`). Si no se puede leer el contador, no se aprueba nada: el tope es una garantía. La escritura lleva la guarda `editorial_status=eq.draft`, así que no pisa lo que una persona movió entretanto, y se cuenta lo que la base confirma (`return=representation`).
3. **La IA desempata solo si se enciende**: con `AI_REVIEW_MODE=live` y clave de Groq, las dudosas pasan por el revisor con umbral alto (confianza ≥ 85, puntuación ≥ 80, enlace vivo) y su cuota también descuenta de las 100. En `shadow` (por defecto) la IA solo anota y las dudosas esperan a una persona. Encenderlo es cambiar esa variable en Vercel.
4. **Motivo guardado**: cada aprobación automática guarda `auto_review` (`cumple_reglas` o `cumple_reglas_con_aviso` con `flags`), y cada descarte su motivo (`sin_perfil`, `sin_mercado`, `idioma_dudoso`, `score_bajo`, `banderas_rojas`, `oferta_peligrosa`, `enlace_cerrado`, `mercado_dudoso`, `tope_diario`), visible en el panel al filtrar por «Cola humana».
5. **Aviso en la tarjeta**: la oferta publicada con avisos se ve igual que las demás, con una banda corta («Publicada con avisos») y, en el detalle, la lista de banderas y qué comprobar antes de aplicar. El aviso se calcula también al pintar, así que una oferta aprobada a mano con señales leves lo lleva igual.

## 9. Mercado y moneda, y cómo aplicar
- **Mercado** ([market.ts](../apps/web/lib/market.ts)): manda la ubicación (gazetteer de municipios incluido). Si no dice nada útil —«Remoto» a secas no es un país—, decide el importe: **€ ⇒ España/Europa**, **$ ⇒ dólares (LatAm y EE. UU.)**. Se guarda `market` + `market_basis` y la tarjeta declara el motivo en el panel.
- **Candidatura**: `apply_url` es el enlace de candidatura que publica la fuente (SerpApi lo entrega en `apply_options`); si no existe, se usa el anuncio. `company_url` solo aparece si el texto del anuncio publica una web que **no** es un portal de empleo; no se deduce ni se completa. La tarjeta de la alumna pone «Aplicar en <dominio>» y, en el detalle, la web publicada.
- **Contacto**: se guarda `contact` (máximo 2 correos y 2 teléfonos) **solo si el anuncio lo publica**, y se muestra con la nota de que WDC no lo verifica. El texto de la descripción sigue anonimizado.

## 10. Fuentes del SOP que aún no se recogen
El panel de Fuentes externas lista, plegado, las fuentes del SOP diario de WDC con su encaje, su coste y su vía: conector activo, «añadir pegando su búsqueda» (asistente de fuentes) o manual. Solo se incluyen URL reales del documento; las que el SOP marca como «asumido» quedan fuera hasta comprobarlas. Las comunidades (Facebook, Telegram, Skool) exigen sesión personal y no se automatizan: son ritual diario de la alumna.

## 11. Revisor IA (shadow)
Variables opcionales (Vercel): `AI_REVIEW_ENABLED` (`false` apaga), `AI_REVIEW_MODE` (`live` decide; por defecto shadow), `AI_REVIEW_MODEL`, `AI_REVIEW_MAX_CALLS` (15), `AI_REVIEW_MAX_APPROVALS` (25), `AUTO_PUBLISH` (`true` publica), `JEV_API_KEY`/`JEV_API_URL` (anotación opcional). Necesita la clave de Groq en Panel → APIs. En shadow no cambia ningún estado; mira la columna «Revisor IA» y el filtro «Cola humana» en Fuentes externas. Detalle en STATUS (sesión 41).

## 12. Bright Data: Google Jobs y Web Unlocker (2026-11-21)

- **Clave:** Panel → APIs → Bright Data. Se pega **solo la API key** (la que da Bright Data); el panel lee
  las zonas activas con `GET /zone/get_active_zones` (gratis) y usa la de tipo SERP; ese resultado se guarda
  10 minutos en el proceso del panel (guardar la clave lo tira), así que una carga no repite la consulta. Si se prefiere fijarlas a
  mano: `API key:zona SERP` (y `:zona Unlocker` si se quiere leer HTML). Se guarda cifrada; el panel solo
  muestra los últimos 4 caracteres. Guardar no gasta.
- **Google Jobs:** `POST https://api.brightdata.com/request` con `Authorization: Bearer` y
  `{zone, url, format:"json"}`; la URL de Google lleva `ibp=htl%3Bjobs`. La respuesta documentada trae
  `jobs.items[]` con título, empresa, ubicación, fuente, descripción, enlace y etiquetas. Sin título o sin
  enlace, el anuncio se descarta.
- **Coste:** 1,50 USD por 1.000 peticiones correctas (0,0015 USD/búsqueda), con 5.000 créditos gratis al mes
  **compartidos** entre SERP, Web Unlocker y sus demás APIs. Con 7 dorks + 4 respaldos al día (~330/mes)
  entra en el tramo gratis.
- **Tope:** `provider_budget` por organización (versión **20261121180401**, 5 USD sembrados): cambiar
  `monthly_usd` cambia el límite sin desplegar. Si esa fila no se puede leer, el respaldo es
  `BRIGHTDATA_MONTHLY_USD` (5 USD por defecto) y el motivo se declara. Si el gasto del mes no se puede leer,
  no se lanza gasto nuevo.
- **Web Unlocker:** devuelve HTML; solo se usa donde hay extractor JSON-LD/RSS y con cortesía por dominio.
  No se usa para los 27 portales a ciegas. El resultado se atribuye a `brightdata-<portal>`
  (p. ej. `brightdata-company`) y su gasto se anota con la misma nota que SERP, así que descuenta del tope.
- **Prueba:** «Probar» en APIs valida primero la clave y la zona con la API de cuenta (gratis: un 401 es
  clave rechazada y una zona inexistente o que no es SERP se declara con su nombre) y solo después hace **una**
  búsqueda real, comprueba el tope y anota el gasto; si no puede anotarlo, falla cerrada. En este entorno no hay clave: el cliente se ha probado con `fetch` simulado y un
  fixture con la forma documentada, no con una llamada real. Hasta la primera ejecución con clave, el panel
  lo marca «documentada · sin probar».
- **Orden por fuente:** `source_settings.route_order` guarda un override de ids `fuente:proveedor`
  (`GET/PATCH /api/admin/source-routes`, solo propietario). Sin override manda el orden por coste; JobSpy
  queda siempre al final. La migración `20261121_source_route_order.sql` está aplicada (versión
  **20261121180440**); el panel ya persiste el orden y «Volver al orden por coste» lo borra.

## 13. JobSpy: última vía y solo con proxies sanos (2026-11-21)

- `scripts/jobspy_collect.py` valida `JOBSPY_PROXIES` antes de importar JobSpy: una petición por proxy,
  HTTP 200 y menos de 8 s. Solo los sanos se usan, rotados por sitio.
- Sin ningún proxy sano **no se lanza**: se declara «no se intentó» y el workflow publica qué proxy falló y
  por qué. El modo directo solo se activa con `JOBSPY_ALLOW_DIRECT=1`, asumiendo el bloqueo del runner.
- JobSpy va después de Bright Data, JSearch, SerpApi y Apify: no se gasta el runner si una vía anterior ya trajo
  ofertas. Sigue sin guardar correos ni teléfonos y todo entra como borrador.
- El workflow (`.github/workflows/jobspy-collect.yml`) mantiene las acciones fijadas por SHA y añade el
  resumen de proxies al job.
