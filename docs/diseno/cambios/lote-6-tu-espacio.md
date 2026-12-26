# Lote 6 · Lo que quedaba de «Tu espacio» y Guardadas

**Decisión de la pantalla:** ¿qué busco, qué me falta para aplicar y a cuál aplico?

## Qué cambia para la alumna
- **Primer día:** en vez de un muro de casillas, puesto e idiomas con un toque, nombre y ciudad. Disponibilidad, vídeo y voz son opcionales y van plegados.
- **Más ofertas para ti:** la misma tarjeta que en Oportunidades (lugar, pago, fecha), con por qué encaja y «Preparar candidatura». Cuatro de entrada y un botón para verlas todas.
- **Datos para aplicar:** cuatro bloques, y cada uno dice qué le falta.
- **Avisos por email:** un interruptor que se guarda al tocarlo. Sigue apagado por defecto y con el texto del permiso a la vista.
- **Guardadas:** vacía, lleva a ver ofertas.

## Fallos corregidos
- Una oferta guardada que salía del catálogo desaparecía sin decir nada. Ahora se dice y se puede quitar.
- «Más ofertas para ti» eran títulos en lista, contra la decisión del propietario de enseñar siempre tarjetas con detalle.
- Un campo mal escrito dentro de un bloque plegado abre su bloque: si no, el navegador no guarda ni explica por qué.

## Comprobado
- `ui.mjs` 37/37, `interactive.mjs` 18/18, `flow.mjs` 71/71 y `tests/browser`, con servicios simulados.
- **Límite conocido:** las guardadas siguen viviendo en cada navegador. Llevarlas a su cuenta necesita una tabla nueva, y eso lo aprueba el propietario.

Capturas con datos inventados: [perfil](lote-6-tu-espacio/perfil.png) · [espacio](lote-6-tu-espacio/espacio.png)
