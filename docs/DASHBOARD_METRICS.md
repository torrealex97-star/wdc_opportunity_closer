# Contrato de métricas de los dashboards (2026-12-19)

Mapa de lo que los paneles de administración y de alumnas pueden medir hoy, dónde nace cada cifra y qué **no** existe todavía. Un hueco no se rellena con 0: se pinta «—» con su causa y se registra aquí. Fuentes: código de `apps/web`, Worker `sites/engine/worker.js` y tablas de Supabase que leen las rutas admin/alumna.

## 1. Fuentes y ofertas

| KPI | Fuente / cálculo | Dónde se ve |
|---|---|---|
| Ofertas activas, anuncios recogidos y evidencias de verificación | `GET /api/status` (`catalog_active`, `raw_items_by_route.collection/verification`) → `/api/admin/overview` | Resumen (hero), Fuentes (`SourcesTab`), `PlatformHealth` |
| Última pasada y frescura | `latest_run.day/status/completed_at` (`/api/status`) y `last_run` del embudo. Frescura > 26 h = desactualizada; sin fecha = desconocida | `PlatformHealth` (APIs), Fuentes |
| Fuentes gratuitas dando ofertas (> 80 %) | `GET /api/funnel` → `totales.fuentes_gratis`: `dando`, `medidas`, `total`, `pct`, `cumple_80`, `completa`, `ceros`, `sin_medir`, `ventana_7d`. Sin cobertura completa el motor publica `pct: null` y el panel no calcula tasa | Resumen (bajo el objetivo), `PlatformHealth`, Misión |
| Catálogo, revisadas, elegibles y seleccionadas por fuente | `GET /api/funnel` → `sources[]`; `lib/engineSources.ts` → `SourcesEngine`, `SourcesCenter` | Panel de fuentes |
| Cualificación por pasada | `CommandCenter` (`/api/admin/funnel`): recogidas nuevas → retiradas por reglas → aprobadas → criterio humano → visibles ahora; por rol, mercado y fuente; serie diaria/semanal | Fuentes → Centro de mando (aquí se consulta) |
| Cualificación y motivos de descarte | `MetricsPanel` (14 días), `FunnelPanel` (24 h / 7 días por fuente y mercado, motivos, ingesta), `QualificationPanel`, `MissionPanel` (`fails` de los 5 criterios de validez) | Fuentes, APIs, Misión |
| Duplicados | `MissionPanel`: `dupPct` estimado con `external_ingest_runs` y nuevas altas; `also_seen` en ofertas; `shared_live` en `Resultados por fuente` | Misión, Fuentes, Resultados por fuente |
| Rendimiento histórico | `CommandCenter` con rangos 24 h / 7 / 30 / 365 días y `MetricsPanel` de 14 días; `/api/status.runs` guarda el desglose por ingest de las últimas 5 pasadas | Centro de mando, APIs |
| Control de fuentes | `/api/admin/source-control`: cuántas dan ofertas cualificadas en la ventana (7 días) y lista de pendientes con causa y dueño | Fuentes |
| Coste y coste por oferta cualificada/válida | `/api/admin/spend`, `qualified-cost`, `source-scorecard`; coste registrado de Apify y notas de proveedores (`coste_usd` y respaldo SerpApi). En `qualified-cost`, el gasto síncrono de Bright Data para Google Jobs se suma a `google-jobs` (el asíncrono se queda en `brightdata-google`); proveedores o mercados sin importe salen «—» | Centro de mando, Resumen, APIs, Misión, Resultados por fuente |

## 2. APIs y plataforma

