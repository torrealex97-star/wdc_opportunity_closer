-- Flujos de correo, eventos de entrega, supresiones y preferencias de recordatorios. Aditiva.
-- Solo la clave de servicio accede a estas tablas (RLS activada y sin políticas).
--
--  · email_flows: interruptores por organización para los flujos opcionales. La ausencia de fila usa
--    el valor por defecto del código (bienvenida y aviso del motor activos; recordatorios apagados).
--  · email_events: eventos del webhook de Resend (entregado, rebote, queja) para medir salud real.
--  · email_suppressions: direcciones bloqueadas tras un rebote duro o una queja; ningún envío les sale.
--  · student_email_prefs: consentimiento propio y revocable para recordatorios de práctica.
--
-- Reversión: drop table if exists public.student_email_prefs; drop table if exists public.email_suppressions;
-- drop table if exists public.email_events; drop table if exists public.email_flows;

create table if not exists public.email_flows (
  org_id text not null default 'cloud-wdc',
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  enabled boolean not null default false,
  delay_days integer check (delay_days is null or delay_days between 1 and 30),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (org_id, key)
);
alter table public.email_flows enable row level security;
revoke all on table public.email_flows from anon, authenticated;

create table if not exists public.email_events (
  id text primary key,
  org_id text not null default 'cloud-wdc',
  provider_id text,
  event_type text not null check (char_length(event_type) between 3 and 80),
  recipient text check (recipient is null or char_length(recipient) <= 320),
  occurred_at timestamptz,
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists email_events_created_idx on public.email_events (org_id, created_at desc);
create index if not exists email_events_provider_idx on public.email_events (org_id, provider_id);
alter table public.email_events enable row level security;
revoke all on table public.email_events from anon, authenticated;

create table if not exists public.email_suppressions (
  org_id text not null default 'cloud-wdc',
  email text not null check (char_length(email) between 3 and 320),
  reason text not null check (reason in ('bounce', 'complaint', 'manual')),
  detail text check (detail is null or char_length(detail) <= 500),
  created_by text,
  created_at timestamptz not null default now(),
  primary key (org_id, email)
);
alter table public.email_suppressions enable row level security;
revoke all on table public.email_suppressions from anon, authenticated;

create table if not exists public.student_email_prefs (
  org_id text not null default 'cloud-wdc',
  user_id uuid not null,
  reminders_opted_in_at timestamptz,
  reminders_opt_in_version text check (reminders_opt_in_version is null or char_length(reminders_opt_in_version) between 1 and 40),
  updated_at timestamptz not null default now(),
  primary key (org_id, user_id),
  check (reminders_opted_in_at is null or reminders_opt_in_version is not null)
);
alter table public.student_email_prefs enable row level security;
revoke all on table public.student_email_prefs from anon, authenticated;
