# Registro de fuentes (memoria persistente de SOFIA)

**Desde el 30-nov las incidencias viven en Supabase (`source_incidents`) y se ven en el panel «Misión»**; este fichero guarda el ranking
y la lectura del mes. 08-dic: Apify vuelve a entregar con la clave renovada (Upwork 100 nuevas/94 de perfil/0 aprobadas por no tener descripción; Elempleo 31/1; Infoempleo 20/2); Computrabajo, Talent, InfoJobs y MilAnuncios siguen sin arrancar por los topes «intentos sin resultado» y «ritmo diario». 07-dic: «agendador de citas» fuera de Jooble (7,7 % de perfil) y enrichment de descripciones con reintentos (PR #238). 05-dic: Infoempleo con filtro de fecha (76 de 88 de perfil caducadas), términos genéricos fuera de la búsqueda de Apify (499 de 847 ofertas eran AE), candidatas nuevas Remote Rocketship / tienequehaberalgomas (0 en la base) y `valig/linkedin-jobs-scraper` con `titleInclude`. 04-dic: 9 vencidas actualizadas (Trabajos 32 aprobadas en 3 días a ~0,007 USD; Talent con detalle 78 % de perfil aprobado; LinkedIn: la búsqueda pública ignora comillas y remoto) y `torre` nueva (fuente gratuita casi ausente). 03-dic: auto-review RECOVERED (cola 1.191 → 520); Talent con causa (descripción vacía sin `includeDetails`, arreglado). 02-dic: 11 abiertas y 3 resueltas; actualizadas auto-review (sin reloj en el cron), Indeed (término genérico) y LinkedIn (primera pasada con búsqueda por país). 01-dic: 11 abiertas y 4 resueltas (cron de Apify cerrada como IMPROVED; nuevas InfoJobs y auto-review). Sembradas el 30-nov: 9 abiertas (LinkedIn, Jooble, cron de Apify, Indeed, Trabajos, Upwork, Elempleo, Facebook,
motor gratuito) y 3 resueltas (Company y Jooble de Apify sustituidas, SimplyHired sin demanda).

## Última medición automática del motor gratuito (2026-12-30)

Medido por `npm run ciclo-diario` (*verified* contra el motor real, pasada `run-6b63ed94-2545-403f-b4f0-66f20b3a748c`, 2026-12-30T14:52:25.900+00:00): **N=30 fuentes gratuitas activas, 29/30 medidas (cobertura 96,7 %), 24 con al menos una oferta cualificada = —** (umbral estricto > 80 %, `cumple: false`). Ventana de 7 días: 29/30 = 96,7 %.

- **Gratuitas que antes no daban y ahora sí:** **2** (freelancer-closer 0→6, jobicy-marketing 0→15). Frente a la línea base `run-363d9b37` (27/30): **1** (freelancer-closer) recuperadas.
- **Fuentes a cero:** `himalayas-closer`, `jobgether`, `weworkremotely`, `remoteok`, `ats-ashby-pennylane`.
  - `himalayas-closer`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `jobgether`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `weworkremotely`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
  - `ats-ashby-pennylane`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
- **FALLO:** cobertura: cobertura INCOMPLETA: sin medir 1 de 30 — remotojob (ningún término respondió (ventas: The operation was aborted due to timeout) · segunda vuelta intentada). Sin cobertura completa NO se calcula la tasa: la acción es medir esas fuentes | umbral: sin tasa todavía: 24/30 gratuitas dando y 1 sin medir — la tasa exige el catálogo entero. El workflow queda en rojo; no se baja el listón ni se retiran fuentes del denominador.

## Motor gratuito: términos y filtros medidos (2026-12-18)

Medido en la pasada real `run-4a98efae-17d5-44a9-bb1a-129759621498` (*verified*, `POST /api/collect?scope=free`, 16:38:59Z): **30 fuentes gratuitas activas (declaradas), 30/30 medidas (cobertura 100 %), 29 con al menos una oferta cualificada = 96,7 %** (> 80 %), `cumple: true`, `sin_medir: []`, coste 190 de 966 sin aplazadas. Método en `docs/ops/PROMPT_CICLO_DIARIO.md` §24.

