# Lote 2 · Alumnas: su día y el tablero del panel (2026-12-25)

Capturas con datos inventados en `lote-2-alumnas/`.

## Qué cambia
- **Mi progreso (alumna):** «Tu día» con tres pasos (elegir, aplicar, practicar), una sola oferta con un solo botón, su semana con los descansos marcados sin castigo, y su camino de cinco hitos con los seguimientos pendientes.
- **Celebración:** anillo de la semana, puntos reales y el siguiente paso. Ya no se cierra sola.
- **Alumnas (panel):** tablero por pasos con qué le pasa a cada una, cinco cifras, seis gráficos que filtran al tocarlos, ficha lateral, y Formación y Avisos en su pestaña. El alta pasa a «Añadir».
- **Oportunidades no cambia** (petición del propietario): frase, buscador, radar y ofertas siguen igual.

## Fallos corregidos
- **Entradas sin contar:** solo se anotaban al escribir la contraseña. En la base real, 3 de las 6 alumnas activas habían vuelto otro día sin quedar registradas. Ahora cuenta una entrada por día (`studentjourney.mjs`, `flow.mjs`), así que tampoco les llega un recordatorio por inactividad ese día. Lo anterior no se puede recuperar.
- **Prácticas perdidas en silencio:** si fallaba el guardado, la nota no llegaba al progreso y nadie lo sabía. Se reintenta una vez y, si no, se avisa (`practice.spec.ts`).
- **Semana de la celebración:** contaba los últimos siete días; ahora, de lunes a domingo como el resto.
- Prueba del panel con rojo intermitente al recargar: esperaba poco (`interactive.mjs`, `ui.mjs`).

## Comprobado de punta a punta (servicios simulados)
Una candidatura enviada desde «Tu día» suma en su semana, su camino, sus puntos, la celebración, el tablero de Alumnas y el Resumen.

## Límites
- El tablero enseña correos, no nombres; del perfil, solo si está terminado.
- No hay botón de enviar acceso a todas: lo decide el propietario.
