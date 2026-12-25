# Alumnas → Accesos (2026-12-25)

Pregunta: **¿quién debe entrar, según lo que ha pagado?** Capturas con datos inventados en `accesos-scalix/`.

- Muestra quién entraría, a quién se pausaría y quién volvería, con el motivo de cada caso.
- Aparte: quién paga tarde pero sigue dentro del margen, a quién no se toca y los últimos cambios.
- **Nace en simulación.** Solo el propietario conecta, enciende, aplica o desconecta.

## Reglas (decididas por el propietario)
- Impago: 10 días de margen (se cambia en la pantalla). Al pagar, vuelve sola.
- Devolución, cancelación, contracargo o acceso retirado en ventas: se pausa. Nunca se borra.
- Alta nueva: cuenta y correo de acceso. A quien ya estaba invitada no se le escribe.
- Quien no está en Scalix no se toca. Una reserva ni da ni quita.
- Lo que el equipo cambia a mano manda, hasta que se pulse «Que siga a Scalix».

## Seguros
- Sin respuesta, lista a medias, vacía o un 30 % más corta: no se cambia a nadie y se dice.
- Más de 5 pausas de golpe (o el 15 % de las cuentas): esperan a que el propietario las confirme.
- Hasta 20 altas por pasada.

Se aplica cada día con los recordatorios de las 08:00 UTC. Cálculo en `lib/accessPlan.ts`, conexión en `lib/accessSync.ts`, pruebas en `tests/admin-auth/access.mjs`.
