# Lote 5 · Entrada y contraseña

**Decisión de la pantalla:** ¿ya tengo contraseña o es mi primera vez?

## Qué cambia para la alumna
- «¿Es tu primera vez? Crear mi contraseña» tiene su propio botón. «¿Has olvidado tu contraseña?» se queda con ese texto exacto, porque los correos lo citan.
- La contraseña se puede ver mientras se escribe, así que ya no se repite.
- Tras pedir el enlace, una pantalla dice a qué email va y qué hacer si no llega.

## Fallos corregidos
- Al crear la contraseña había que volver a escribir email y contraseña. Ahora entra directa, por el mismo acceso y con las mismas comprobaciones.
- Un enlace caducado la devolvía al formulario de entrar, donde no podía hacer nada. Ahora va a pedir otro.
- Un enlace ya usado dejaba un aviso en rojo sobre un formulario que ya no servía. Ahora también ofrece pedir otro.

## Comprobado
- `ui.mjs` 37/37 (alta completa desde el móvil, enlace caducado, primera vez) y `flow.mjs` 71/71, con servicios simulados.
- **Sin comprobar:** el correo real y una cuenta real.

Capturas: [entrar](lote-5-entrada/entrar-movil.png) · [contraseña](lote-5-entrada/clave-movil.png)
