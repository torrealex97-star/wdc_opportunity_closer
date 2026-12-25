# Lote 3 · Panel de fuentes (2026-12-25)

Capturas con datos inventados en `lote-3-panel-de-fuentes/`.

## Qué cambia
- **Una pantalla para decidir** en qué fuente invertir, cuál arreglar y cuál parar, en vez de tres tablas por tipo.
- **Cinco cifras:** ofertas buenas, aciertos, coste por buena, búsquedas que fallan (y cuántas por falta de saldo) y fuentes que dan buenas esta semana.
- **Tres gráficos:** qué compra 1 US$, gasto del mes contra el tope con su previsión, y por qué se descartan las ofertas.
- **Filtros:** 7 o 30 días, tipo, mercado, puesto y nombre. El gasto se anota por fuente: con mercado o puesto se muestra «—», no un reparto inventado.
- **Ficha de cada fuente:** motivo de la decisión, siguiente paso, buenas por día, descartes y qué búsquedas traen ofertas nuevas.

## Cómo se decide (siempre con los últimos 30 días)
| Decisión | Cuándo |
|---|---|
| Invertir más | 20 buenas o más, a 0,05 US$ o menos cada una, o gratis |
| Mantener | Da buenas a un ritmo normal |
| Arreglar | 30 recogidas o más sin ninguna buena, más de 7 días sin una buena, o más de 0,20 US$ por buena |
| Parar | De pago, 1.000 recogidas o más, y sin buenas o a más de 0,20 US$ cada una |
| Midiendo | Menos de 30 recogidas, o no se pudo leer |
| Sin estrenar | Nunca ha recogido |

Solo recomienda. No enciende, apaga ni cambia el gasto de ninguna fuente.

## Fallos corregidos
- **Falta de saldo confundida con avería:** una búsqueda que no arranca por saldo agotado se cuenta aparte (`sourceboard.mjs`, `ui.mjs`).
- **Cifras de fechas distintas mezcladas:** las fuentes del motor solo informan de su catálogo de hoy; se marcan así y no suman en las cifras del periodo.

## Límites
- Sin comprobar con la sesión real del panel.
- Las búsquedas y sus fallos solo se registran en los portales de pago lanzados desde Búsqueda automática.
