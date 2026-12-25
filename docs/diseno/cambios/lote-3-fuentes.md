# Lote 3 · Fuentes (2026-12-25)

Pregunta: **¿qué está roto y quién lo arregla?** Capturas con datos inventados en `lote-3-fuentes/`.

- **Averías primero.** Una fila por fuente, de la más urgente a la menos: qué le pasa, su última oferta nueva, buenas de recogidas y quién tiene el siguiente paso.
- **«Se han parado»** es un dato nuevo: fuentes que traían ofertas este mes y llevan más de 3 días sin ninguna. Antes ese fallo no lo avisaba nadie.
- **Al tocar una fuente:** por qué, siguiente paso, motivos de descarte, coste y un botón que lleva a donde se arregla o la prueba.
- **Tres apartados plegados** (conectar, embudo y gasto, mantenimiento) guardan lo que antes eran nueve bloques seguidos. No leen datos hasta abrirse.
- La tabla maestra y el control de fuentes repetían la misma lista: ahora es una sola.

## Fallos corregidos
- Había botones «Ver en Fuentes» que no llevaban a ningún sitio.
- Facebook, Skool y Telegram mandaban a «Fuentes → Direcciones a vigilar»; eso está en Búsqueda automática.
- Una prueba fallida se enseñaba igual que una buena cuando el servidor respondía «no salió» sin error.

Cálculos en `lib/faults.ts`, prueba en `tests/admin-auth/faults.mjs`.
