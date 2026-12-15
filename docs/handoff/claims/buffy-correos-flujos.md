---
agent: buffy
status: validated
branch: feat/correos-flujos-salud
pr: 268
touches: apps/web/app/api/admin/emails/route.ts, apps/web/app/api/cron/reminders/route.ts, apps/web/app/api/email/unsubscribe/route.ts, apps/web/app/api/student/reminders/route.ts, apps/web/app/api/student/session/route.ts, apps/web/app/api/webhooks/resend/route.ts, apps/web/app/globals.css, apps/web/components/AdminShell.tsx, apps/web/components/EmailBlockEditor.tsx, apps/web/components/EmailsTab.tsx, apps/web/components/StudentPortal.tsx, apps/web/components/StudentReminders.tsx, apps/web/lib/email.ts, apps/web/lib/emailBlocks.ts, apps/web/lib/emailFlowStore.ts, apps/web/lib/emailTemplates.ts, apps/web/lib/engineAlert.ts, apps/web/lib/resendWebhook.ts, apps/web/lib/studentAlerts.ts, apps/web/lib/studentAlertsStore.ts, apps/web/lib/studentReminders.ts, apps/web/lib/studentRemindersStore.ts, apps/web/vercel.json, supabase/migrations/20261216_email_flows_events.sql, tests/db/email_flows_events.sql, tests/admin-auth/email-flows.mjs, tests/admin-auth/flow.mjs, tests/admin-auth/mock-services.mjs, tests/admin-auth/run.sh, tests/admin-auth/ui.mjs, docs/STATUS.md
date: 2026-12-15
depends_on:
---
Incremento de Correos: guardia de servidor y UI para que el aviso del motor solo vaya al propietario, editor visual por bloques con arrastrar y soltar (y HTML avanzado opcional), flujos y recordatorios editables con baja firmada y preferencia en el perfil, webhook de Resend con rebotes/quejas que bloquean direcciones, y dashboard de salud con métricas y estados «—». La migración nueva se prepara en el repo; no se aplica en Supabase real ni se cambian secretos/env sin orden expresa.