| Fuente | Antes (18-dic) | Cambio | Después (pasada real `run-4a98efae`) | Decisión |
|---|---|---|---|---|
| `remotojob` | Feed general `/feed/`: 0 cualificadas (20 fichas técnicas en inglés) | Búsqueda por término en su feed: `ventas`, `comercial`, `closer` (3 peticiones, dedupe por enlace) | **9 cualificadas** · 14 aceptadas · 9 `idioma_ok` · coste 3 | KEEP |
| `jobicy-marketing` | `industry=marketing&count=20`: 0-1 y parpadeo (0 en `run-9ae57db1`) | `tag=spanish&count=50` (1 petición; mismo código de fuente) | **4 cualificadas** · 9 aceptadas · 4 `idioma_ok` · coste 1 | KEEP |
| `freelancer-closer` | Términos del plan (`sdr`, `teleoperador`): 0 cualificadas (encargos en inglés) | Vocabulario propio: `comercial`, `ventas` (2 búsquedas + 8 detalles, coste 10 sin cambio); el detalle público trae el cuerpo | **4 cualificadas** · 4 aceptadas · 4 `idioma_ok` · coste 10 | KEEP |
| `remoteok` | `tags=sales`: 99 fichas, 1 `idioma_ok`, 0 cualificadas | Probados `tags=spanish`, `latam`, `spain`, `europe`, `bilingual` (0 ofertas) y `customer-support`, `support`, `marketing` (0 cualificadas) | 0 cualificadas | Cero real · NO_DEMAND justificado; no se toca ni se retira |

Recuento: **N = 30 fuentes gratuitas activas · M = 29 con ofertas cualificadas · 29/30 = 96,7 %** (umbral estricto > 80 %, `cumple: true`). Antes/después del total: `run-363d9b37` **27/30 = 90,0 %** (3 ceros: `freelancer-closer`, `remotojob`, `remoteok`) → `run-42a5dfdf` **28/30 = 93,3 %** (2 ceros) → `run-4a98efae` **29/30 = 96,7 %** (1 cero: `remoteok`). La ventana de 7 días sigue 30/30 = 100 %. `setter`, `asesor` y `teleoperador` en RemotoJOB no entraron: solo trajeron fichas de más de 24 días o sin idioma. `remoteok` no se retira: un cero real con filtros probados se declara, no se saca del denominador.

Una fila por fuente. **Estado** §8.5 del prompt (RECOVERED · IMPROVED · NO_DEMAND · BLOCKED · TECHNICAL_BLOCKER · REPLACED ·
INVESTIGATING; ACTIVE = funciona y se optimiza) · **Causa** §8.3 · **Válidas** = aprobadas de closer/setter/cold caller
(`external_offers`) · **Coste**: Apify desde `apify_runs`; el resto desde `coste_usd=` de `external_ingest_runs` (anotado solo desde el
22-24 nov: el CPOV de 30 días de esas rutas está **sobrestimado a la baja en coste**, se da con 14 días). Cada ciclo actualiza las filas
que cambian, con fecha y cifra; nada se borra (si una fuente se retira, pasa a REPLACED/NO_DEMAND con su motivo).

Medido el **2026-11-30** (*verified*, base real, solo lectura). Ventanas: 30 d (desde ~12-nov, el historial no llega a más), 7 d y 7 d previos.

## Ranking (30 días)

