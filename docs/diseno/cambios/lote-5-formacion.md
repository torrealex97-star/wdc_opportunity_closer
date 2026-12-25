# Lote 5 · Formación

**Decisión de la pantalla:** ¿qué clase veo ahora y qué hago cuando la termino?

## Qué cambia para la alumna
- Arriba solo está el curso por el que va: «Ver las clases» o «Ya las he visto, responder», y doce tramos que se van llenando.
- Los doce cursos son una lista en su orden. Se abre el que le toca; el resto, con un toque.
- Al aprobar, el botón principal es practicarlo: en llamada, por chat o en entrevista, según el curso.
- Fuera los textos que explicaban la pantalla y los recuentos de lecciones y recursos.

## Fallo corregido
- El avance se guardaba en el servidor pero la pantalla solo leía el navegador: en otro móvil parecía que no había hecho nada. Ahora sale de su cuenta.

## Comprobado
- `trainingprogress.mjs` 4/4 y `tests/browser/training.spec.ts` 8/8, con servicios simulados.
- **Sin comprobar:** una sesión real de alumna.

Capturas con datos inventados: [entrada](lote-5-formacion/entrada.png) · [móvil](lote-5-formacion/movil.png)