| KPI | Fuente / cálculo | Estado |
|---|---|---|
| Estado de conexiones y claves | `/api/admin/overview` (`connections`, `paid`) y `/api/admin/connections`; última prueba (`last_test_at/ok/detail`) | Dato existente (probado en mocks) |
| Latencia puntual de Supabase Auth | Sonda `timed(authHealthy)` en `/api/admin/overview` (`ms`) | Dato existente (solo esa sonda) |
| Cuota de escritura D1 | `GET /api/status.write_allowance`: `available`, `ok`, `reason`, `month_writes`, `day_writes`, `day_max`, `note`, `config` | Dato existente; `PlatformHealth` lo pinta (tested en mocks) |
| Presupuesto de peticiones | `GET /api/status.subrequests`: `reserve`, `budget`, `fetch_cost`, `deferred` | Dato existente; `PlatformHealth` lo pinta (tested en mocks) |
| Incidencias de fuentes | Tabla `source_incidents`: abiertas y cerradas en 30 días; vencidas = anomalía | Dato existente en Misión |
| **Latencia p50/p95/p99 por API** | No se guarda telemetría por llamada; solo hay `ms` de la última sonda de Auth | **Hueco** |
| **Tasa de error por API y por ventana** | No hay contador de éxitos/fallos por ruta; solo estado de la última prueba y fallos del último run | **Hueco** |
| **Cuotas y 429 por proveedor** | Solo hay topes de gasto y presupuesto/subrequests del motor; no se registran cabeceras de rate limit ni 429 históricos | **Hueco** |
| **Fallos de ingesta históricos y tasa por fuente** | `external_ingest_runs` (14 días) y `source_incidents` (30 días) dan evidencia parcial; no hay serie de tasa de fallo ni de intentos | **Hueco parcial** |
| **Jobs caídos / lease vencido / degradación en el tiempo** | El motor expone `latest_run`, `phase` y `lease_expired` y la última pasada; no hay historial de leases ni watchdog por tramos | **Hueco parcial** |

Propuesta de datos: tabla `api_telemetry` (fecha, proveedor, ruta, método, estado, ms, código HTTP, request_id) escrita por el proxy/sonda, con agregados p50/p95/p99 y tasa de error por hora; tabla `job_heartbeats` o reutilizar `collection_runs` con `lease_expired` histórico; guardar `rate_limit_remaining`/`retry_after` cuando el proveedor los publique.

## 3. Funnel de ofertas y alumnas

| Etapa / KPI | Fuente / cálculo | Dónde se ve |
|---|---|---|
| Funnel de suministro | `CommandCenter` y `FunnelPanel` (estados editoriales, reglas, mercado, rol, ventana); denominadores visibles y estados de error por bloque | Fuentes → Centro de mando, Recogida y reglas |
| Misión (calidad) | `lib/missionMetrics.ts`: válidas hoy/7 días, coste, CPOV, duplicados estimados, A/B/C, anomalías, ajustes, fuentes y términos | Misión (en Fuentes) |
| Embudo de la alumna | `lib/studentMetrics.ts` `applicationFunnel`: total, enviadas, con respuesta, entrevistas (incluye ofertas), ofertas, rechazadas, tasa de respuesta. Datos declarados por la alumna; `StudentPipeline` usa los estados de `lib/applicationStages.ts` | Progreso y perfil de la alumna |
| Actividad y retención | `StudentActivityDashboard`: alumnas con acceso → entraron → practicaron → repasaron módulo → examen; cobertura por módulo; notas (mín. 5 alumnas); retención 30/90 días | Panel de coordinación (Alumnas) |
| Candidatas a derivar | `readyToRefer`: examen superado + ≥ 3 prácticas con media ≥ 70 + ≥ 3 candidaturas enviadas. Es una **sugerencia**, no un resultado | Panel de coordinación |
| **Ofertas estancadas / huérfanas / sin match** | No hay edad por estado ni cola de envejecimiento; una oferta sin perfil o mercado claros no se etiqueta como «sin match» | **Hueco** |
| **Tiempo por etapa del funnel** | `student_applications` guarda `created_at`, `updated_at` y `applied_at`, pero no el histórico de transiciones; no se puede calcular tiempo en cada etapa | **Hueco** |
| **Tasa de conversión global por etapa con tiempos** | Hay recuentos por estado; faltan tiempos y cohortes | **Hueco parcial** |

Propuesta de datos: registrar transiciones (`application_events`: application_id, from_status, to_status, at, actor) y calcular tiempos por etapa; añadir `first_seen_at`/`editorial_status_changed_at` y motivo de «sin match» si se necesita el embudo de ofertas.

