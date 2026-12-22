---
agent: buffy
status: validated
branch: feat/onboarding-alumna-20261222
pr: 291
touches: apps/web/components/StudentPortal.tsx, apps/web/app/globals.css, tests/admin-auth/ui.mjs, docs/STATUS.md, docs/DESIGN.md
date: 2026-12-22
depends_on: buffy-ver-como-alumna
---
Alta (onboarding) de alumnas en `/alumna`: pasa de un formulario largo a tres pasos cortos (nombre y ciudad; perfiles y disponibilidad; idiomas y permiso) con botón claro «Siguiente» y progreso visible. El perfil completo (vídeo, avisos, candidaturas, ofertas, tablero) queda en el portal después de guardar. Corrige el email largo que se sale de los márgenes y el desborde horizontal en móvil. No toca APIs ni datos; rama apilada sobre la vista previa de alumna (`feat/ver-como-alumna-20261221`, PR #288).
