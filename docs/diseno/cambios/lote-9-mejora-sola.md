# Lote 9 · Lo que la app mejora sola

**Pregunta que responde:** ¿dónde está poniendo el esfuerzo la búsqueda y qué ha cambiado?

## Qué cambia para quien administra
- En «Búsqueda automática», debajo de los portales: cuántos buscan más, cuántos siguen igual y cuáles quedan solo de prueba, con sus nombres.
- Los últimos cambios con su fecha. Los que salieron mal dicen «Marcha atrás».
- Solo informa. No hay botones: la app decide y vuelve atrás sola.

## Estados
Sin primer repaso, sin cambios, repaso antiguo y fallo de lectura se dicen con frases distintas.

## Comprobado
- **Tested:** `autotune-view.mjs` y `ui.mjs` (1440 y 390 px, sin desbordar), con datos inventados.
- **Verified (26-dic, producción):** primer repaso y barrido reales: 137 ofertas recogidas por 0,07 US$.
- **Sin comprobar:** la pantalla con el primer repaso real.
