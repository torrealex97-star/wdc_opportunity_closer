# Lecciones y método: errores que no se pueden cometer y cómo trabajar para tener resultados

Escrito el 2026-11-24 a petición del propietario, a partir de errores reales de estas sesiones. Léelo junto con [AGENTS.md](../AGENTS.md) antes de empezar. Si cometes un error nuevo, añade una fila aquí **en la misma PR que lo arregla**.

## 0. La regla madre: lo que cuenta es el resultado medido, no el código

El objetivo del producto es que **todas las fuentes estén conectadas, recojan ofertas y den ofertas CUALIFICADAS de closer, setter o cold calling** (España, LatAm y EE. UU. en español; el freelance cuenta igual). Eso se mide en el **Resumen del admin** («Control de fuentes»).

- Una fuente solo está **hecha** si en los últimos 7 días dio al menos una oferta cualificada, **o** está bloqueada con una causa escrita y un dueño.
- Un code review, un test en verde o una PR fusionada **no** significan «hecho». Varias revisiones de código pasaron mientras 23 de 24 fuentes gratuitas aparecían en 0. Lo único que cierra un trabajo es la medida.
- No se para de ajustar (la fuente, la búsqueda, la comunicación, la extracción, el filtrado) hasta que funcione. Si no cualifica, se **busca por qué** y se corrige; si no se puede, se marca «a trabajar» con su causa y su dueño. Nunca se deja en silencio.
- Prohibido decir «ya funciona», «todo correcto» o «hecho» sin haber leído la medida real ese mismo día. Di lo que mediste y lo que no.

## 1. Errores que no se pueden cometer

