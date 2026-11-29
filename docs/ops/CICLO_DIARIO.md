# Registro del ciclo diario de operación y scraping

Un bloque por día, el más reciente arriba: auditoría con cifras reales, decisiones, hipótesis para mañana y pendientes. Lo pide el encargo del propietario del 2026-11-29 («documentar las decisiones en un registro»). Niveles de evidencia como en `docs/STATUS.md` (*inspected* / *tested* / *verified*). Este registro vive aparte porque `docs/STATUS.md` supera 1 MB y no se puede subir desde las sesiones en la nube; quien tenga push desde su equipo puede copiar el resumen allí.

## 2026-11-29 · ciclo 1 (2.ª parte): regla del inglés y prompt v2

- **Orden del propietario:** no cortar el inglés mientras la oferta sea bilingüe, pida español o sea de un país de habla hispana.
- **Medido antes de cambiar (*verified*, 14 días, aprobadas):** 67 en inglés (64 con ubicación en España, 2 en LatAm, 1 en euros);
  **0 se habrían cortado** con la regla nueva. Es preventiva: desde #201 un closer remoto de EE. UU. en inglés ya podía llegar a 55.
- **Cambio (*tested*, rojo → verde):** `asksForSpanish` (`lib/market.ts`) y puerta `ingles_sin_espanol` en `judgeOffer`: solo inglés
  entra con ubicación en España/LatAm o si pide español / bilingüe / público hispano; si no, se retira con su motivo (visible en
  embudo y Control de fuentes). Cobrar en euros no basta. `autoreview.mjs` (paso nuevo, 7 casos).
