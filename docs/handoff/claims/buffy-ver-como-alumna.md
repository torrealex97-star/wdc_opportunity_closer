---
agent: buffy
status: validated
branch: feat/ver-como-alumna-20261221
pr: 288
touches: apps/web/app/admin/alumna/page.tsx, apps/web/components/AdminShell.tsx, apps/web/components/StudentOpportunities.tsx, apps/web/app/api/backend/[...path]/route.ts, apps/web/lib/adminAuth.ts, tests/admin-auth/gate.mjs, tests/admin-auth/ui.mjs, docs/STUDENT_PREVIEW.md, docs/STATUS.md
date: 2026-12-21
---
Vista previa de alumna desde el panel: `/admin/alumna` exige sesión de operador y reutiliza la pantalla y la búsqueda permitida de la alumna (`StudentOpportunities` con `preview`). El enlace «Ver la app» del panel pasa a «Ver como alumna». `/` y la búsqueda anónima siguen con la puerta de `STUDENT_LOGIN_REQUIRED`; la vista previa no muestra datos personales de una alumna ni guarda en su cuenta.