| # | Error | Qué pasó (evidencia) | Regla |
|---|---|---|---|
| E1 | Dar algo por hecho porque el código y los tests pasan | La app decía «Conectada» y mostraba 0 en 23 gratuitas mientras el motor recogía cada día (24 nov 2026). Dos reviews de código no lo vieron | Antes de cerrar, mide con datos reales (consulta a la base o al informe del motor) y pega la cifra |
| E2 | Mostrar un dato falso como si fuera medido | El panel contaba `external_offers` de Supabase; las gratuitas del motor viven en otra base (D1). Salía 0 y era mentira | Un 0 se verifica contra la fuente real antes de concluir nada. Un hueco es «—» con su causa, nunca 0 |
| E3 | Estado de conexión sin resultado | «Conectada» solo decía «hay vía y clave» | Un estado debe reflejar el último resultado (fallo, 410, 429, catálogo vacío), no solo la configuración |
| E4 | Inventar contratos de APIs o actores | Plantillas de Apify con campos adivinados daban HTTP 400 o 0 (Computrabajo, Bumeran, Jooble…) | Lee el esquema público de entrada y la salida antes de escribir la plantilla. Lo que no puedas leer, márcalo «sin verificar» |
| E5 | Fusionar sin comprobar el cambio de API | La PR de Dependabot `read-excel-file` 5→9 quitaba `readSheetNames` y rompía la importación | Un salto mayor se prueba en un directorio aparte y con el test que lo usa; se adapta o se cierra con motivo |
| E6 | `git add -A && git commit` con un merge a medias | Se commiteó `docs/STATUS.md` con marcadores `<<<<<<<` (sesión del 24 nov) | Tras un merge con conflicto: resuelve, comprueba `grep -rn '^<<<<<<<\|^>>>>>>>' docs apps tests` y solo entonces commitea. Nunca encadenes `add -A` y `commit` tras un merge |
| E7 | `git add -A` dentro de un `git worktree` con `node_modules` enlazado | Se commitearon dos enlaces `node_modules` y al cambiar de rama git sustituyó los `node_modules` reales: dependencias rotas | No enlaces `node_modules` en un worktree ni uses `add -A` en él. Si necesitas otra rama, cambia de rama en el árbol principal. `.gitignore` ya cubre `node_modules` también como enlace |
| E8 | Fiarse de una suite que abortó | `run.sh` se detiene en el primer fallo: lo que va después no se ejecutó | «Verificado» exige ver la línea final `exit=0` y el recuento completo de pasos, no solo que un tramo pasó |
| E9 | Probar con un árbol o dependencias distintos del código | Rama con script antiguo y `node_modules` con la v9: fallo que no era de la rama | Tras cambiar de rama o de lock: `npm ci`. Antes de cada suite: `pkill -f next-server` y, en comandos separados, build y suite |
| E10 | Repetir hasta que pase o dar una causa sin comprobarla | `gate.mjs` falló 307 en ~50 % de las ejecuciones: lo atribuí a una carrera de puertos, el arreglo no funcionó; la causa real (socket keep-alive hacia el servidor anterior) solo apareció al instrumentar el test | Un job se repite UNA vez. Un fallo intermitente se instrumenta para que se explique solo, se reproduce en bucle y solo se da por arreglado cuando desaparece en varias ejecuciones seguidas. Nunca se salta, desactiva ni se quita un test |
| E11 | Prometer lo que el entorno no puede dar | Una tarea programada nació sin conectores de Supabase/Tavily y no podía medir | Antes de prometer una automatización, comprueba qué herramientas tendrá y dilo. Escribe en la propia tarea qué hacer si faltan |
| E12 | Proponer construir lo que ya existe | CSV de ofertas y salas de voz con dictado ya estaban hechos | Antes de responder «lo construyo», lee `docs/STATUS.md`, `docs/PLAN.md` y el código: di qué existe y qué falta de verdad |
| E13 | Aplicar DDL o cambiar secretos sin orden | Regla de AGENTS.md | Migración: prueba con `BEGIN … ROLLBACK`, avisos de seguridad después y **orden expresa del propietario** |
| E14 | Afirmar un nivel de evidencia que no se alcanzó | Todo con servidores simulados | *inspected* = leído; *tested* = ejecutado en entorno controlado o simulado; *verified* = confirmado contra el servicio real. Nunca más alto del alcanzado |
| E15 | Trabajar en un archivo compartido sin cuidado | `docs/STATUS.md` lo tocan varios | Antes de editarlo, parte del estado actual de `origin/main`; si hay trabajo de otro sin commitear, commitea solo tus bloques |
| E16 | Mezclar variables entre pruebas | Un 0 «real» frente a un hueco | En tests, cubre siempre el caso «no se pudo leer» además del feliz |
| E17 | Dejar trabajo suelto | Reglas de relevo | Nada de tests, mocks, STATUS o docs de código que no esté en la misma rama; al cerrar la sesión: `git status` limpio y rama subida; un claim por trabajo vivo y retirado al fusionar |
| E18 | Comparar importes formateados con un espacio literal | Cinco pruebas rojas a la vez (`spendpace`, `brightdata`, `runoutcome`, `mission`, `paid-budget`, `interactive`) por un espacio: `Intl.NumberFormat('es', {currency:'USD'})` escribe U+00A0 entre la cifra y `US$`, y las aserciones esperaban un espacio normal o `USD`. El dinero salía bien | En regex de importes usa `\s` antes de la divisa (o compara el número), nunca un espacio literal ni `USD` a mano. Lo mismo con `innerText` y `text-transform: uppercase`: compara sin caja (`/i`) en vez de escribir el texto en mayúsculas |
| E19 | Añadir una tabla o un campo a una pantalla y no revisar los selectores que ya existían | La tabla maestra de fuentes añadió una segunda tabla y un segundo «Buscar» en Fuentes: dos pasos de `ui.mjs` acusaron al código nuevo porque leían «la primera tabla» y `getByLabel('Buscar')` | Cada tabla con `data-testid` y cada campo con etiqueta única; si dos controles se llaman igual, se renombra en el producto (no solo en la prueba). Antes de montar algo en una pantalla, busca qué pasos la tocan |
| E20 | Commitear todo el árbol sin mirar qué hay dentro | 207 rutas sin commitear, de las que 135 eran copias del Finder (`fichero 2.tsx`, `logo 3.png`) y un `.next.broken-*`; solo 72 eran trabajo real | `git status` + clasificar antes de `git add`; añade por lista explícita y comprueba que ningún nuevo importado (p. ej. `lib/fmt.ts`) queda fuera, o `main` no compila desde cero aunque aquí pase |
| E21 | Tabla densa sin límite y `table-layout: fixed` sin revisar `min-width` | 102 fuentes en una sola tabla = 15.600 px de alto, y el `min-width: 240px` heredado de `.primary-cell` sacaba la tabla de su caja aunque el ancho fuera 100 % | Tandas con recuento («25 de 102», «Mostrar 25 más») y, con `table-layout: fixed`, neutraliza los `min-width` heredados en esa tabla. Comprueba `scrollWidth - clientWidth = 0` y que ninguna cabecera se recorte |
| E22 | Dejar que las copias del Finder entren en el build | `apps/web/.next/types/routes.d 2.ts`…`13.ts` (copias de `routes.d.ts`) hicieron que `tsc` fallara con `Duplicate identifier 'LayoutProps'` en un typecheck que antes pasaba; el código no había cambiado | Las copias `« 2»/« 3»` también caen dentro de `.next`, que `tsconfig` incluye: bórralas de los artefactos generados (se regeneran) y no las crees dentro del proyecto. Si `typecheck` empieza a fallar en `.next/types`, mira ahí primero |
| E23 | Escribir la misma regla dos veces «porque es un cálculo distinto» | La clasificación de una decisión (aprobada / a humano / retirada por regla) estaba copiada en el bloque de 7 días, en el de la ventana elegida y en `computeRange`: tres sitios que podían divergir sin que ningún test lo notara | Un hecho se clasifica UNA vez y se cuenta en cada ventana que lo contenga (`decisionOf` + `within`). Si dos cifras se calculan por caminos separados, la divergencia es cuestión de tiempo |
| E24 | Confiar en que el gazetteer municipal no choque con un país y usar LatAm como defecto de cualquier extranjero | `location='Canada'` salía `ES` porque `ES_PLACES` incluye Cañada (se pliega a `canada`): 72 ofertas de Upwork en 30 días y 19 aprobadas; `London, UK` y `Toronto, ON` caían a `LATAM` por el defecto | País o provincia extranjera explícita se comprueba **antes** de `spainSignal` y del defecto: mercado `null`, base `sin_senal`. Las abreviaturas ambiguas (`N.L.` de Nuevo León vs `NL` de Terranova) se resuelven antes de mirar el extranjero. Test con los casos reales |

