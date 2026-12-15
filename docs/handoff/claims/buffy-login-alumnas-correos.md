---
agent: buffy
status: validated
branch: feat/login-alumnas-accesos-correos
pr: 260
touches: apps/web/app/api/admin/students/route.ts, apps/web/app/api/admin/emails/, apps/web/app/api/student/auth/recover/route.ts, apps/web/app/api/student/session/route.ts, apps/web/app/globals.css, apps/web/components/AdminShell.tsx, apps/web/components/EmailsTab.tsx, apps/web/components/StudentOpportunities.tsx, apps/web/components/StudentPortal.tsx, apps/web/components/StudentsTab.tsx, apps/web/lib/email.ts, apps/web/lib/emailTemplateStore.ts, apps/web/lib/emailTemplates.ts, apps/web/lib/engineAlert.ts, apps/web/lib/studentAlerts.ts, apps/web/lib/studentAlertsStore.ts, apps/web/lib/students.ts, apps/web/lib/supabaseAuth.ts, tests/admin-auth/flow.mjs, tests/admin-auth/mock-services.mjs, tests/admin-auth/email-templates.mjs, tests/admin-auth/run.sh, tests/admin-auth/ui.mjs, tests/db/email_templates.sql, tests/engine/revision.mjs, supabase/migrations/20261215_email_templates.sql
date: 2026-12-15
---
Despliegue en producción del login de alumnas, los accesos por CSV y el editor de correos con Resend.
No cambia `STUDENT_LOGIN_REQUIRED`, no envía correos masivos y no toca a las 50 alumnas del CSV.
