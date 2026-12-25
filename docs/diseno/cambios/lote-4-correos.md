# Lote 4 · Correos

**Decisión de la pantalla:** ¿a quién no le llegó?

## Qué cambia
- Lo primero es la respuesta, y cuántas invitadas no tienen ningún correo de acceso enviado, con un botón a Alumnas.
- Cuatro cifras: a cuántas personas les ha llegado, a cuántas no, correos enviados y direcciones bloqueadas.
- Lista de personas con lo que pasó y qué hacer. Los envíos sueltos y los bloqueos quedan plegados.
- Plantillas y flujos no cambian.

## Datos
- Cuenta cómo acabó el último correo de cada persona: un fallo antiguo ya resuelto no es un problema.
- «Sin confirmar» exige una hora de margen y que el envío saliera por Resend.
- Sin leer es «no se sabe», nunca «todos llegan».

## Fallos corregidos
- Los correos que salían por la vía de reserva no quedaban en el registro.

## Comprobado
- `emailboard.mjs` 5/5, `ui.mjs` 37/37, `interactive.mjs` 18/18, `flow.mjs` 71/71, tipos, compilación y diseño (servicios simulados).
- Sin desbordes a 1440, 1024 y 390. Sin mirar con la sesión real; no se ha enviado ningún correo.

Capturas con datos inventados: [ordenador](lote-4-correos/desk.png) · [móvil](lote-4-correos/mov.png)
