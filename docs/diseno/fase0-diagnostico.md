# Fase 0 · Diagnóstico de pantallas

Evidencia: capturas en `docs/diseno/capturas/antes/` (escritorio 1440×900 y móvil 390×844; `-desk` / `-mov`).
Prefijos: `panel-*` panel de administración (con sesión simulada y motor sin respuesta = **estado de error**), `admin-*` panel local, `alumna-*` acceso, `inicio-*` vista de alumna, `panel-summary-datos-*` Resumen con **datos inventados**.
Estado de las capturas: *inspeccionadas*. Solo el Resumen tiene captura con datos; el resto se vio en estado de error o vacío. Los estados con datos se preparan en la Fase 2, pantalla a pantalla.

## Quién usa cada pantalla y su SOP

| Pantalla | Usuaria | SOP |
|---|---|---|
| Inicio / Oportunidades, Guardadas | Alumna | «WDC: SOP diario: dónde y cómo buscar trabajos de closer en español» (Drive) |
| Práctica, Entrevistas, Revisión de llamada, Formación, Salón del éxito, Mi progreso | Alumna | sin evidencia |
| Acceso de alumnas | Alumna | sin evidencia |
| Empleadores, legales | Empresa / pública | sin evidencia |
| Resumen, Resultados por fuente | Propietaria y equipo | sin evidencia |
| Bandeja, Probar ofertas | Equipo de revisión | sin evidencia |
| Recogida y reglas, Búsqueda automática, Panel de fuentes, Fuentes, Empresas, APIs, Voz | Propietaria / técnica | sin evidencia |
| Alumnas, Correos, Criterios de práctica, Usuarios | Propietaria y equipo | sin evidencia |

Otros SOP de Drive (setting en Instagram, creadoras de contenido, show rate, impagos) son de procesos ajenos a la app: no aplican a estas pantallas.

## Puntuación 1–5

Criterios: **A** se entiende en 5 s · **B** dice qué hacer · **C** datos bien representados · **D** encaja con la marca · **E** funciona en móvil.
Los números se basan en lo visto; «≈» = estimado desde la hoja de contactos, a confirmar en Fase 2.

| Pantalla | A | B | C | D | E | Total |
|---|---|---|---|---|---|---|
| Resumen (con datos) | 3 | 3 | 2 | 4 | 3 | 15 |
| Resumen (error de motor) | 2 | 2 | 1 | 4 | 2 | 11 |
| Panel de fuentes / Fuentes | 2 | 2 | 2 | 4 | ≈2 | ≈12 |
| Bandeja | 3 | 3 | 2 | 4 | ≈2 | ≈14 |
| Recogida y reglas | 2 | 2 | 2 | 4 | ≈2 | ≈12 |
| Búsqueda automática | 3 | 3 | 3 | 4 | ≈3 | ≈16 |
| Probar ofertas | 3 | 3 | 3 | 4 | ≈3 | ≈16 |
| Empresas | 3 | 2 | 3 | 4 | ≈2 | ≈14 |
| Resultados por fuente | 2 | 2 | 1 | 4 | ≈2 | ≈11 |
| APIs | 2 | 2 | 2 | 4 | ≈2 | ≈12 |
| Voz | 2 | 2 | 2 | 4 | ≈2 | ≈12 |
| Alumnas | 3 | 3 | 2 | 4 | ≈3 | ≈15 |
| Correos | 2 | 2 | 2 | 4 | ≈2 | ≈12 |
| Criterios de práctica | 3 | 3 | 3 | 4 | ≈3 | ≈16 |
| Usuarios | 3 | 3 | 3 | 4 | ≈3 | ≈16 |
| Inicio de alumna (escritorio) | 4 | 4 | 3 | 4 | 4 | 19 |
| Inicio de alumna (móvil) | 3 | 3 | 3 | 4 | 3 | 16 |
| Acceso de alumnas | 4 | 4 | n/a | 4 | 4 | 16 |
| Guardadas, Práctica, Entrevistas, Revisión de llamada, Formación, Salón, Mi progreso | sin captura | | | | | pendiente |
| Empleadores, legales | sin captura revisada | | | | | pendiente |

Las siete secciones de alumna tras el acceso necesitan sesión de alumna simulada: pendiente para la primera tanda de la Fase 2.

## Orden por impacto y tandas pequeñas

1. **Tanda 1 (propietaria, lo que se mira cada día):** Resumen · aviso de motor único y reutilizable (afecta a 15 pantallas) · Resultados por fuente.
2. **Tanda 2 (fuentes):** Panel de fuentes · Fuentes · Recogida y reglas · APIs · Voz.
3. **Tanda 3 (equipo y alumnas):** Alumnas · Correos · Bandeja · Probar ofertas · Usuarios · Criterios de práctica.
4. **Tanda 4 (alumna):** Inicio y móvil · Guardadas · Práctica · Formación · Mi progreso · Salón.

Cada tanda = una rama = un PR. La tanda 1 espera aprobación de la propietaria antes de fusionar.

## Pantalla elegida para las propuestas: Resumen del panel

Hoy (con datos inventados): `capturas/antes/panel-summary-datos-desk.png`.
- **A · «La respuesta primero»** — `propuestas/A.png` (fuente `A.html`): titular «Vais 14 de 20. Faltan 6.», camino de 20 puntos, un único bloque «Lo siguiente» con un solo botón, cuatro cifras sin cajas.
- **B · «Camino a 20»** — `propuestas/B.png` (fuente `B.html`): medidor semicircular con el 14, lista numerada de qué hacer (una acción principal), fuentes gratuitas en 15 casillas con la meta marcada y tabla «Hoy y dinero».

Ambas: paleta y tipografías actuales, sin hex nuevos, texto equivalente a cada gráfico, cifras inventadas (no son datos reales). Las dos son maquetas HTML; no hay código de la app tocado.