## 2. Cómo se trabaja para tener resultados (el bucle)

1. **Medir.** Empieza por la realidad, no por el código.
   - Motor gratuito: `GET https://closer-engine.women-digital-closers.workers.dev/api/funnel` (por fuente: `catalogo`, `revisadas`, `elegible`, `seleccionada`, `run_status`, causa).
   - Resto de fuentes (solo lectura, base `jzchuizybyubtkownhlw`): por fuente y últimos 7 días, `count(*)`, las aprobadas o publicadas, las retiradas o en excepción con su motivo (`auto_review->>'why'`) y los borradores. Consulta de partida:
     ```sql
     select source, count(*) as vistas,
       count(*) filter (where editorial_status in ('approved','published')) as aprobadas,
       count(*) filter (where editorial_status = 'draft') as borradores
     from external_offers where first_seen_at >= now() - interval '7 days'
     group by source order by vistas desc;
     ```
2. **Clasificar** cada fuente: da cualificadas · recoge sin cualificar · conectada sin recoger · rota · necesita un dato del propietario · sin vía. El Resumen ya lo hace; si discrepa de la realidad, **primero se arregla la medida**.
3. **Diagnosticar por qué no cualifica**, mirando el motivo de descarte dominante (`sin_perfil`, `sin_mercado`, `idioma_dudoso`, `score_bajo`, `sin_descripcion`, `enlace_cerrado`, `no_es_oferta`) y la muestra cruda. Cada motivo tiene su arreglo: búsqueda (términos y negativos), filtro de país o idioma en origen, extracción (campos y descripción), ventana de fechas o enriquecimiento de la ficha.
4. **Arreglar una causa cada vez**, acotada, con su test (rojo sin el arreglo, verde con él), contrato leído del esquema real, y sin bajar la barra de calidad (`MIN_SCORE`, cupo diario) para «hacer números».
5. **Volver a medir al día siguiente** (el cron de las 06:00 UTC y la tarea diaria). Si no mejoró, la hipótesis era falsa: vuelve al paso 3.
6. **Escribir** en `docs/STATUS.md` qué se midió, qué se cambió y con qué nivel de evidencia, y qué le toca al propietario («Te toca a ti» con la acción exacta).

## 3. Lista de comprobación antes de decir «hecho»

