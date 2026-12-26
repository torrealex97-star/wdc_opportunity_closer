# Lote 8 · Ver como alumna, y todas las ramas en una

**Para qué:** ver desde el panel lo mismo que ve una alumna, sin tocar la cuenta de nadie, y dejar `main` como única versión.

## Qué cambia
- En el panel, «Ver como alumna» abre la app en vista previa. En «Tu espacio» se elige entre el primer día y el espacio de después.
- Aquí no se guarda nada en la cuenta de ninguna alumna: las lecturas salen vacías y las escrituras se rechazan (403).

## Ramas revisadas
- **#288 «Ver como alumna»:** unida entera, adaptada a las pantallas nuevas.
- **#256, #255 y #212 (Next 16.5.3, OpenNext 1.21.2, @types/react 19.3.4):** unidas a la vez, porque comparten el archivo de versiones y OpenNext 1.21 pide Next 16.5.2 o más.
- **#291 «alta en tres pasos»:** no se une. Lo que pedía (rápida, sin salirse, con un botón claro) ya lo hace «perfil en un minuto» del lote 6.
- **#289 (motor):** cerrada antes por el propietario; no se reabre sin su decisión.

## Fallos corregidos al unir
- La vista previa renovaba la sesión del panel y no la devolvía: el operador podía quedarse fuera. Ahora cada respuesta la entrega (`gate.mjs`).
- Una envoltura para bloquear los controles descolocaba las columnas de «Tu espacio». Solo existe en la vista previa y no ocupa sitio (`ui.mjs` mide la columna).

## Comprobado
- **Tested**, con servicios simulados: interfaz 37, práctica 18, flujo 71, puerta 6, unidades 161 y navegador 65; empaquetado de Cloudflare y subida en seco.
- **Sin comprobar:** la vista previa con una sesión real del panel.
