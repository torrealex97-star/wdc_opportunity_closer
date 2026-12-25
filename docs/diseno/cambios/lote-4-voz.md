# Lote 4 · Voz

**Decisión de la pantalla:** ¿funciona, y cabe en el tope?

## Qué cambia
- Lo primero que se lee es la respuesta: «La voz funciona», «no funciona», «lista, pero sin estrenar» o «apagada», con las cuatro cosas que hacen falta (encendida, clave, agente, tope) y un botón en la que falle.
- Cuatro cifras: gastado de su tope, minutos del mes, alumnas que la usan de las que dieron permiso, y llamadas, con las de menos de 20 segundos.
- Minutos por día y lo que ha fallado, con su motivo.
- Los ajustes, al lado y cortos. Las voces de los personajes y los precios quedan plegados; la comparación de proveedores, debajo.

## Datos
- «Funciona» exige una conversación de al menos 20 segundos en los últimos 30 días. Con todo puesto y sin llamadas es «sin estrenar».
- El gasto es estimado, con el precio más alto del proveedor; no es una factura.
- Sin leer es «—» o «no se sabe», nunca cero ni «no funciona».

## Fallos corregidos
- Decía «ahora se usaría» el proveedor más barato con clave. Las llamadas de las alumnas solo van por ElevenLabs: con otra clave parecía lista sin estarlo.
- Si no se podían leer los ajustes, enseñaba los de fábrica y dejaba guardarlos encima.
- Guardar cualquier ajuste fijaba todos los precios como puestos a mano.

## Comprobado
- `voiceboard.mjs` 4/4, `ui.mjs` 37/37, `interactive.mjs` 18/18, `flow.mjs` 71/71, sueltas, tipos, compilación y diseño (servicios simulados).
- Sin desbordes a 1440, 1024 y 390. Ni sesión real ni llamada real.

Capturas con datos inventados: [ordenador](lote-4-voz/desk.png) · [no funciona](lote-4-voz/parada.png) · [móvil](lote-4-voz/mov.png)
