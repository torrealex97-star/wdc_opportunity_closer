# Lote 5 · Aplicar

**Decisión de la pantalla:** ¿qué hago ahora para enviar la siguiente?

## Qué cambia para la alumna
- «Tu espacio» abre con su candidatura de hoy, no con un formulario. Perfil, datos y avisos quedan plegados.
- Los datos para aplicar se piden de uno en uno, los fáciles primero. Cada respuesta se guarda y mejora los mensajes que aún no ha enviado.
- Al volver de la web de la empresa se le pregunta una sola cosa: «¿La has enviado?». Tiene a un toque los datos que piden los formularios.
- Al enviarla, el siguiente paso es ensayar la entrevista de esa oferta.
- El tablero solo enseña columnas con candidaturas.

## Reglas
- «Oportunidades» conserva su diseño. Solo se añade la pregunta al volver, y solo si hay sesión.
- Abrir el anuncio no es enviar: enviada es lo que ella confirma.
- Un mensaje que ella ha editado no se rehace nunca.

## Fallos corregidos
- Aplicar desde «Oportunidades» no dejaba ningún rastro: esas candidaturas no contaban para ella ni en el panel.
- Los borradores preparados antes de rellenar sus datos se quedaban con un mensaje pobre para siempre.
- Con español solo en el perfil, no se podía preparar una oferta bilingüe que sí estaba viendo.

## Datos
- Hasta hoy: 7 alumnas activas, 0 enviadas, 4 borradores, 0 formularios rellenos. El 0 de enviadas es lo registrado, no lo ocurrido: faltaba el rastro.

## Comprobado
- `applykit.mjs` 2/2, `ui.mjs` 37/37 (recorrido entero en móvil), `flow.mjs` 71/71, `interactive.mjs` 18/18, `voicecall.mjs` 5/5, sueltas, tipos, compilación y diseño (servicios simulados).
- Sin desbordes a 1360 y 390. Sin mirar con una sesión real.

Capturas con datos inventados: [ordenador](lote-5-aplicar/espacio.png) · [móvil](lote-5-aplicar/espacio-movil.png) · [al volver](lote-5-aplicar/la-has-enviado.png)