- [ ] He leído la medida real de hoy (cifra pegada) y no solo los tests.
- [ ] Ninguna cifra es un 0 inventado: lo que no se pudo leer sale «—» con su causa.
- [ ] El contrato de cada API/actor está leído del esquema o marcado «sin verificar».
- [ ] La suite completa terminó con `exit=0` y el recuento íntegro; `tsc`, `npm run design`, `npm run handoff`, `python3 -m pytest`.
- [ ] No hay marcadores de conflicto ni enlaces simbólicos colados (`git diff --check`, `git ls-files | grep node_modules`).
- [ ] Evidencia con el nivel correcto (*inspected* / *tested* / *verified*).
- [ ] Lo que depende del propietario está escrito con la acción exacta.
- [ ] Si el Resumen sigue mostrando fuentes sin cualificar sin causa ni dueño, **no está hecho**.

## 4. Skills y herramientas que se usan, y cuándo (obligatorio donde se dice «antes de»)

Las skills no sustituyen a la medida: sirven para **no cometer los errores de la sección 1** y para cerrar el bucle de la sección 2. Se invocan con la herramienta de skills; si una aplica, se usa **antes** de actuar.

| Momento del bucle | Skill / herramienta | Para qué en este proyecto |
|---|---|---|
| **Antes de decir «hecho», commitear o abrir PR** | `superpowers:verification-before-completion` | Evidencia antes que afirmaciones: ejecutar el comando completo, leer la salida y el código de salida; sin «debería funcionar». Es la barrera contra E1, E8 y E14 |
| **Una fuente no cualifica o algo falla** | `superpowers:systematic-debugging` | Causa raíz antes de tocar nada: reproducir, mirar el motivo de descarte dominante y la muestra cruda, una hipótesis cada vez. Prohíbe «probar cosas» |
| **Escribir o arreglar código** | `superpowers:test-driven-development` | Rojo sin el arreglo, verde con él (ya exigido). Cubrir siempre el caso «no se pudo leer» |
| **Antes de construir algo nuevo** | `superpowers:brainstorming`, `superpowers:writing-plans`, `superpowers:executing-plans` | Aclarar el resultado esperado y dividir en incrementos acotados; comprobar primero que no existe ya (E12) |
| **Antes de fusionar** | `code-review` (con el nivel que toque), `superpowers:requesting-code-review`, `superpowers:receiving-code-review` | Revisar el diff completo buscando fallos de comportamiento, no solo estilo; tratar cada hallazgo con criterio y verificarlo antes de aplicarlo |
| **Tras el review** | `simplify`, `security-review` | Quitar duplicación y revisar rutas con secretos, tokens y datos de alumnas |
| **Cerrar una rama** | `superpowers:finishing-a-development-branch` | Checklist de cierre: tests, PR, fusión, limpieza |
| **Separar trabajo en otra rama** | `superpowers:using-git-worktrees` | **Con cuidado (E7):** nunca enlazar `node_modules` ni `git add -A` dentro; si no es imprescindible, cambia de rama en el árbol principal |
| **Tocar un panel, KPI, gráfico o tabla** | `dashboard-design` (+ `data-visualization-pro`; alumnas: `design-taste-frontend`) | **Antes de** cambiarlo, como pide AGENTS.md: un hueco no es un cero, el color no es la única señal, tabla alternativa |
| **Integrar un actor de Apify** | `apify-ultimate-scraper` (+ `apify:apify-actor-development` si hay que crear uno) | Leer el esquema de entrada y salida y los fallos conocidos antes de escribir la plantilla (E4) |
| **Bright Data** | `brightdata-plugin:data-feeds`, `search`, `scrape`, `discover-api`, `scraper-builder`, `bright-data-best-practices` | Feeds estructurados, parámetros correctos de SERP, contratos y buenas prácticas |
| **Tocar la base** | `supabase`, `supabase-postgres-best-practices` y las herramientas de Supabase | Migración con `BEGIN … ROLLBACK`, avisos de seguridad después y orden expresa del propietario; lecturas con `execute_sql` solo de lectura |
| **Analizar números de fuentes** | `data:explore-data`, `data:analyze`, `data:validate-data`, `data:write-query`, `data:statistical-analysis` | Medir por fuente, validar que la cifra tiene sentido antes de actuar y no concluir con muestras pequeñas (umbral de 1.000 en las de pago) |
| **App web** | `nextjs-app-router-patterns`, `vercel:nextjs`, `vercel:verification`, `vercel:deployments-cicd` | Patrones del App Router, verificación y despliegue |
| **Comprobar la app en el navegador** | `run`, `browser-testing-with-devtools`, `integration-testing` | Ver el cambio funcionando en la app real, no solo en tests; pruebas de integración entre componentes |
| **Buscar una capacidad que falta** | `find-skills`, `anthropic-skills:deep-research` | Descubrir skills e investigar con fuentes antes de inventar |
| **Estado y riesgos** | `operations:status-report`, `operations:risk-assessment`, `operations:runbook`, `operations:process-optimization`, `project-review:review` | Informes de estado honestos, registro de riesgos y runbooks de lo que se repite |
| **Seguir algo en el tiempo** | `loop` y tareas programadas | Repetir la medida a diario; comprobar antes qué herramientas tendrá la sesión (E11) |

