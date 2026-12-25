# Lote 4 · Probar ofertas

**Decisión de la pantalla:** ¿qué ve una alumna con este perfil, y qué le impide ver el resto?

## Qué cambia
- A un lado eliges un perfil inventado (qué busca, idioma, ciudad, mercado, modalidad y días); al otro ves al momento lo que vería, ordenado por encaje.
- «Por qué no ve el resto»: cada oferta publicada que no vería, con su motivo. Tocar un motivo enseña esas ofertas.
- **Tarjetas, no títulos** (corrección del propietario, 25-dic): cada oferta sale con la misma tarjeta que ve la alumna —empresa, puesto, sueldo, lugar, modalidad, fecha y avisos—, más un trozo del anuncio y por qué encaja. «Leer más» abre el texto ahí mismo.
- La Bandeja y los motivos usan una tarjeta breve: cobro, lugar, modalidad, fecha y dos líneas del anuncio.
- Cuatro cifras: cuántas vería, de esta semana, con sueldo publicado y cuántas no.
- El catálogo completo del motor sigue debajo, plegado, con sus filtros y su descarga.

## Datos
- Usa la misma puerta que la app de alumnas (`studentVerdict`), no una copia. Vistas y ocultas suman todo lo publicado.
- La ciudad ordena, no oculta: igual que en «Para ti».
- Si el motor propio no responde, se dice. Si falla la lectura, sale el error, no un cero.
- Cambiar el perfil no vuelve a leer la base durante un minuto; «Actualizar» sí.

## Fallo corregido en la app de alumnas
- Las repetidas se quitaban antes de mirar fecha y puesto: una copia vieja con más puntos tapaba la fresca y no se veía ninguna. En la base real (solo lectura, 25-dic) había 3 ofertas ocultas así. Ahora se filtra primero.

## Comprobado
- `preview.mjs` 6/6, `ui.mjs` 37/37, `interactive.mjs` 18/18, `flow.mjs` 71/71, sueltas, tipos, compilación y diseño (servicios simulados).
- Sin desbordes a 1440, 1024 y 390. No se ha abierto con una sesión real.

Capturas con datos inventados: [ordenador](lote-4-probar-ofertas/desk.png) · [un motivo](lote-4-probar-ofertas/motivo.png) · [móvil](lote-4-probar-ofertas/mov.png)
