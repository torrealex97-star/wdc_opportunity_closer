# Qué dato va en cada pantalla del panel y cómo se representa

Fecha: 2026-12-25. Objetivo común: **que más alumnas apliquen, lleguen a entrevista y consigan trabajo**.
Un dato se queda solo si cambia lo que hace la persona que lo mira. Diseño: `propuestas/v3/panel.html` (datos inventados).

Origen: pantallas y código **inspeccionados**; cifras **leídas** en la base (solo lectura, 30 días). Nada está programado aún.

## Lo que enseñan los datos reales

- **Aprobadas no es lo mismo que disponibles.** De 1.469 ofertas aprobadas en 30 días, siguen vivas 601 (41 %). Hoy el panel destaca aprobadas. El dato principal debe ser **vivas**.
- **Una fuente puede parecer buena y estar parada.** Última oferta aprobada: Indeed 3-dic, Trabajos 5-dic, LinkedIn por Bright Data 30-nov. Falta **última buena**.
- **381 de 1.469 (26 %) no dicen cómo pagan.** Es lo primero que mira una closer: debe verse al revisar.
- **Coste por oferta no es el resultado final.** Con candidaturas suficientes manda **coste por entrevista**. Hoy hay 0 enviadas: esa pantalla estará casi vacía y debe decirlo.

## Pantallas diseñadas

| Pantalla | Decisión | Datos que quedan | Forma | Se quita o baja de nivel |
| --- | --- | --- | --- | --- |
| Resumen | ¿Qué hago hoy? | Alumnas en cada paso, tareas con cantidad, ofertas vivas frente a 20, nuevas por día, fuentes gratis frente a 13 de 15, gasto frente al tope | Pasos con barra, lista con detalle, medidor, barras diarias, casillas, progreso | Tarjetas sueltas, aviso de motor repetido, «aprobadas» como cifra principal |
| Bandeja | ¿Apruebo esta oferta? | Duda concreta, alumnas con las que encaja, forma de pago, antigüedad, requisitos | Lista y ficha; decidir con un toque y deshacer | Puntuación sin explicación, columnas técnicas |
| Panel de fuentes | ¿Invierto, mantengo, arreglo o paro? | Buenas de recogidas, vivas, última buena, coste por buena, decisión | Tabla con barra; ficha con aciertos por búsqueda, fallos y límites | Conexión, método y categoría, que pasan a la ficha técnica |
| Resultados por fuente | ¿Qué fuente acaba en trabajo? | Candidaturas, respuestas, entrevistas, contratadas, coste por entrevista | Tabla separada: con datos suficientes (30 candidaturas) y sin ellos; ficha con el recorrido | Tasas por 1.000 anuncios y porcentajes con pocos casos |
| Alumnas | ¿A quién ayudo ahora? | Paso, motivo del bloqueo, días sin entrar, candidaturas de la semana | Tablero por pasos; primero quien lleva más tiempo parada | Nota media y retención como cifras principales: apoyan, no deciden |
| Alumnas · Accesos | ¿Quién debe entrar? | Entran, se pausan, vuelven y siguen igual, con motivo; retrasos dentro del margen | Franja de estado, cuatro cifras y listas |  |

## Estado del rediseño

| Pantalla | Estado |
| --- | --- |
| Resumen, Resultados por fuente | Publicado (lote 1) |
| Alumnas y portal de alumna | Publicado (lote 2) |
| Panel de fuentes | Publicado (lote 3) |
| Búsqueda automática y cuentas de Apify | Hecho (lote 3) |
| Fuentes | Hecho (lote 3) |
| Empresas | Hecho (lote 3) |
| Recogida y reglas | Hecho (lote 3) |
| Bandeja | Hecho (lote 4) |
| Probar ofertas | Hecho (lote 4) |
| APIs | Hecho (lote 4) |
| Voz | Hecho (lote 4) |
| Tu espacio (alumna) | Hecho (lote 5): candidatura de hoy, un dato, tablero |
| Práctica y Entrevistas (alumna) | Hecho (lote 5): una recomendación y un botón |
| Revisión de llamada (alumna) | Hecho (lote 5): traerla, una frase y practicarla |
| Formación (alumna) | Hecho (lote 5): el curso por el que va, responder y practicarlo; avance desde su cuenta |
| Salón del éxito (alumna) | Hecho (lote 5): historia de la semana y la siguiente candidatura |
| Entrada y contraseña (alumna) | Hecho (lote 5): primera vez a la vista, una contraseña visible y entra directa |
| Perfil, más ofertas, datos para aplicar, avisos y Guardadas (alumna) | Hecho (lote 6) |
| Correos | Hecho (lote 4) |
| Criterios de práctica, Usuarios | Pendiente: el propietario prioriza voz, candidaturas y juego de las alumnas (2026-12-25) |
| «Oportunidades» de la alumna | No se toca |

## Resto de pantallas: contenido propuesto