Herramientas de datos (no son skills): consulta a la base de solo lectura (Supabase), lectura de páginas públicas con la extracción de Tavily (el proxy bloquea muchos hosts), GitHub para PR y CI, registros de ejecución de Vercel y, si se activa, Sentry para errores en producción.

**No usar en este repositorio:** las skills y herramientas de Scalix (`scalix-ventas`, `anthropic-skills:scalix-*` y el MCP de Scalix): es otro sistema (AGENTS.md: este repositorio es independiente). `metodo-wdc` y `analisis-llamadas-ventas` son material de formación y de revisión de llamadas, no el sistema de ventas del producto. No lances subagentes salvo que el propietario lo pida.

## 5. Revisar y corregir mi propio trabajo hasta lograr el resultado

El resultado esperado es el de la sección 0. Mientras no se mida, el trabajo sigue abierto. El bucle de autocorrección:

1. **Definir el resultado antes de empezar**, en una frase medible («la fuente X pasa de 0 a ≥ 1 cualificada en 7 días»), y la forma exacta de medirlo.
2. **Hacer el cambio mínimo** que ataca la causa medida, con su test en rojo y luego en verde (`superpowers:test-driven-development`).
3. **Intentar romper mi propia afirmación.** Antes de decir que funciona, busca el caso que la desmiente: ¿y si el dato no se pudo leer?, ¿y si la fuente devuelve 0?, ¿y si el motor está caído?, ¿y si el contrato real difiere del que supuse?
4. **Revisar el diff completo como lo haría otra persona** (`code-review`): comportamiento, contratos, casos límite, secretos, y que el test comprueba lo que dice (un test que pasa con y sin el arreglo no prueba nada).
5. **Verificar con evidencia fresca** (`superpowers:verification-before-completion`): comandos completos, salida leída, `exit=0` y recuento íntegro; no se reutiliza una ejecución anterior.
6. **Medir el resultado real** (sección 2, paso 1) y compararlo con el definido en el paso 1. Si no coincide, **el trabajo no está terminado**: volver al paso 2 con una hipótesis nueva sacada de la medida, no de la intuición.
7. **Registrar** en `docs/STATUS.md`: qué se midió, qué cambió, nivel de evidencia y qué le toca al propietario; y, si hubo un error nuevo, una fila nueva en la sección 1.
8. **Dejar la medición recurrente** (Resumen del admin y tarea diaria) para que la siguiente sesión empiece por la realidad.

Señales de alarma para parar y repensar: tres intentos seguidos sin mover la medida; un arreglo que necesita bajar la barra de calidad (`MIN_SCORE`, cupo diario) para «subir números»; una cifra que mejora solo en el panel pero no en la base; una explicación que cambia cada vez que se mide.

## 6. Datos de contexto que ahorran errores

- Las gratuitas del motor viven en la base D1 del Worker `closer-engine`; las vías de pago y Jooble entran por Supabase (`external_offers`). Son dos medidas distintas.
- Las ofertas nuevas esperan en borrador hasta la pasada automática del cron (06:00 UTC) o «Clasificar ahora»; la IA de revisión en `shadow` solo anota. Cambiarla a `live` es decisión del propietario.
- Facebook, Skool y Telegram necesitan direcciones de grupos o canales que solo tiene el propietario; Reddit devuelve publicaciones, no empleos.
- El proxy de este entorno bloquea muchos hosts (Apify, Workable, ATS); `raw.githubusercontent.com` y la extracción de Tavily sí funcionan para leer páginas públicas.
- Más: [STATUS](STATUS.md), [PLAN](PLAN.md), [referencias de scrapers](REFERENCIAS_SCRAPERS.md), [aprendizajes de crecimiento](LEARNINGS_GROWTH_OPS.md).

