---
agent: buffy
status: validated
branch: feat/ver-como-alumna-20261221
pr: 288
touches: apps/web/app/admin/alumna/page.tsx, apps/web/app/page.tsx, apps/web/components/AdminShell.tsx, apps/web/components/StudentOpportunities.tsx, apps/web/components/StudentPortal.tsx, apps/web/lib/adminAuth.ts, apps/web/lib/studentAuth.ts, apps/web/app/api/backend/[...path]/route.ts, apps/web/app/api/student/session/route.ts, apps/web/app/api/student/progress/route.ts, apps/web/app/api/student/profile/route.ts, apps/web/app/api/student/application-profile/route.ts, apps/web/app/api/student/applications/route.ts, apps/web/app/api/student/matches/route.ts, apps/web/app/api/student/alerts/route.ts, apps/web/app/api/student/reminders/route.ts, apps/web/app/api/student/challenges/route.ts, apps/web/app/api/student/voice/route.ts, apps/web/app/api/student/voice/consent/route.ts, apps/web/app/api/student/voice/session/route.ts, apps/web/app/api/student/voice/session/end/route.ts, apps/web/app/api/student/activity/route.ts, apps/web/app/api/student/answer-assistant/route.ts, tests/admin-auth/gate.mjs, tests/admin-auth/ui.mjs, docs/STUDENT_PREVIEW.md, docs/STATUS.md
date: 2026-12-21
---
Vista previa de alumna desde el panel: `/admin/alumna`, `/` y `/alumna` aceptan una sesión de operador cuando no hay sesión de alumna y muestran todas las pantallas (oportunidades, progreso, práctica, formación, salón, portal de perfil) con el aviso «Vista previa de alumna». Las lecturas devuelven el estado vacío real de una alumna nueva sin leer datos de alumnas reales; todas las escrituras se rechazan con 403 y no guardan nada. El panel enlaza con «Ver como alumna». `/` sin sesión sigue redirigiendo a `/alumna` y la búsqueda y las APIs sin sesión siguen respondiendo 401 cuando `STUDENT_LOGIN_REQUIRED=true`.