| Pantalla | Decisión | Datos principales | Forma |
| --- | --- | --- | --- |
| Probar ofertas | ¿Qué ve una alumna con este perfil? | Ofertas visibles y motivo de las ocultas | Simulador: perfil a un lado, lista al otro |
| Recogida y reglas | ¿Qué regla descarta demasiado? | Recogidas, descartadas por regla y, de esas, las que cumplen todo lo demás | Recorrido con pérdidas y ejemplos; publicar o ajustar la búsqueda |
| Búsqueda automática | ¿Qué búsqueda cambio? | Aciertos, coste y fallos por búsqueda; próxima ejecución | Lista editable |
| Fuentes | ¿Qué está roto? | Última recogida correcta, causa del fallo, siguiente paso | Lista de averías primero |
| Empresas | ¿A qué empresa vigilo? | Vacantes vivas, última vacante, respuestas a alumnas | Lista ordenable |
| APIs | ¿Me quedo sin servicio o presupuesto? | Gasto y tope, días hasta agotarlo, claves que fallan | Barras de consumo |
| Voz | ¿Funciona y cabe en el tope? | Minutos, coste, llamadas fallidas | Barra de consumo y lista de incidencias |
| Correos | ¿A quién no le llegó? | Entregados, fallidos, alumnas sin correo de acceso | Lista de problemas primero |
| Criterios de práctica | ¿Qué debe entrenarse más? | Nota por criterio y número de prácticas | Barras horizontales |
| Usuarios | ¿Quién puede entrar? | Persona, rol, último acceso | Lista |

## Qué existe y qué falta

| Dato | Estado |
| --- | --- |
| Pasos, candidaturas y su estado | Existe |
| Vivas y última buena por fuente | Existe en la base; hay que mostrarlo |
| Aciertos por búsqueda | Parcial: se guarda desde hace poco y solo para algunas fuentes |
| Coste por entrevista | El cálculo existe; faltan candidaturas enviadas |
| Alumnas con las que encaja una oferta | El cálculo existe para una alumna; falta sumarlo. Solo contará perfiles completados |
| Oferta que solo trae una fuente | Aproximado: depende de detectar duplicados |
| Fecha de la entrevista y motivo del rechazo | **No se guardan.** Requieren cambiar la base; no aparecen en el diseño |

## Reglas

- Con menos de 30 casos se escribe «5 de 11», no un porcentaje. Para comparar fuentes hacen falta 30 candidaturas.
- Las barras empiezan en 0 y llegan al 100 % real. No se amplían para que se vean más.
- Sin dato se escribe «—»; cero es cero.
- El estado siempre lleva texto además de color.

## Ampliación v4: indicadores, gráficos y filtros

Diseño: `propuestas/v4/panel.html`. Sustituye a v3. Datos inventados que se recalculan al filtrar. Aprobado por el dueño el formato de pantalla de app; esta ampliación espera su visto bueno.

| Pantalla | Indicadores | Gráficos | Filtros |
| --- | --- | --- | --- |
| Resumen | Vivas, buenas nuevas, alumnas que aplican, candidaturas, entrevistas, contratadas | Buenas por día (gratis y pago), meta de closer en España, de alta a contrato, vivas por mercado, cobro y puesto, candidaturas por semana | Periodo, mercado, puesto, cobro, modalidad |
| Bandeja | Por decidir, aprobadas y descartadas hoy, la que más espera; por oferta, con cuántas alumnas encaja | Motivo de la duda, forma de cobro | Mercado, cobro, modalidad y motivo |
| Panel de fuentes | Buenas, aciertos, coste por buena, búsquedas que fallan, fuentes dando ofertas | Mapa de coste y rendimiento, gasto acumulado frente al tope, motivos de descarte, tendencia por fuente, aciertos por búsqueda | Periodo, gratis o pago, mercado, puesto, decisión |
| Resultados por fuente | Candidaturas, respuestas, entrevistas, contratadas, coste por entrevista | Candidaturas por semana, dónde se quedan, reparto por fila | Periodo, mercado, puesto, cobro, modalidad; comparar por cualquiera de ellos |
| Alumnas | Han entrado, aplican esta semana, candidaturas, media por alumna, paradas | Candidaturas y alumnas por semana, qué las frena, última entrada, meta de 5, de alta a contrato | Última entrada, qué le pasa, búsqueda; vista tablero o gráficos |

Las barras de mercado, cobro, puesto, motivo de duda, freno y última entrada también filtran al tocarlas.

### Límites que hay que respetar al programarlo

- La base guarda mercado, puesto, cobro, modalidad, fuente y fecha de cada oferta. Se ha comprobado que las columnas existen; no que todas estén rellenas.
- El coste se registra por fuente. Con filtro de mercado o puesto sale «—»: no se reparte a ojo.
- Las candidaturas guardan su estado actual y la fecha de envío, no la fecha de cada cambio. «Entrevistas en 30 días» significa candidaturas enviadas en ese periodo que hoy están en entrevista.
- Una candidatura cuya oferta ya se borró no se puede filtrar por mercado, puesto ni cobro. Debe contarse aparte.
- Con los datos de hoy (0 candidaturas enviadas) los gráficos de candidaturas saldrán vacíos y deben decirlo.
