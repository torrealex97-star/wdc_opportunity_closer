# Lote 7 · Las ofertas guardadas van en la cuenta

**Para qué:** guardar desde el móvil y aplicar desde el ordenador.

## Qué cambia para la alumna
- Lo que guarda lo ve en cualquier dispositivo, y quitarlo en uno lo quita en todos.
- Lo que ya tenía guardado en el navegador se sube solo la primera vez que entra.
- «Mi progreso» cuenta las guardadas de su cuenta.

## Cómo se decide qué lista vale
- Con sesión manda la cuenta; el navegador guarda una copia. La marca `wdc_saved_offers_synced` dice que ya se subió: sin ella se suman, con ella gana la cuenta. Así una oferta quitada no resucita.
- Sin sesión o sin conexión se guarda en el navegador y se sube al volver.
- Tope de 300 por alumna. «Borrar mi perfil» y la baja de la cuenta borran las suyas.

## Fallo corregido
- Al salir quedaba en el navegador el avance de Formación (`wdc_training_quiz_best`): en un ordenador compartido lo veía la siguiente persona.

## Base de datos
- `20261227_student_saved_offers.sql`, autorizada por el propietario y aplicada el 26-12-2026 como `student_saved_offers`. Solo añade una tabla; solo accede el servidor. Prueba `tests/db/student_saved_offers.sql` pasada contra la base real y deshecha.

## Comprobado
- **Tested:** `savedoffers.mjs` 7/7, `flow.mjs` (aislamiento entre alumnas) y `ui.mjs` (dos dispositivos), con servicios simulados.
- **Sin comprobar:** una cuenta real de alumna.
