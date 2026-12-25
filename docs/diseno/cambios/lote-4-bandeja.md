# Lote 4 · Bandeja

**Decisión de la pantalla:** ¿esta oferta la ven las alumnas o no?

## Qué cambia
- Una sola lista de dudas, ordenada por **con cuántas alumnas encaja** (antes, por puntos).
- Al lado, la ficha con lo que hace falta para decidir: por qué se duda, cómo paga, cuándo se publicó, qué cumple y el texto del anuncio.
- Aprobar o descartar con un botón o con las teclas A y D; se pasa sola a la siguiente y se puede deshacer.
- **«Falta el texto»:** la app no la enseñará hasta que llegue su descripción, que se vuelve a pedir en la pasada diaria.
- **«Ya no sirven»:** las que ninguna alumna vería aunque se aprueben (10 días o más, portal en pausa, otro idioma, sin puesto de ventas). No se pueden aprobar y se descartan juntas.
- Barras de qué se duda y cómo pagan: tocar un motivo filtra la lista.
- Las tres vistas de antes siguen debajo, plegadas; los enlaces `#quick` y `#review` abren la suya.

## Datos
- «Encaja con» usa las mismas reglas que la pantalla de la alumna (`studentOffer`), y solo cuenta perfiles completos.
- Un dato que el anuncio no trae sale como «sin confirmar», nunca como incumplido. Si no se leen los perfiles, sale «—», no 0.
- «Aprobadas/Descartadas hoy» cuenta decisiones de personas, no las automáticas, con el día de Madrid.

## Fallos encontrados
- En ordenador, Aprobar y Descartar quedaban por debajo de lo que se ve: van justo bajo el motivo de la duda (en móvil, abajo).
- La prueba de Empresas leía la fecha de revisión antes de que llegara; ahora espera el dato.
- La Bandeja ofrecía aprobar ofertas que ninguna alumna llegaría a ver. En la base real (solo lectura, 25-dic) había 59 dudas abiertas.

## Comprobado
- `inbox.mjs` 5/5, `ui.mjs` 36/36, `interactive.mjs` 18/18, `flow.mjs` 71/71, sueltas, tipos, compilación y diseño (servicios simulados).
- Sin desbordes a 1440, 1024 y 390. No se ha abierto con una sesión real.

Capturas con datos inventados: [ordenador](lote-4-bandeja/desk.png) · [móvil](lote-4-bandeja/mov.png) · [ficha en móvil](lote-4-bandeja/mov-ficha.png)
