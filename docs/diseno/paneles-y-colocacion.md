# Paneles, fuentes y gamificación: objetivo, medida y propuesta (2026-12-25)

Dirección elegida por el dueño: **propuesta B**. Diseños en `propuestas/v2/` (datos inventados). `boceto-direccion-alumna.png` es un boceto de IA: solo sirve de dirección, su marca y sus textos no son nuestros.
Nada de esto está programado todavía. Mediciones: lectura agregada en Supabase el 2026-12-25, sin datos personales.

## 1. Lo medido

### Del alta al trabajo (*verified* en la base)
| Paso | Alumnas |
|---|---|
| Dadas de alta | 51 |
| Con cuenta activa | 6 |
| Con alguna práctica en 30 días | 0 |
| Con algún borrador de candidatura | 2 (3 borradores) |
| Con candidatura enviada | 0 registradas |

Las 45 que no han entrado **no tienen usuario ni correo de acceso en el registro**. Causa en el código: el alta por lotes (`addStudents`, `lib/students.ts`) guarda sin enviar, y lo avisa. No sabemos si alguien las avisó por otra vía ni si aplican fuera de la app.

### Portales de pago de Apify, 30 días
«Buenas» = aprobadas o publicadas hoy, de closer, setter, llamada en frío o SDR. El coste es un **mínimo**: muchas ejecuciones, sobre todo las fallidas, no informan importe.

| Portal | Ejecuciones (fallos) | US$ | Nuevas | Buenas | US$ / buena | Propuesta |
|---|---|---|---|---|---|---|
| Talent | 30 (12) | 1,11 | 936 | 152 | 0,007 | Invertir, tras mirar los fallos |
| Upwork | 19 (4) | 0,84 | 903 | 40 | 0,021 | Invertir; revisar las 74 en duda |
| Trabajos | 19 (8) | 0,61 | 401 | 17 | 0,036 | Mantener y arreglar fallos |
| InfoJobs | 25 (8) | 2,00 | 505 | 52 | 0,038 | Mantener |
| Indeed | 12 (6) | 1,83 | 230 | 25 | 0,073 | Arreglar: falla la mitad |
| Infoempleo | 32 (3) | 0,92 | 484 | 12 | 0,077 | Acotar búsquedas |
| Milanuncios | 29 (8) | 0,34 | 44 | 4 | 0,085 | Menos frecuencia |
| LinkedIn | 17 (3) | 1,54 | 669 | 17 | 0,091 | Acotar búsquedas |
| Computrabajo | 28 (7) | 1,52 | 416 | 3 | 0,507 | Parar o rehacer la búsqueda |
| Elempleo | 3 (0) | 0,65 | 51 | 0 | — | Parar |
| Telegram | 2 (0) | 1,00 | sin ofertas registradas | — | — | Parar hasta saber por qué |
| Facebook | 4 (3) | 0,50 | 13 | 0 | — | Arreglar o parar |
| Laborum | 38 (15) | 0,07 | 10 | 0 | — | Parar |
| Skool | 1 (0) | 0,05 | 10 | 0 | — | Muestra insuficiente |

Total registrado: 12,98 US$ en 259 ejecuciones, 77 fallidas (30 %). Computrabajo, Elempleo, Telegram, Facebook, Laborum y Skool suman 3,79 US$ (29 %) y 3 ofertas buenas.

Otras vías, todas las aprobadas (no solo los cuatro perfiles): Google Jobs 449 de 643 (70 %), JSearch 209 de 264 (79 %), Jooble 129 de 976 (13 %), Workable 0 de 298 (21 en duda). Su coste no se ha cruzado aquí.

- **Ritmo:** 432 aprobadas en 10 días (15–24 dic) = 43 al día, frente a un objetivo guardado de 100.
- **Gratuitas del motor:** 26 de 30 con ofertas el 24-dic, con 1 sin medir (`CICLO_DIARIO.md`).
- **Incidencias:** 14 sin cerrar, todas con la revisión vencida desde el 8–10 dic.

## 2. Conclusión
El freno no es la falta de ofertas: es que las alumnas no entran y no hay candidaturas. Sin ellas tampoco se puede saber qué fuente coloca. Orden: **acceso → primera candidatura → seguimiento → inversión en fuentes según entrevistas**.