| Fuente | Válidas 30 d | 7 d (previos) | Coste | CPOV aprox. | Estado | Causa / evidencia | Siguiente paso · revisión |
|---|---|---|---|---|---|---|---|
| google-jobs (SerpApi + Bright Data) | **280** | 51 (43) | ~0,28 USD desde 24-nov | ~0,003 USD | ACTIVE · crece | 59 % de todas las válidas del mes | Escalar: más países/términos dentro de `provider_budget.serpapi` (4 USD) · 02-dic |
| jooble (API gratuita, ES) | 85 | 33 (**52**) | 0 | 0 | IMPROVED (en prueba) | KEYWORD_FAILURE: «closer remoto» 16 → 0 de perfil (empareja cualquier remoto); cae un 37 % semana a semana | 30-nov: «closer remoto» → «appointment setter»; medir por `raw.query` · 03-dic |
| rapidapi-jsearch | 63 | 63 (0) | ~0,06 USD | ~0,001 USD | ACTIVE · crece | La más barata por válida; 1 búsqueda por pasada | Escalar búsquedas dentro de `provider_budget.jsearch` (5 USD) · 02-dic |
| brightdata-linkedin (feed) | 18 | 18 (0) | ~0,32 USD | ~0,02 USD | ACTIVE | — | Mantener · 07-dic |
| apify-indeed | 10 (47 con comercial) | 10 (0) | 1,09 USD + 0,56 USD (01-02 dic) | ~0,11 USD | INVESTIGATING | 01-dic: 18 de perfil → 8 aprobadas, 10 sin juzgar (cron sin reloj para la revisión). 02-dic: KEYWORD_FAILURE «asesor comercial» 83 ofertas, 0 de perfil, 0,50 USD (49 % del gasto de Apify) | 02-dic: «asesor comercial» → «cerrador de ventas» · 04-dic |
| apify-infojobs | 6 (46 con comercial) | 3 (3) | 0,55 USD | ~0,09 USD | INVESTIGATING | Sin tiempo en el cron (1 de 15 arrancaba) | Lanzamiento en paralelo (30-nov); medir arranques · 01-dic |
| apify-trabajos | 4 | 4 (0) | 0,16 USD | ~0,04 USD | ACTIVE · bajo | 79 nuevas el 30-nov y 0 de perfil («closer high ticket») | Revisar sus términos (KEYWORD_FAILURE probable) · 03-dic |
| apify-milanuncios | 4 de 10 | 4 (0) | 0,08 USD | ~0,02 USD | ACTIVE · sin programa diario | Mejor tasa de validez de Apify (40 %) y no está en el cron diario | **Experimento propuesto:** programarla a diario · 01-dic |
| apify-linkedin | **0 de 241** → 02-dic: 28 de España de 93 nuevas | 0 (0) | 0,62 USD + 0,20 USD (02-dic) | ∞ → medir | IMPROVED | SEARCH_SCOPE_FAILURE resuelto en parte: el Buscador A corría sin plantilla (EE. UU.). 01-dic: URL de LinkedIn por país (ES/MX/CO/EE. UU., remoto, PR #221/#222). 1.ª pasada («closer digital»): 98 resultados, 93 nuevas, 28 de España, 4 de perfil (3 ≥ 55 en cola). Coste 0,20 USD: ~2 USD/1.000, el doble de lo estimado | Medir aprobadas por país y término; si el CPOV no baja de ~0,05 USD, bajar `limitPerSource` · 03-dic |
| apify-upwork | 0 de 120 | 0 | 0,32 USD | ∞ | INVESTIGATING | CLASSIFICATION/SEARCH_SCOPE: encargos en inglés de clientes no hispanos (puntuación 0) | Probar términos en español o retirar · 03-dic |
| apify-company (Greenhouse) | 0 de 100 | 0 | 0,18 USD | ∞ | REPLACED | Duplica el colector gratuito de tableros ATS (`boards_collect`); 100 % `sin_perfil` | 30-nov: fuera del programa diario |
| apify-jooble | 0 de 20 | 0 | 0,05 USD | ∞ | REPLACED | Duplica la API gratuita de Jooble | 30-nov: fuera del programa diario |
| apify-simplyhired | 0 de 10 | 0 | 0,11 USD | ∞ | NO_DEMAND | Mercado EE. UU. en inglés, fuera del criterio de idioma | 30-nov: fuera del programa diario |
| apify-elempleo | 0 de 30 | 0 | 0,20 USD | ∞ | INVESTIGATING | EXTRACTION_FAILURE probable (motivo dominante `no_es_oferta`) | Leer una muestra cruda · 04-dic |
| apify-facebook / apify-skool / apify-telegram | 0 | 0 | 0,55 / 0,05 / — | ∞ | TECHNICAL_BLOCKER | Necesitan direcciones de grupos/canales que solo tiene el propietario | Propietario: añadir direcciones en Fuentes |
| apify-talent | 73 nuevas · 45 de perfil (03-dic) | 3 (03-dic) | 0,0015 USD/oferta | alto | INVESTIGATING | 154/154 sin descripción: el actor solo la trae con `includeDetails` → `sin_descripcion` a humano | Activado `includeDetails` + `daysOld: 10` (03-dic); medir % con descripción el 04-dic |
| apify-eures, chiletrabajos, laborum, tecnoempleo, infoempleo | 0-1 | 0-1 | ≤ 0,24 USD c/u | alto | INVESTIGATING | Volumen bajo o `sin_perfil`; sin diagnóstico por capa aún | Uno por ciclo, el de más gasto primero (eures) |
| torre (gratuita, explorada 04-dic) | 1 en total | 0 | 0 | 0 | INVESTIGATING | DISCOVERY_FAILURE: ~7 de perfil LATAM en 40 leídas de sus tableros públicos y 1 en la base; búsqueda pública bloqueada en la sesión | Verificar la búsqueda pública desde producción · 08-dic |
| remoterocketship / tienequehaberalgomas (gratuitas, exploradas 05-dic) | 0 | 0 | 0 | 0 | INVESTIGATING | DISCOVERY_FAILURE: SDR/closer remotos LATAM con fecha y salario; 0 en la base; hosts fuera de la guarda de URL | Permitir el dominio y leer una página real · 09-dic |
| Motor gratuito (`closer-engine`: FreeHire, JobToday, Workable…) | — | — | 0 | — | UNKNOWN (no medido) | El proxy de la nube bloquea `/api/funnel`; la copia de Tavily es del 24-nov | Medir desde el panel del propietario o permitir el host · pendiente |

**Lectura del mes (hecho, no hipótesis):** tres rutas casi gratuitas (Google Jobs, Jooble, JSearch) dan el **90 %** de las válidas (428 de
~478). Apify dio ~27 válidas por ~4,6 USD (≈ 0,17 USD/válida), unas 50 veces más cara por oferta que Google Jobs.

**02-dic (ciclo 4):** el cuello de botella no es la recogida sino el juicio. La pasada de las 06:00 recibió 726 ofertas y la revisión automática
**no juzgó ninguna** (última, 16:33 del 01-dic): va al final del cron y Apify, vigencia y descripciones agotaban los 40 s. La cola de borradores
subió de 944 a 1.191 (251 con puntuación ≥ 55). Arreglo: reserva de 6 s para la revisión (`reservePlan`) y su etapa en el registro del cron.
Las pasadas extra de GitHub Actions no son fiables: la de las 12:37 corrió a las 16:33 y las de 18:37 y 00:37 no corrieron (GitHub retrasa o
descarta los programados con carga).


## Páginas de empresa sin ofertas: causa de las 12 (2026-12-04)

Medido sobre las 16 páginas de la semilla del cron, con lectura directa (UA del cron), HTML renderizado por Obscura
0.2.8 y el extractor real (`extractJobPostings` con enlaces). Cuatro dieron ofertas (TripleTen 40, Product Hackers 3,
Monest 3, ConquerX 1); estas doce, ninguna. Una página de **marketing** no es un fallo; un **listado con enlaces que
nuestra regla no reconoce** sí se puede arreglar sin tocar la fuente.

| Página | Causa | Evidencia medida |
|---|---|---|
| keepcoding | Marketing sin ofertas | 0 palabras «oferta/vacante/puesto», 18 `href="#"`, el único enlace propio es la misma página |
| medical-hair | Marketing sin ofertas | 0 palabras de oferta, 10 `href="#"`, único enlace propio la misma página |
| nuclio-digital-school | **Arreglado (04-dic)**: lista de ofertas, ya extraíble | **5** ofertas en `/oferta-empleo-<slug>/`; `JOB_PATH` reconoce el slug desde el 04-dic (prueba en `companypages.mjs`). Pendiente: ver cuántas cualifican |
| bastida-farina | **Arreglado (04-dic)**: lista de ofertas, ya extraíble | **5** puestos en `/equipo/candidatos-*` y `/equipo/captacion-candidatos-*`; `JOB_PATH` los reconoce desde el 04-dic |
| big-school | Lista ofertas, enlaces no extraíbles | **5** enlaces a `linkedin.com/jobs/view/…`; el extractor solo acepta el mismo host |
| adalab | Necesita extractor propio | **0** enlaces de oferta de Adalab; 28 enlaces a categorías del portal (`/ofertas-trabajo/abogado`, `/ofertas-trabajo/barcelona`…): la URL es un perfil de empresa, no un listado |
| factoria-f5 | Necesita extractor propio | **0** enlaces de oferta propias; 3 a categorías del portal; mismo caso de perfil de empresa |
| mioti-tech-business-school | **Arreglado (04-dic)**: extractor propio de Factorial | **2** ofertas servidas en el HTML (`/job_posting/…`) con título, lugar, jornada y descripción (4.383 y 3.841 caracteres); la de prácticas publica «700 € Mensual». Ambas son de marketing/coordinación, no de closer |
| insparya | **Retirada y confirmada (04-dic)**: el ATS no publica ofertas | la página solo incrusta `insparya.factorial.com/embed/jobs`; renderizado con Obscura, embed y portal dan **0** `job_posting`, **0** `JobPosting` y sitemap con solo la raíz. El portal dice «¿No hay posiciones disponibles?» y su único `li.job-offer-item` es una **candidatura espontánea** sin `data-job-postings-url`: el extractor de Factorial no la cuenta como puesto |
| hack-a-boss | Necesita clave o exportación del propietario | incrusta la vista `airtable.com/app8yNx5KdbyIXhql/shrCJoXDz7lo1VO7g/tblXEOwYDc6JTbsqp`; esa página llega con `window.initData` y **ninguna fila**, y `readSharedViewData` responde **401 «No cookie presented»** (medido el 04-dic, también con las cookies de la página y su `csrf-token`). Sin clave no hay columnas que mapear y no se inventan |
| ironhack | URL muerta | 404 de Teamtailor en `/`, `/jobs` y `/jobs.rss`; ya retirada del cron (2026-12-04) |
| le-wagon | URL muerta | `join.com/companies/lewagon2` 404; corregida a `lewagon.teamtailor.com/jobs`, que ese día publicaba 0 |

**Recuento (actualizado el 04-dic, con los extractores):** 2 de marketing · **Nuclio y Bastida ya se extraen** —las 10
ofertas a la vista, con `JOB_PATH` arreglado el 04-dic—; sus 5 enlaces a LinkedIn siguen siendo una decisión aparte (esa
vía ya entra por Google Jobs) · **MIOTI ya se extrae** con el extractor propio de Factorial (2 ofertas, con descripción) ·
**HACK A BOSS no se puede leer** sin clave de Airtable o una exportación de la vista (401 sin sesión) · quedan **2
perfiles de portal** (Adalab y Factoría F5) que necesitan extractor propio · 3 sin nada que extraer o con URL muerta
(Insparya por ATS vacío —y su único elemento es una candidatura espontánea, que no cuenta como puesto—, Ironhack y Le
Wagon por 404, ya atendidas).

**Insparya, cerrado (2026-12-04):** con la página ya legible por Obscura, el portal Factorial no tiene ni una oferta
publicada. No se escribe extractor: se retira del cron con la causa en su ficha (`monitoring: manual`). Un extractor
de Factorial solo se justificaría por MIOTI, que sí publica (2 ofertas), no por esta página.

## Lectura del 2026-12-03 (7 días, ~12:10 UTC)

Embudo por fuente (nuevas / con perfil / aprobadas / % sobre perfil), con los borradores aún sin juzgar aparte:
**un borrador no es una pérdida**.

| Fuente | Nuevas | Perfil | Aprobadas | % | Borradores | Pérdida dominante | Estado | Decisión |
|---|---|---|---|---|---|---|---|---|
| apify-linkedin | 284 | 231 | 10 | 4 % | 130 | `comercial_sin_claridad` 51 · `score_bajo` 22 · `caducada` 18 | IMPROVED | KEEP: la regla acierta; el techo es el idioma/mercado, no el filtro |
| apify-infojobs | 199 | 191 | 65 | 34 % | 10 | `comercial_sin_claridad` 115 (190 `account_executive`, 25 con salario) | INVESTIGATING | KEEP actor: CPOV ≈ 0,007 USD, el mejor del sistema. Techo estructural: el actor no trae campo de salario |
| jooble | 303 | 161 | 38 | 24 % | — | `comercial_sin_claridad` 42 · `score_bajo` 40 · `caducada` 38 | INVESTIGATING | MODIFY términos (ver abajo) |
| google-jobs | 142 | 139 | 97 | 70 % | — | `score_bajo` | activa | SCALE: mejor tasa con coste 0 |
| apify-talent | 154 | 87 | 3 | 3 % | — | `sin_descripcion` | INVESTIGATING | includeDetails activado el 03-dic: medir el 04-dic |
| rapidapi-jsearch | 83 | 81 | 70 | 86 % | — | — | activa | SCALE |
| apify-indeed | 82 | 70 | 48 | 69 % | — | `comercial_sin_claridad` | INVESTIGATING | KEEP: 63 % con salario |
| brightdata-linkedin | 87 | 65 | 27 | 42 % | — | `comercial_sin_claridad` | activa | KEEP |
| apify-trabajos | 219 | 62 | 33 | 53 % | — | `caducada` | INVESTIGATING | MODIFY: «closer high ticket» 79 → 0 de perfil |
| apify-milanuncios | 32 | 13 | 0 | 0 % | — | `comercial_sin_claridad` | NO_DEMAND | candidata a retirar del programa diario |
| apify-facebook | 13 | 6 | 0 | 0 % | — | sin descripción útil | TECHNICAL_BLOCKER | falta que el propietario añada direcciones de grupos |
| apify-computrabajo | 100 | 2 | 0 | 0 % | — | sin perfil | INVESTIGATING | revisar entrada (solo 2 de 100 con perfil) |
| apify-skool | 10 | 2 | 0 | 0 % | — | sin perfil | — | candidata a retirar |
| apify-elempleo | 10 | 1 | 0 | 0 % | — | `no_es_oferta` | INVESTIGATING | leer muestra cruda |
| apify-upwork | — | — | 0 (30 d) | — | — | encargos en inglés | INVESTIGATING | probar términos en español o retirar |

## Coste y CPOV (2026-12-03)

- Apify hoy: 9 ejecuciones lanzadas, **0,0159 USD** de coste cerrado. Mensual aprobado: **15,00 USD** (orden del propietario del 30-nov).
- Mejor CPOV medido: **InfoJobs ≈ 0,007 USD/aprobada** (0,46 USD → 65). Le sigue Talent (0,0057 USD/73 nuevas, aprobadas pendientes de medir con detalle).
- Peor relación: Upwork (0,32 USD/30 días → 0 válidas) y Facebook/Telegram (≈ 1 USD → 0 válidas).

## Términos por plataforma (7 días)

- **Jooble** (gratis): «closer de ventas» 54/47/7 aprob · «cold caller» 31/18/7 · «venta telefónica» 41/33/3 (20 caducadas) ·
  «televenta» 25/17/3 · «appointment setter» 40/1/0 · «closer remoto» 16/1/0 · «closer high ticket» 16/0/0 ·
  «cerrador de ventas» 10/7/0.
- **Apify**: hasta el 03-dic no había cruce término → aprobadas (`apify_runs.query` se guardaba, la oferta no). Desde el
  03-dic cada oferta de Apify guarda `raw.query` (change agent `lib/apify.ts`), así que el 04-dic ya se mide por término.

**Rentas mensuales fuera del tope (medido el 2026-12-03):** `cheap_scraper/linkedin-job-scraper` (LinkedIn B) y `aakash19/jobspy` (multi) ya
cobran **5 USD/mes** cada una, y `curious_coder` (20) y `bebity` (15) se descartaron por lo mismo. El precio por mes **no entra en
`apify_runs.cost_usd`**, así que `monthSpent()` no lo ve: el tope de 15 USD del panel no cubre esas rentas. Decisión pendiente del
propietario: o se aceptan como coste fijo declarado, o se sustituyen por actores de pago por resultado.

## Fuentes nuevas exploradas (B5)

| Dominio | Prueba | Resultado | Decisión |
|---|---|---|---|
| es.trabajo.org | extract sin login, 03-dic | 200, lista ofertas reales de perfil del día (Genda Job «setter y closer freelance 100 % remoto», Conquista Tu Maternidad «closer high ticket fijo+variable», Bastida&Farina «closer internacional») | candidata: falta medir duplicidad contra `external_offers` antes de darla de alta |
| join.com | página de empresa (SARIADNA) | 200, pero las vacantes se pintan por JS: el texto extraído no trae puestos | no apta como página simple; requeriría su API |
| thenomadaz.com/trabajos · vacantes.com/empleos | extract 03-dic | 404 en las rutas probadas | reintentar con la ruta real antes de descartar |
| facebook.com/groups/empleocloserdeventas | aparece en las dos búsquedas de Tavily; 7.900 miembros, ofertas de closer/setter LATAM de esta semana | requiere el actor de Facebook, que necesita direcciones que solo tiene el propietario | pedir al propietario la dirección del grupo |

## Candidatas de pago preparadas (B6)

| Portal | Actor | Usuarios | Coste prueba 10 | Esquema leído | Decisión |
|---|---|---|---|---|---|
| InfoJobs | `igolaizola/infojobs-scraper` | 324 | 0,011 USD | `query`, `maxItems`, `sinceDate`, `teleworking`, `salaryMin` | **añadido como repuesto (2026-12-03)**: va al final, no sustituye a `haketa` (CPOV 0,007 USD) |
| InfoJobs | `memo23/infojobs-scraper` | 123 | 0,009 USD | — | reserva |
| Infoempleo + Trabajos.com | `bibian/spain-jobs-scraper` | 2 | 0,0145 USD | `keywords`, `sources[]`, `publishedWithinDays`, `includeDescriptions` | **añadido en los dos portales (2026-12-03)** como repuesto final, con `sources: ['infoempleo']` / `['trabajos']` |
| Milanuncios | `rastriq/milanuncios-scraper` | 138 | 0,02 USD | `keywords`, `fetchDetails`, `maxItems` | **añadido como repuesto (2026-12-03)**; el portal sigue sin dar aprobadas: vigilar CPOV |
| Torre | `oswaldocarabano/torre-jobs-recruiters-scraper` | 9 | 0,03 USD | `roles[]`, `remoteOnly`, `status`, `scrapeDetails` | **añadido como repuesto (2026-12-03)** (busca por título, no por «query») |
| Skool | `crustapi/skool-content-scraper` | 167 | 0,35 USD (10 ítems) | `startUrls` (textos), `scrapePosts`, `maxPosts` | **añadido como repuesto (2026-12-03)**: sin direcciones en Fuentes la ejecución se corta con aviso, no sale a ciegas. Es el más caro del catálogo: 0,035 USD/oferta |
| Multi | `khadinakbar/jobs-scraper` | 491 | 0,0401 USD | `queries[]`, `locations[]`, `platforms`, `country` (ISO), `hoursOld`, `maxResults` | **añadido como repuesto (2026-12-03)**, detrás de JobSpy y openclawai |
| Indeed | `curious_coder/indeed-scraper` | 5.668 | **20 USD/mes** | `query`, `country`, `postedWithinDays`, `count` | **descartado 03-dic:** es renta mensual, no precio por oferta; una cascada automática no puede abrir una suscripción sola |
| LinkedIn | `bebity/linkedin-jobs-scraper` | 50.869 | **15 USD/mes** | `titles`, `locations`, `publishedAt`, `rows` | **descartado 03-dic:** misma causa (renta mensual) |
| Laborum | `memo23/bumeran-job-scraper` | — | 1,20 USD / 1.000 | `searchQueries[]`, `scrapeDetails` (false por defecto), `maxItems` | **ajuste 05-dic:** `scrapeDetails: true` (100 % sin descripción). Solo Argentina. Medir 06-dic; vuelta atrás: borrar la línea de `INPUT_EXTRAS` |
| LinkedIn | `valig/linkedin-jobs-scraper` | — | por resultado | `keywords`, `location`, `datePosted`, `limit`, `titleInclude`, `titleExclude` | **experimento 05-dic:** pendiente de test ≤ 0,50 USD cuando haya cuota de Apify; se compara con `curious_coder`. Vuelta atrás: borrar su línea de `INPUT_EXTRAS` |
| Elempleo | `scrapers_lat/elempleo-scraper` | — | — | `withDetails` | detalle **solo de pago** → bloqueado (dueño: plan de Apify) |
| Upwork | `blackfalcondata/upwork-scraper` | — | — | `enrichDetails` | 2026-12-08: sin token (ADR-011 prohíbe cuentas/cookies); experimento `compact: false` para traer descripción, medir el 12-09 (vuelta atrás: `compact: true`) |
| Webs | `remoterocketship.com`, `tienequehaberalgomas.com` | — | gratis | — | **permitidas en `urlGuard` (orden 05-dic)**; el HTML sigue bloqueado por el proxy de la sesión, sin eludir |
| Web | `workremoto.com` | — | gratis | listado HTML | **candidata 06-dic (no medida en vivo, host no alcanzable desde la sesión):** ≈95 ofertas remotas en español para LatAm, con ventas. Hace falta colector + host en `urlGuard` |
| Web | RemotoList / WeRemoto | — | gratis | listado HTML | candidatas 06-dic, sin medir |
| RSS | `remotefirstjobs.com/jobs/sales.rss` | — | gratis | RSS (100 últimas) | candidata 06-dic: mayormente inglés; solo útil si pide español |

