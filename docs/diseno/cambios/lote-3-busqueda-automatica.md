# Lote 3 · Búsqueda automática (2026-12-25)

Pregunta: **¿qué búsqueda cambio?** Capturas con datos inventados en `lote-3-busqueda/`.

- **Lista en vez de 27 tarjetas.** Cada portal en una fila: buenas de encontradas, tendencia, coste por buena, búsquedas sin resultado, próxima búsqueda e interruptor «Cada día».
- **Se abre por los que buscan solos.** Los apagados quedan en su pestaña. Se ordena por buenas, por baratos o por fallos.
- **Al tocar un portal:** qué rinde, sus últimas búsquedas, sus buscadores de repuesto y dos botones, «Buscar ahora» y «Probar con 10 ofertas».
- **El tope de la cuenta principal** se cambia en su fila, junto al resto de cuentas. Desaparece la tarjeta de gasto repetida y el texto de «cómo funciona».

## Fallo corregido
La pantalla juzgaba los 27 portales con las 15 últimas búsquedas de todos: uno con historial podía salir «sin probar» y su rendimiento se calculaba con dos o tres días. Ahora usa 30 días completos.

## Reglas
«Próxima» sigue la regla del proceso diario: una búsqueda con ofertas frena la siguiente 20 horas; una fallida se repite en la próxima pasada. Es orientativa, porque depende del saldo del día. Cálculos en `lib/searchBoard.ts`, prueba en `tests/admin-auth/searchboard.mjs`.