## 3. Objetivo de cada panel
| Panel | Pregunta que responde | Decisión | Cambio |
|---|---|---|---|
| Resumen | ¿Dónde se atasca la colocación? | Qué hacer hoy | Une ofertas y alumnas (`1-resumen`) |
| Resultados por fuente | ¿Qué fuente acaba en entrevistas? | Invertir o retirar | Una tabla y una acción (`3-resultados`) |
| Panel de fuentes / Fuentes | ¿Qué fuente rinde? | Invertir, mantener, arreglar, parar | `2-fuentes` |
| Búsqueda automática | ¿Qué búsqueda trae ruido? | Término, ventana, frecuencia | Tabla de acierto por búsqueda |
| Recogida y reglas | ¿Descartamos de más o de menos? | Ajustar regla | Motivo principal primero, con ejemplos |
| Bandeja | ¿Qué duda desbloquea más? | Aprobar o descartar | Ordenar por cercanía al objetivo |
| Probar ofertas | ¿Qué ve una alumna? | Corregir filtro | Vista igual a la suya |
| Empresas | ¿Quién contrata closers a menudo? | Seguir o dejar | Ordenar por ofertas buenas |
| APIs | ¿Algo está roto? | Reconectar | Solo lo roto arriba |
| Voz | ¿Se practica y cuánto cuesta? | Tope o proveedor | Coste por práctica terminada |
| Alumnas | ¿Quién necesita ayuda hoy? | A quién escribir | Grupos con un paso (`4-alumnas`) |
| Correos | ¿El correo hace que vuelvan y apliquen? | Cambiar o parar | Resultado, no solo entrega |
| Criterios de práctica | ¿La nota predice entrevistas? | Ajustar criterios | Cuando haya muestra |
| Usuarios | ¿Quién tiene acceso? | Alta o baja | Solo estética |

## 4. Motor de fuentes
**Ya existe:** reparto por ofertas aprobadas por dólar, ritmo diario, topes, buscadores de repuesto, retirada automática tras 3 fallos, objetivo diario y lista de ideas de fuentes.

**Falta:**
1. Una decisión por fuente a la vista (invertir, mantener, arreglar, parar) con su motivo.
2. Pausa por **mal rendimiento**, no solo por fallo. Regla propuesta: con ≥ 50 nuevas en 30 días y < 1 % buenas, proponer parar; con < 50, seguir midiendo.
3. Acierto por búsqueda y ajuste de término, ventana, máximo y frecuencia.
4. Aviso de incidencias vencidas.
5. Fuentes nuevas a prueba: dos por semana, 7 días, tope 0,50 US$ cada una. Primero gratuitas.
6. Cuando una fuente tenga 30 envíos, decidir por entrevistas y no por aprobadas.

**Automático con límites:** pausar, bajar frecuencia y mover dinero **dentro del tope aprobado**. Subir un tope o contratar un proveedor siempre lo decide el dueño.

## 5. Alumna: que enganche para aplicar
**Ya existe:** puntos y nivel, racha, metas semanales, logros, retos, celebración y tablero de candidaturas. Vive en «Mi progreso», lejos de las ofertas.

| Mecánica | Qué se toma de las apps que retienen | Cómo se usa aquí |
|---|---|---|
| Camino de hoy | Saber siempre el siguiente paso | Elegir, aplicar, practicar: tres pasos cortos |
| Mazo de ofertas | Una cada vez, sin lista infinita | Tarjeta con motivo de encaje y un botón |
| Meta semanal | Ver el hueco que falta | 5 candidaturas, ajustable |
| Racha con descanso | Volver cada día | Los descansos no la rompen |
| Celebración | Recompensa inmediata | Al registrar el envío, con el paso siguiente |
| Seguimiento | Motivo real para volver | «Toca seguimiento» a los 5 días |
| Hitos | Desbloqueos con sentido | Simulacro al llegar a entrevista |

**No se copia:** cuentas atrás falsas, ruletas, premios al azar, cifras inventadas ni comparación entre alumnas. Además de engañar, empujan a enviar por enviar y queman a la academia ante las empresas. Los puntos premian más la respuesta y la entrevista que el envío.

**Medida de éxito:** alumnas con al menos una candidatura enviada por semana; después, entrevistas por candidatura. El tiempo en la app no es el objetivo.

**Datos que faltan** (requieren permiso para tocar la base): ofertas guardadas en la cuenta y no en el navegador, fechas de cada cambio de estado, contratación con fecha, y días de descanso.

## 6. Tandas
1. Resumen, aviso único de motor caído y Resultados por fuente.
2. Alumnas (se adelanta: ahí está el atasco) y el inicio de la alumna.
3. Panel de fuentes, búsquedas y pruebas de fuentes nuevas.
4. Resto de paneles.

## Sin comprobar
Capturas de la alumna con sesión iniciada; versión móvil de los paneles nuevos; motivo de los fallos de Talent e Indeed; por qué Telegram no deja ofertas. Mobbin (referencias de apps) exige plan de pago: no se usó.
