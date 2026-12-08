-- Voz (ADR-015), segunda parte. Aditiva y reversible.
-- 1) voice_sessions: cada llamada abierta queda anotada en el servidor. Sirve para (a) boleto de un solo uso (el cierre solo vale una vez),
--    (b) una sola llamada abierta por alumna (sin saltarse el tope con varias pestañas) y (c) cobrar el tope de una llamada que nunca se cerró.
-- 2) voice_settings: precios por proveedor, voz por defecto y voz por situación, editables desde /admin (nada de gestión en el portal de alumnas).
-- Solo la clave de servicio accede (RLS activada, sin políticas).
create table if not exists public.voice_sessions (
  id uuid primary key default gen_random_uuid(),
  org_id text not null default 'cloud-wdc',
  student_id uuid not null references public.students(id) on delete cascade,
  provider text not null check (provider in ('openai_realtime_mini', 'deepgram_agent', 'openai_realtime', 'elevenlabs_agents')),
  opened_at timestamptz not null default now(),
  max_seconds integer not null check (max_seconds between 1 and 600),
  closed_at timestamptz,
  seconds integer check (seconds is null or seconds between 0 and 700)
);
create index if not exists voice_sessions_open_idx on public.voice_sessions (org_id, student_id) where closed_at is null;
create index if not exists voice_sessions_student_idx on public.voice_sessions (student_id);
alter table public.voice_sessions enable row level security;
revoke all on public.voice_sessions from anon, authenticated;

alter table public.voice_settings add column if not exists prices jsonb check (prices is null or jsonb_typeof(prices) = 'object');
alter table public.voice_settings add column if not exists default_voice_id text check (default_voice_id is null or default_voice_id ~ '^[A-Za-z0-9]{6,60}$');
alter table public.voice_settings add column if not exists voice_ids jsonb check (voice_ids is null or jsonb_typeof(voice_ids) = 'object');
