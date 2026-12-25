# Propuesta: acceso de alumnas según su pago en Scalix (2026-12-25, sin aprobar)

Pedido por el propietario. **Nada de esto está construido.** Toca permisos, pagos y una migración: necesita su sí.

- **Vía:** una dirección de solo lectura en Scalix, limitada a la subcuenta de WDC y con clave propia. El MCP es para asistentes: depende de la sesión de una persona. Este repo no usa la base ni las claves de Scalix.
- **Qué viaja:** email, estado (al día, impago, devuelta, cancelada, contracargo) y días de retraso. Ni importes ni teléfonos.
- **Quién manda si hay varias ventas:** una venta activa y al día da acceso aunque otra esté cancelada.
- **Regla:** activa → alta; impago pasado el plazo → pausa; al ponerse al día → se reactiva; devolución, cancelación o contracargo → sin acceso. Se pausa, nunca se borra: conserva su progreso.
- **Seguridad:** si Scalix no responde o devuelve una lista vacía o mucho más corta, no se toca a nadie. Tope de pausas por pasada. Las cuentas puestas a mano no se tocan. Cada cambio queda con motivo y fecha.
- **Arranque:** primero en simulación, enseñando a quién daría y quitaría acceso; se enciende después de revisarlo.
- **Límite conocido:** con `STUDENT_LOGIN_REQUIRED` apagado, las oportunidades se ven sin cuenta. Pausar solo cierra el portal.
- **Por decidir:** días de margen, correo automático en las altas y qué hacer con las cuentas que no están en Scalix.
