-- Accesos de alumnas según su pago en la app de ventas. Aditiva y reversible. NO cambia ningún acceso: nace en simulación.
-- `students.access_by`: null = sigue a la app de ventas; 'scalix' = la pausó la sincronización (y puede reactivarla);
-- 'manual' = lo decidió el equipo y la sincronización no la toca.
-- Solo accede la clave de servicio. Prueba: `tests/db/access_sync.sql` (BEGIN…ROLLBACK).
-- Reversión: drop table public.student_access_log; drop table public.access_sync_settings; alter table public.students drop column access_by;
create table if not exists public.access_sync_settings (
  org_id text primary key default 'cloud-wdc',
  url text not null check (url ~ '^https?://' and char_length(url) <= 300),
  secret_ciphertext text not null,
  last4 text not null check (char_length(last4) <= 4),
  live boolean not null default false,
  grace_days integer not null default 10 check (grace_days between 0 and 90),
  last_total integer check (last_total >= 0),
  last_run_at timestamptz,
  last_ok boolean,
  last_detail text check (char_length(last_detail) <= 300),
  updated_by text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.student_access_log (
  id uuid primary key default gen_random_uuid(),
  org_id text not null default 'cloud-wdc',
  -- La baja de una alumna borra también su historial.
  student_id uuid not null references public.students (id) on delete cascade,
  action text not null check (action in ('add', 'pause', 'resume')),
  reason text not null check (char_length(reason) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists student_access_log_org_idx on public.student_access_log (org_id, created_at desc);
create index if not exists student_access_log_student_idx on public.student_access_log (student_id);

alter table public.students add column if not exists access_by text check (access_by in ('scalix', 'manual'));

alter table public.access_sync_settings enable row level security;
alter table public.student_access_log enable row level security;
revoke all on public.access_sync_settings from anon, authenticated;
revoke all on public.student_access_log from anon, authenticated;