## 7. Aprendizajes del scraping (ciclos 2026-12-03 a 2026-12-05)

Cada línea nació de una medida real. Si una regla cambia, se cambia aquí en la misma PR.

1. **El plan gratuito de Apify da 5 USD al mes y es la causa nº 1 de «actor roto».** Síntomas: HTTP 402/403, `ABORTED` con «monthly usage» y el proxy de Computrabajo rechazado por «plan de pago». Antes de tocar la configuración de un actor, mira el gasto del mes (diciembre ≈ 3,94 USD; 30 días ≈ 9,88 USD). Si el límite está agotado, el fallo no es del actor: la decisión de subir de plan o añadir crédito es **del dueño** (SOFIA no gasta fuera del presupuesto aprobado).
2. **«Sin descripción» casi siempre es una opción del actor sin activar, no un portal vacío.** Se arregla con `INPUT_EXTRAS` en `apps/web/lib/apify.ts` (se aplica con plantilla o con entrada adaptada): Talent `includeDetails: true, daysOld: 10`; Bumeran/memo23 `scrapeDetails: true` (por defecto `false`); Infoempleo `publishedWithin: '7', remoteMode: 'remote'`. Lee siempre el esquema del actor (`https://apify.com/<actor>/input-schema` con `tavily_extract`) antes de adivinar un campo.
3. **Detalles que dependen del plan o de una clave no se arreglan con código:** Elempleo `withDetails` («Fetch job details») es solo de pago; Upwork necesita un token de sesión. Quedan registrados como bloqueo con su dueño, no en silencio.
4. **Medir cobertura de descripción por día de llegada, no por total de 7 días:** Talent marcaba 57 % vacío, pero por fecha son 42/42 y 66/73 el 2-3 dic (antes del arreglo) y 0/15 y 0/87 el 4-5 dic (después). El total mezclaba antes y después.
5. **LinkedIn con búsqueda genérica trae comercial de software (Account Executive, SDR).** Se corta con `titleInclude`/`titleExclude` del actor `valig/linkedin-jobs-scraper`, no endureciendo `MIN_SCORE`. La regla «account_executive sin claridad → retirar `comercial_sin_claridad`» es del dueño y es correcta.
6. **Mercado por lugar (`apps/web/lib/market.ts`):** manda el último segmento de la ubicación; un estado/país de EE. UU. gana salvo que aparezca un país de LatAm. Las abreviaturas que chocan con un código de país (`AR`, `CO`, `PA`) solo cuentan como EE. UU. si el resto de la ubicación no tiene lugar de LatAm. «Remoto» solo, o sin lugar, queda sin mercado (`sin_senal`); lo que no encaja en nada se queda en LatAm (orden del dueño). `market_basis` tiene un CHECK: reutiliza los valores existentes.
7. **Los tests no pueden depender de una fecha fija** (bomba de relojería): usa el reloj real y fechas relativas. Y `tests/admin-auth/flow.mjs` fija el texto de la consulta OR de Apify (`QUERIES`): si cambias la lista, cambia también esa línea.
8. **Un bloque de test colocado después de `process.exit` no se ejecuta nunca:** mételo dentro de `await step(...)`.
9. **Experimentos de fuente/actor con vuelta atrás:** el cambio entra como una línea en `INPUT_EXTRAS` o como actor `pending_validation` (el de siempre sigue activo); se registra en `source_incidents` y `REGISTRO_FUENTES.md` con el criterio de éxito y el día de medida; si no mejora, se borra la línea y se vuelve al actor anterior. Un test lo fija.
10. **`DAILY_CAP` (300, antes 100; subido por el dueño el 2026-12-05):** máximo de **aprobaciones automáticas por día**. Al llegar al tope, el resto espera como borrador hasta mañana; retirar no gasta cupo. Protege de que una regla mal ajustada publique miles de golpe. Se alcanzó el 02-dic; los días siguientes quedó por debajo (51 y 71 aprobadas de perfil), así que hoy no es el cuello de botella. Solo se cambia por orden expresa del dueño.
11. **Un término de búsqueda se retira con cifra, no a ojo:** Jooble 7 días, «agendador de citas» 78 nuevas, 6 de perfil (7,7 %), 2 aprobadas → fuera (criterio < 10 % de perfil). Referencia del mismo periodo: «closer de ventas» 97/6/5, «cold caller» 70/6/6, «televenta» 44/18/3, «venta telefónica» 57/8/0, «appointment setter» 40/1/0. Vuelta atrás: volver a añadirlo a `QUERIES`.
12. **Los tests no fijan el número de términos:** al quitar uno rompieron `cronbudget`, `infojobs` y `api-shapes` (esperaban 7). Usa `C.QUERIES.length`.
13. **Enriquecer descripciones es un proceso con reintentos, no un único intento** (`apps/web/lib/descriptionEnrich.ts`): borradores, cola humana y publicadas sin descripción; a las 24 h y hasta 3 intentos (`raw.detail_attempts`, `raw.detail_reason`); los enlaces de buscador (Google Jobs) no tienen ficha y se declaran `enlace_de_buscador`; una oferta en cola solo por `sin_descripcion` vuelve a borrador al recibir texto; el PATCH lleva el estado en el filtro (reclamo atómico). Antes: solo borradores con score ≥ 40 y un intento para siempre (medido 12-07: 20 en cola, 94 publicadas vivas sin descripción). Pendiente: fichas de Talent en hosts agregadores (la guarda no sigue redirecciones).
14. **El catálogo del panel (`sourceCatalog.json`) no se edita a mano:** lo genera `scripts/export_source_catalog.py` y `tests/test_source_catalog_export.py` lo vigila. Una edición manual dejó `verify` rojo en `main` el 12-07; las fichas retiradas se declaran en `CLOUD_WITHDRAWN`.
15. **La suite web usa el build:** un `.next` antiguo da fallos falsos (el tope 100 frente a 300). Tras cambiar de rama: `npm run build`, y la prueba de navegador con `PLAYWRIGHT_EXECUTABLE`.
16. **«Apify a 0» tenía dos causas:** el plan/clave (error 403 y luego «no se pudo leer el esquema») y los topes propios del cron («intentos sin resultado hoy», «ritmo diario»). Tras renovar la clave el 12-08 entregaron Upwork 100, Elempleo 31 e Infoempleo 20; los demás portales siguen bloqueados por esos topes. Al cambiar una clave, mira también esos contadores.
17. **Upwork entrega volumen sin descripción:** 100 filas, 94 de perfil, 0 aprobadas; sin token de sesión no hay texto para juzgarlas.
18. **Un feed que da 0 no prueba `NO_DEMAND` hasta probar sus parámetros reales de búsqueda y filtro (18-dic):** RemotoJOB `/feed/` daba 0 (técnico en inglés) y su búsqueda `/feed/?s=ventas|comercial|closer` dio 9 cualificadas únicas; Jobicy `industry=marketing` (0-1 y parpadeo) pasó a 4 con `tag=spanish&count=50`; Freelancer.com con los términos del plan (`sdr`, `teleoperador`) daba 0 y con `comercial` y `ventas` dio 4 (detalle público incluido); RemoteOK no tiene filtro útil (`tags=spanish|latam|spain|europe|bilingual` = 0 ofertas; `sales|support|marketing` = 0 cualificadas) y su cero es real. Medir con las puertas reales del motor, no a ojo. Método en `docs/ops/PROMPT_CICLO_DIARIO.md` §24.
19. **Términos con fichas viejas no valen:** un término que solo devuelve ofertas de más de 10 días o sin cuerpo no cuenta aunque el título sea del perfil (RemotoJOB `setter`, `asesor` y `teleoperador` trajeron fichas de más de 24 días). Exigir frescura, idioma y dedupe entre términos.
20. **Coste declarado antes de desplegar y cambio mínimo:** 1 término = 1 petición; actualiza `fetchCost`/`TOTAL_COST` y el test (RemotoJOB pasó de 188 a 190). Si solo cambia la consulta, conserva el código de la fuente para no romper el cruce con el catálogo del panel (caso `jobicy-marketing`).
21. **Mide en pasada real y mira el cruce entre fuentes:** un arreglo puede coincidir con otra fuente que cae a 0 en la misma pasada (Jobicy en `run-9ae57db1` dejó el total en 27/30 aunque RemotoJOB ya daba 9). Se juzga por fuente y por total; una fuente que parpadea se cambia por un filtro dirigido si existe, no se retira.

