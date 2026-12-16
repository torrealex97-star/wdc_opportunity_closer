-- Plantillas de correo editables desde el panel y registro de envíos. Aditiva.
-- Solo la clave de servicio accede a las tres tablas (RLS activada y sin políticas), como el resto de
-- tablas de configuración del panel.
--
--  · email_templates: versión vigente por organización y tipo de correo. Si no hay fila, la app usa la
--    plantilla por defecto del código (no se pierde el correo por no haber guardado aún).
--  · email_template_versions: historial de lo guardado. Restaurar una versión crea una nueva, no reescribe.
--  · email_log: últimos envíos reales y de prueba (destinatario, asunto, resultado). Es best-effort: un
--    fallo al anotarlo nunca impide el envío ni lo cuenta como hecho.
--
-- Reversión: drop table if exists public.email_log; drop table if exists public.email_template_versions;
-- drop table if exists public.email_templates;

create table if not exists public.email_templates (
  org_id text not null default 'cloud-wdc',
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,30}$'),
  subject text not null check (char_length(subject) between 1 and 300),
  preheader text not null default '' check (char_length(preheader) <= 300),
  html text not null check (char_length(html) between 1 and 200000),
  text_body text check (text_body is null or char_length(text_body) <= 100000),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (org_id, key)
);
alter table public.email_templates enable row level security;
revoke all on table public.email_templates from anon, authenticated;

create table if not exists public.email_template_versions (
  id uuid primary key default gen_random_uuid(),
  org_id text not null default 'cloud-wdc',
  template_key text not null check (template_key ~ '^[a-z][a-z0-9_]{1,30}$'),
  subject text not null check (char_length(subject) between 1 and 300),
  preheader text not null default '' check (char_length(preheader) <= 300),
  html text not null check (char_length(html) between 1 and 200000),
  text_body text check (text_body is null or char_length(text_body) <= 100000),
  saved_by text,
  created_at timestamptz not null default now()
);
create index if not exists email_template_versions_key_idx
  on public.email_template_versions (org_id, template_key, created_at desc);
alter table public.email_template_versions enable row level security;
revoke all on table public.email_template_versions from anon, authenticated;

create table if not exists public.email_log (
  id uuid primary key default gen_random_uuid(),
  org_id text not null default 'cloud-wdc',
  template_key text not null check (template_key ~ '^[a-z][a-z0-9_]{1,30}$'),
  recipient text not null check (char_length(recipient) between 3 and 320),
  subject text not null check (char_length(subject) between 1 and 300),
  kind text not null default 'send' check (kind in ('send', 'test')),
  status text not null check (status in ('sent', 'failed', 'skipped')),
  detail text check (detail is null or char_length(detail) <= 500),
  provider_id text,
  created_at timestamptz not null default now()
);
create index if not exists email_log_created_idx on public.email_log (org_id, created_at desc);
alter table public.email_log enable row level security;
revoke all on table public.email_log from anon, authenticated;
