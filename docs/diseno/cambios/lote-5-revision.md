# Lote 5 · Revisión de llamada

**Decisión de la pantalla:** ¿qué frase de mi última llamada cambio primero?

## Qué cambia para la alumna
- Pega el texto tal como lo tenga, sube el audio o pone un enlace, y pulsa un solo botón. La app separa quién habla.
- El resultado enseña qué le dijeron, qué contestó y cómo podría sonar, con «Practicarlo con …»: alguien de la misma sala con quien aún no ha hablado o con quien peor le fue.
- La nota y el detalle quedan plegados. Fuera los nombres internos de las rúbricas.

## Fallos corregidos
- Solo cabían 40 intervenciones y 16.000 letras. Ahora 400 y 40.000: unos 40 minutos.
- Al separar quién habla, el modelo tenía que reescribir la llamada entera con 1.400 tokens y llegaba cortada. Ahora solo dice dónde cambia la voz y el texto es siempre el original.
- Las llamadas largas se recortaban por el final sin avisar, justo donde está el cierre. Ahora se dice.
- El audio no usaba la clave de IA guardada en el panel y decía «no está configurado».
- Si fallaba la evaluación había que volver a subir el audio. Ya no.

## Comprobado
- `callreview.mjs` 4/4 (300 intervenciones sin etiquetas llegan enteras) y `voicecall.mjs` 8/8, con servicios simulados.
- **Sin comprobar:** una llamada real con el modelo real. Según el plan de Groq, una llamada larga puede pasar el máximo por minuto; en ese caso la app pide un tramo más corto.

Capturas con datos inventados: [entrada](lote-5-revision/entrada.png) · [móvil](lote-5-revision/movil.png)