- **Prompt v2:** `docs/ops/PROMPT_CICLO_DIARIO.md`, fuente única de la tarea diaria (cambios frente a v1 en la PR). Pendiente para el panel «Misión» (#204, de otra sesión): su `isSpanishText` aún exige español; cuando se fusione, alinearlo
  con `asksForSpanish` para que el inglés bilingüe cuente como válido.

## 2026-11-29 · ciclo 1: frescura < 10 días, término que trajo cada oferta y Jooble hacia closer

**Encargo del propietario (2026-11-29):** ciclo diario en 5 fases (auditar → corregir → expandir → ejecutar → informe) para ser la academia con más y mejores ofertas de closer **remoto y en español**, al menor coste. Este es el primer ciclo; lo que no se pudo hacer queda abajo.

**Fase 1 — Auditoría (*verified*, `external_offers`, `external_ingest_runs` y `apify_runs` reales, lectura, 2026-11-29 ~12 UTC):**
- **24 h:** 746 recibidas → **102 nuevas** (86 % ya conocidas) → **20 aprobadas nuevas, las 20 de closer/setter/cold caller/SDR** (Google Jobs 17, Jooble 3); 75 borradores esperan la pasada del cron. Aprobadas hoy contando borradores antiguos: 66.
- **Coste 24 h ≈ 0,25 USD** (Apify 0,115 · SerpApi 0,100 · Bright Data 0,026 · RapidAPI 0,005) → **≈ 0,012 USD por aprobada nueva**. El coste de Apify de hoy (Trabajos.com, 53 borradores) aún no tiene aprobadas: su CPOV sale mañana.
- **Repetición por fuente (24 h):** **Jooble 630 recibidas → 16 nuevas (97,5 % repetidas)**, gratis en dinero pero gasta reloj del cron; JSearch 60 %; Google Jobs 45 %; Apify Trabajos 0 %.
- **Apify y la reserva de tiempo (#198):** los dos crons de hoy anotaron `[reserva 11 s] 2 de 15` y `2 de 13 arrancó`. **Mejora de 0 a 2, pero 11-13 portales siguen sin arrancar por reloj.**
- **Frescura:** de 1.276 ofertas vistas en 7 días, 196 llegaron ya con más de 10 días; **133 aprobadas vivas tienen `posted_at` de hace más de 10 días** (LinkedIn/Apify 43, Jooble 27, Google Jobs 26, InfoJobs 24). Causa (*inspected*): `external_upsert` renueva `expires_at` (visto + 10 días) cada vez que una fuente vuelve a ver el anuncio y `judgeOffer` no miraba la fecha de publicación. La vista de alumnas ya las ocultaba por `posted_at`, pero gastaban el tope diario de aprobación.
- **Motivos de retirada (7 días):** sin_perfil 273 · score_bajo 215 · comercial_sin_claridad 81 · no_es_oferta 23 · sin_mercado 17 · idioma_dudoso 2.
- **Jooble por perfil (7 días):** 180 → sin rol 74 (0 aprobadas) · comercial genérico 57 (11) · setter 21 (17) · cold caller 10 (10) · closer 9 (7).
- **Mercado «remoto y en español en cualquier país» (pendiente 1 del encargo):** las 49 ofertas de closer/setter/cold caller sin mercado de la semana son **en inglés** (Upwork, LinkedIn EE. UU.) o sin texto (Facebook/Skool). `marketFor` ya asigna LatAm a un anuncio con ≥ 3 palabras españolas sin ubicación, así que **no hay fuga que arreglar en la regla de mercado**; no se toca.
- **No medido:** el motor gratuito (`/api/funnel`): el proxy de esta sesión rechaza el host (403) y la copia cacheada que devuelve Tavily es del 2026-11-24. Las columnas `remote` y `language` de `external_offers` están vacías en las 1.276 filas: «remoto» no se puede medir desde la base.

**Fase 2/3 — Cambios (*tested*, rojo → verde):**
1. **Frescura en la revisión automática:** `judgeOffer` retira con motivo **`caducada`** lo publicado hace ≥ 10 días (`FRESH_DAYS`); sin fecha o con fecha ilegible no se supone vieja. Va después de «no es oferta / enlace cerrado» y no entra en la auditoría de aprobadas (`withdrawalReason`), así que **no retira nada ya aprobado**. Etiqueta y siguiente paso en `reviewReasons` y Control de fuentes. `autoreview.mjs` (paso nuevo).
2. **Término que trajo cada oferta (`raw.query`):** las APIs oficiales (Jooble, InfoJobs, Adzuna) guardan el término de búsqueda en `raw` (lista `RAW_KEYS`); la base no sobrescribe `raw` al volver a ver la oferta, así que queda el primero. Dentro de una pasada, una oferta repetida en varios términos se envía una vez (si la repetición trae la descripción que faltaba, se usa sin cambiar el término). Es la base para retirar términos tras 3 días sin cualificadas. `api-shapes.mjs` (paso nuevo), `infojobs.mjs` (ahora cuenta 3 únicas en vez de 21 envíos repetidos).
3. **Jooble hacia closer:** fuera «asesor comercial» y «ejecutivo comercial»; entran «closer remoto» y «cerrador de ventas». Mismo número de consultas (7): no gasta más reloj.

**Evidencia:** `autoreview`, `api-shapes`, `infojobs`, `sourcecontrol`, `funnel`, `ruleaudit`, `ingest`, `searchbank`, `score`, `market`, `freelance`, `parity`, `spendfloor`, `cronbudget`, `apifyerror`, `sourcehealth` `exit=0`; `tsc` limpio; `npm run design` y `npm run handoff` OK; build OK; `run.sh` en verde hasta `ui.mjs` (`flow` 64/64), que **no arrancó** aquí porque la versión de Playwright no encuentra su Chromium en este entorno: `ui.mjs` y los pasos posteriores **no se ejecutaron**; los corre el CI. Python no ejecutado.

**Fase 5 — Informe del día:**
- **KPIs:** 20 ofertas válidas nuevas · ≈ 0,25 USD · ≈ 0,012 USD/oferta válida · 86 % de lo recibido ya era conocido (la base no lo duplica, pero **se pidió**: no es «evitado» en origen).
- **Decisiones:** fuera 2 términos genéricos de Jooble; lo caducado deja de aprobarse; cada oferta registra su término. Nada pausado ni escalado en pago: el reparto por aprobadas por dólar (`spendPlan`) ya existe y hoy el cuello es el **reloj** del cron, no el dinero.
- **Hipótesis para mañana:** con `raw.query`, medir aprobadas por término en Jooble (≥ 1 día de datos) y retirar el que dé 0; esperado `by_reason.caducada` > 0 y menos comerciales genéricos de Jooble. Si Apify sigue en 2 de 15, lanzar los portales en paralelo dentro de su reserva.

**Pendiente (no hecho):** (a) retirada automática de términos tras 3 días sin cualificadas (falta la serie de `raw.query`; solo APIs oficiales, no Apify/SerpApi/RapidAPI/motor); (b) Jooble sin re-pedir lo ya visto: su doc oficial no documenta filtro de fecha (solo `keywords`, `location`, `radius`, `salary`, `page`, `ResultOnPage`, `SearchMode`, `companysearch`), así que no se inventa; (c) nuevas fuentes gratuitas; (d) **decisión del propietario:** el encargo dice «idioma: español», pero desde el 2026-11-18 el inglés se aprueba igual (la alumna lo filtra). No se ha cambiado.

