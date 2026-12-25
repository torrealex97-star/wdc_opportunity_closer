# Cuentas de Apify (2026-12-25)

Petición del propietario: poder añadir todas las cuentas de Apify que quiera. Captura con datos inventados en `cuentas-apify/`.

- **Sin límite de cuentas.** Cada una tiene nombre, clave cifrada, tope mensual, gasto del mes y botón de pausa.
- **Cada portal gasta de una sola cuenta,** la que elige el propietario. Sin elegir, usa la principal, con el tope de siempre.
- **Sin saltos automáticos.** Al llegar al tope, o en pausa, los portales de esa cuenta esperan. Si no se puede leer la cuenta asignada, no se lanza nada.
- **Lo lanzado se recoge con la cuenta que lo pagó,** aunque el portal cambie de cuenta después. Una cuenta con búsquedas en marcha no se puede borrar.
- **Aviso en pantalla:** las condiciones de Apify (punto 4.3) prohíben usar varias cuentas personales sin su autorización.

## Para activarlo
Falta aplicar `supabase/migrations/20261225_apify_accounts.sql` con el permiso del propietario. Sin ella la app funciona igual que antes, con la cuenta principal, y no enseña el botón de añadir.
