# Lote 3 · Recogida y reglas (2026-12-25)

Pregunta: **¿qué regla descarta demasiado?** Capturas con datos inventados en `lote-3-recogida-y-reglas/`.

- **El recorrido.** De lo recogido a lo publicado, regla a regla y en el orden en que se aplican, con lo que se pierde en cada paso. Se filtra por fuente y por 7 o 30 días.
- **«Podrían valer»** es un dato nuevo: ofertas aún abiertas que cumplen todo salvo esa regla. Se miran las 60 con más puntos de cada una; en «Puntuación baja» solo cuentan las que se quedaron a 10 puntos o menos.
- **Al tocar una regla:** qué hace, ejemplos con enlace, de qué fuentes vienen y qué hacer: publicar esas ofertas (con deshacer) o ajustar la búsqueda. Si la alumna no llegaría a verlas (sin puesto, sin país o ya viejas), no se ofrece publicarlas.
- **Abre por la regla que más ofertas válidas retiene,** no por la que más quita.
- **Cinco apartados plegados** guardan lo que antes eran nueve bloques seguidos. No leen datos hasta abrirse.
- Las reglas no cambian: siguen siendo las que decidió el propietario.

## Fallos corregidos
- Una oferta retirada por pocos puntos no se volvía a juzgar aunque luego llegara al mínimo.
- En la tabla de ofertas, «Origen» y «Motivo» tenían las cabeceras cruzadas (también en la Bandeja).

Cálculos en `lib/ruleBoard.ts`; pruebas en `tests/admin-auth/rules.mjs` y `autoreview.mjs`.