## 4. Alumnas y empleabilidad

| KPI | Fuente / cálculo | Dónde se ve |
|---|---|---|
| Prácticas, nota media, mejor nota, entradas y racha | `lib/studentActivity.ts` `summarize` sobre `student_activity`; periodo 7/30/90 días | `StudentProgress` (alumna y ficha de coaching) |
| Nivel y XP | `xpAndLevel` derivado de sesiones, módulos aprobados, examen, prácticas (máx. 3/día) y candidaturas; sin contador inflable | `StudentProgress` |
| Formación y maestría | `TRAINING_COURSES`/`REVIEW_REFS`, `masteryByScenario` | `StudentProgress` |
| Prácticas puntuadas por eje | `progress.axes` con mínimo de muestras por eje (`MIN_AXIS_SAMPLES`) | `StudentProgress` |
| Candidaturas y respuesta | `applicationFunnel` (autodeclarado; la app no lee correos de empresas) | `StudentProgress`, panel de coordinación |
| **Ofertas guardadas** | Solo `localStorage` del navegador (`wdc_saved_offers`, `lib/studentLocalData.ts`). `StudentProgress` muestra el recuento a la alumna con la etiqueta «en este navegador»; en la ficha de coaching no se lee (serían las del navegador de quien acompaña). No se sincroniza entre dispositivos ni cuenta como candidatura | **Hueco de backend** |
| **Ofertas «seleccionadas»** | Ambigüedad detectada: en la app `is_selected`/`Selección del día` es curación del motor, no una acción de la alumna; «seleccionadas en esta página» es selección de filas del admin. No es un KPI de empleabilidad | **Definir** |
| **Prácticas / entrada en proyectos y recorrido de éxito** | `readyToRefer` solo propone candidatas; no existe registro de proyecto, fecha de inicio ni origen | **Hueco**; visible en `placement-gap` |
| **Tiempos por etapa hasta proyecto** | Sin eventos de transición ni hitos de proyecto | **Hueco** |

Propuesta de datos: mover guardadas a `student_saved_offers` (o tabla equivalente con RLS por alumna) si se quiere medir en backend; tabla `student_placements` (student_id, project, started_at, source, status) para salida a proyecto y su recorrido; eventos de candidatura para tiempos.

## 5. Decisión de diseño

- **Resumen y Resultados por fuente (2026-12-25):** las dos leen `GET /api/admin/insights` (solo lectura, sin nombres, correos ni identificadores) y calculan en el navegador con `lib/insights.ts`, así que un filtro no vuelve a consultar la base y las dos cuentan igual.
  - *Ofertas vivas*: externas aprobadas o publicadas y sin caducar. *Buenas nuevas*: por primera vez vistas en el periodo (días de España). *Entrevistas*: candidaturas enviadas en el periodo que hoy están en entrevista u oferta recibida (la fecha de la entrevista no se guarda).
  - Solo se compara con el periodo anterior si el historial lo cubre entero. Con menos de 30 candidaturas no se saca conclusión.
  - El gasto (`qualified-cost`) se anota por fuente: con filtro de mercado, puesto, cobro o modalidad es «—». El objetivo de closers en España y el recorrido de alumnas no se filtran, y la pantalla lo dice.
  - El Resumen conserva dudas por cola, gasto y objetivo del día, fuentes con fallo y objetivo de gratuitas.
- `PlatformHealth` vive en **APIs y conexiones** (panel técnico) para no saturar el Resumen. Los huecos se muestran en un bloque visible; nunca se pintan como 0.
- Los paneles conservan estados de carga, vacío, error y parcial; los colores no son la única señal (siempre hay texto) y los gráficos tienen tabla o resumen accesible.
- Roles: `/api/admin/*` exige sesión de administrador (`authenticate`); las escrituras sensibles y bajas de alumnas son solo `owner`. `/api/student/*` exige sesión de alumna (`authenticateStudent`) y solo devuelve sus datos.
