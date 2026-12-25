# Propuesta: acceso de alumnas según su pago en Scalix (2026-12-25, reglas aprobadas)

Pedido por el propietario. **Construido y sin encender**: detalle en `docs/diseno/cambios/accesos-scalix.md`. La migración `20261226_access_sync.sql` se aplicó el 2026-12-25 con su sí. Conectar y encender lo hace él.

- **Vía:** una dirección de solo lectura en Scalix, limitada a la subcuenta de WDC y con clave propia. El MCP es para asistentes: depende de la sesión de una persona. Este repo no usa la base ni las claves de Scalix.
- **Qué viaja:** email, estado (al día, impago, devuelta, cancelada, contracargo) y días de retraso. Ni importes ni teléfonos.
- **Quién manda si hay varias ventas:** una venta activa y al día da acceso aunque otra esté cancelada.
- **Regla:** activa → alta; impago pasado el plazo → pausa; al ponerse al día → se reactiva; devolución, cancelación o contracargo → sin acceso. Se pausa, nunca se borra: conserva su progreso.
- **Seguridad:** si Scalix no responde o devuelve una lista vacía o mucho más corta, no se toca a nadie. Tope de pausas por pasada. Las cuentas puestas a mano no se tocan. Cada cambio queda con motivo y fecha.
- **Arranque:** primero en simulación, enseñando a quién daría y quitaría acceso; se enciende después de revisarlo.
- **Límite conocido:** con `STUDENT_LOGIN_REQUIRED` apagado, las oportunidades se ven sin cuenta. Pausar solo cierra el portal.
- **Decidido por el propietario:** 10 días de margen; correo automático solo a las altas nuevas; las cuentas que no están en Scalix no se tocan. En Scalix la conexión sirve para cualquier subcuenta.
