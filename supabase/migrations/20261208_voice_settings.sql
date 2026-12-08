-- Ajustes de voz editables desde la app: interruptor, topes y agente de ElevenLabs. Aditiva y reversible (drop table).
-- Una fila por organización; sin fila manda el entorno. No guarda secretos (las claves siguen cifradas en integration_connections).
-- Solo la clave de servicio accede.
create table if not exists public.voice_settings (
  org_id text primary key default 'cloud-wdc',
  enabled boolean,
  monthly_usd numeric check (monthly_usd is null or (monthly_usd > 0 and monthly_usd <= 5000)),
  daily_minutes numeric check (daily_minutes is null or (daily_minutes > 0 and daily_minutes <= 10)),
  elevenlabs_agent_id text check (elevenlabs_agent_id is null or elevenlabs_agent_id ~ '^[A-Za-z0-9_-]{6,80}$'),
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table public.voice_settings enable row level security;
revoke all on public.voice_settings from anon, authenticated;
