# Lote 4 · APIs

**Decisión de la pantalla:** ¿me quedo sin servicio o sin presupuesto?

## Qué cambia
- Una sola lista con todas las APIs. Primero lo que pide atención (clave que falla, tope agotado, tope que no llega a fin de mes, gasto sin leer), después lo que va bien y al final lo que no tiene clave.
- Cada una con su barra: gastado de su tope. Al tocarla, su ficha: cambiar el tope, pegar la clave, probarla o borrarla.
- Cuatro cifras: gastado este mes del tope común, previsto a fin de mes, claves que fallan y cuáles se quedan sin tope.
- Antes había que cruzar una tabla de gasto con dieciséis cajas de claves. Objetivo diario, rendimiento por proveedor, ofertas por fuente y salud del motor quedan plegados debajo y solo leen al abrirse.

## Datos
- El tope que manda es el común (todas las APIs y todas las cuentas de Apify juntas), el mismo que corta las búsquedas; no la suma de topes.
- Previsto = gasto del mes entre los días transcurridos, por los días del mes. Es una regla de tres, no una promesa. El primer día cuenta como un día entero.
- Sin leer es «—», nunca cero. Claves y gasto se leen por separado: si uno falla, el otro sigue.
- Groq, OpenAI, voz y correo no tienen gasto medido aquí: solo se enseña el estado de su clave.
- «Clave válida» es el resultado de la última prueba, con su fecha; no se prueba sola.

## Fallo corregido
- Probar la clave de RapidAPI gasta y solo puede el propietario, pero la pantalla no avisaba ni desactivaba el botón. La lista estaba copiada a mano; ahora la dice el servidor.

## Comprobado
- `apiboard.mjs` 4/4, `ui.mjs` 37/37, `interactive.mjs` 18/18, `flow.mjs` 71/71, sueltas, tipos, compilación y diseño (servicios simulados).
- Sin desbordes a 1440, 1024 y 390. No se ha abierto con una sesión real.

Capturas con datos inventados: [ordenador](lote-4-apis/desk.png) · [ficha en móvil](lote-4-apis/ficha.png) · [móvil](lote-4-apis/mov.png)
