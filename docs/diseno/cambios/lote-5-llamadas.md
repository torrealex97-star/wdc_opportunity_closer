# Lote 5 · Llamadas de práctica y entrevista

**Decisión de la pantalla:** ¿con quién hablo hoy? Una persona, un botón.

## Qué cambia para la alumna
- Práctica y Entrevistas abren con una sola recomendación en grande. Quien no ha practicado nunca empieza por el personaje más amable.
- Cada candidatura suya tiene «Ensayar entrevista»: quien entrevista conoce el anuncio y se presenta con el puesto.
- Sala de llamada propia: suena el tono, descuelgan, se habla y, al colgar, el feedback llega solo.
- Si la llamada se corta, puede seguirla donde estaba. Si no quiere hablar, «Prefiero practicar escribiendo».

## Qué cambia en la voz
- Voz expresiva de ElevenLabs y una voz de España distinta para cada personaje, por edad y carácter (`lib/voiceCast.ts`).
- Guion escrito para hablar: frases cortas, dudas, memoria de lo dicho, resistencia que cede si ella responde bien, y final: el personaje se despide y cuelga.
- La entrevista tiene orden: presentación, caso real, número, duda, prueba breve, preguntas de ella y siguiente paso.
- «Ajá» o «vale» ya no cortan al personaje, y aguanta unos 10 segundos de silencio.

## Reglas
- La configuración del agente vive en `lib/voiceAgent.ts`. Al cambiarla se sube `AGENT_VERSION` y la app pone al día el agente antes de la siguiente llamada. No se toca en el panel de ElevenLabs.
- Si no se puede confirmar que el agente no graba, no hay llamada.
- Manda la voz elegida en Voz; si no, la del reparto; si esa no suena, otra también de España (`reserveVoice`).
- Con la cuenta gratuita de ElevenLabs no suenan las voces de España: su API no deja usar la biblioteca. Queda la voz «Default», con acento de fuera, hasta el 31-12-2026, cuando ElevenLabs la retira. Voz lo avisa y lleva a los planes.
- Una voz rechazada nunca impide poner el agente al día: se guarda sin voz, porque cada llamada manda la suya.

## Fallos corregidos
- El agente real grababa el audio y lo conservaba sin límite, en contra de lo que se promete a las alumnas. Hubo 0 llamadas.
- Cualquiera con el identificador del agente podía llamar y gastar minutos: ahora hace falta el permiso firmado por la app.
- El feedback fallaba con respuestas habladas largas y solo leía las últimas 24 intervenciones.
- Ensayar una oferta por voz no le contaba al personaje qué oferta era.
- «Crear otro» dejaba agentes repetidos: ahora el botón pone al día el que hay.
- Privacidad decía que la voz no estaba activa y el proveedor sin decidir.

## Comprobado
- Configuración del agente contrastada con los tipos oficiales del SDK de ElevenLabs (2.86.0).
- `voiceagent.mjs` 7/7, `voicecall.mjs` 5/5 (llamada completa en el navegador con ElevenLabs simulado), `ui.mjs`, `interactive.mjs`, `flow.mjs`, sueltas, tipos, compilación y diseño.
- **Sin comprobar:** una llamada real. La naturalidad y el acento hay que oírlos.

Capturas con datos inventados: [entrada](lote-5-llamadas/entrada.png) · [antes de llamar](lote-5-llamadas/antes.png) · [móvil](lote-5-llamadas/movil-entrada.png) · [llamada en móvil](lote-5-llamadas/movil-llamada.png)