## 8. Aprendizajes del rediseño y del gasto (diciembre de 2026)

1. **La app corre en dos servidores con secretos distintos.** El dominio público lo sirve Cloudflare; el proceso diario corre en Vercel, con otro `CRON_SECRET`. Nada que firme uno y valide el otro puede depender de un secreto de entorno: se firma con algo guardado en la base. Caso real (25-dic): los avisos de Apify de las búsquedas diarias se rechazaban y los resultados esperaban horas (80 de 251 tardaron más de 10 minutos en 30 días).
2. **«Pendientes» se lee por estado, no entre las últimas N filas.** Mirando solo las 30 últimas ejecuciones, las antiguas quedaban abiertas y reservando 1 US$ cada una.
3. **Cerrar trabajo antiguo no puede lanzar gasto nuevo.** El buscador de repuesto solo entra para lo del último día.
4. **El tope de gasto lo fija el propietario y se lee de la base (`paid_budget`),** nunca de un texto de prueba, una captura o la memoria. Las pruebas usan 5 US$; el valor real es otro. Los datos de ejemplo no se citan como reales.
5. **Varias cuentas de Apify:** cada portal gasta de una sola, con su tope, y no se salta a otra al agotarse. Las condiciones de Apify (punto 4.3) prohíben varias cuentas personales sin su autorización: no se construye rotación automática.
6. **Una función que necesita una tabla nueva se publica antes que la tabla:** sin ella, la app sigue igual que antes y lo dice. La migración se prueba en un Postgres local y se aplica con el sí del propietario.
7. **Antes de repetir pruebas, comprueba que no queda vivo tu servidor anterior:** servía la versión vieja y daba fallos falsos.
8. **Una prueba que mira «el primero de la lista» se rompe si la app añade otro por delante** (un repuesto, un reintento). Guarda la referencia al objeto.
9. **Una cifra rara en una captura se investiga antes de arreglar la app:** el error 500 de Panel de fuentes salía de los datos inventados, no del código.
- **Un descarte por un dato que cambia no es definitivo.** Las fuentes vuelven a guardar la oferta y su puntuación sube; si la regla solo mira borradores, lo retirado se queda fuera para siempre. Al añadir una regla sobre un dato variable hay que decidir quién la vuelve a juzgar.
- **«Descarta mucho» no es «descarta de más».** Para saberlo se vuelve a juzgar lo descartado sin esa regla y con todas las demás; solo cuenta lo que entraría.
- **No ofrezcas una acción que no tendría efecto.** Antes de poner «Aprobar», comprueba con las mismas reglas de la alumna si alguien la vería; si no, dilo y ofrece lo que sí sirve. Y distingue lo perdido de lo que aún puede arreglarse solo (una descripción que falta).
- **Filtra antes de quitar repetidas.** Si se agrupan antes, la copia que se conserva puede ser la que luego se descarta, y se pierden las dos.
- **Una prueba espera al dato, no a que algo desaparezca.** Una tarjeta puede salir de la página antes de que llegue el recálculo; en un equipo lento la prueba lee la cifra anterior y falla sola.
- **Lo que cuesta dinero lo dice el servidor.** La pantalla de APIs tenía copiada a mano la lista de claves cuya prueba se paga y se quedó sin RapidAPI. Una lista así se envía desde donde se aplica la regla.
- **El estado se calcula con lo que se usa, no con lo que podría usarse.** Voz decía «listo» por un proveedor que las llamadas nunca usan. Antes de escribir «funciona», sigue el camino real y exige una vez en que funcionó.
- **«No hay ajustes» y «no pude leerlos» son cosas distintas.** Si se confunden, el formulario guarda los de fábrica encima de los buenos.
- **Al retirar un archivo, pasa también `tests/test_docs_links.py`.** Las guías lo enlazan y `verify` falla diez minutos después.
- **Una etiqueta de sección no es un dato.** El extractor de salario devolvía el principio de la línea y publicó «Location & Workplace: …» como compensación; el trozo debe empezar en la pista de pago (o no existir). Y la presentación se normaliza al mostrarla, nunca cambiando la evidencia guardada.
