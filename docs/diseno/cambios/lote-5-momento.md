# Lote 5 · Repetir un momento

**Decisión de la pantalla:** ¿qué cambio ahora mismo? Una frase, y volver a intentarlo.

## Qué cambia para la alumna
- El feedback enseña un solo momento: lo que le dijo el personaje, lo que contestó ella y cómo podría sonar.
- «Repetir desde aquí» vuelve a esa frase. Hablando, el personaje la dice otra vez; escribiendo, el chat queda en ese punto.
- La nota, los criterios y las listas quedan plegados en «Ver mi nota y el detalle».
- Un solo botón principal: con nota baja, repetir el momento; con nota buena, aplicar.

## Reglas
- La frase citada tiene que ser suya y literal. Si el modelo la inventa, se descarta y se ve el feedback de antes.
- El feedback tras repetir puntúa la conversación entera, no solo el trozo nuevo.
- En «Tus últimas prácticas» se lee el momento, pero no se repite: lo hablado no se guarda.

## Fallo corregido
- El feedback tenía 900 tokens de respuesta para hasta ocho criterios con nota, cita y mejora: podía llegar cortado y perderse entero. Ahora tiene 2.000.

## Comprobado
- `retrymoment.mjs` 4/4 y `voicecall.mjs` 6/6 (repetir en la llamada, un solo botón principal y que cabe en el móvil), con servicios simulados.
- **Sin comprobar:** con el modelo y la voz reales.

Capturas con datos inventados: [ordenador](lote-5-momento/feedback.png) · [móvil](lote-5-momento/movil.png)
