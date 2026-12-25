-- Varias cuentas de Apify, cada una con su clave cifrada y su tope mensual. Aditiva y reversible.
-- La cuenta principal NO se mueve: sigue en `integration_connections` (clave) y `paid_budget` (tope). Un portal sin fila en
-- `apify_account_sources` usa la principal, así que aplicar esto no cambia ninguna búsqueda ni activa gasto.
-- `apify_runs.account_id` null = cuenta principal. Sin clave foránea a propósito: al borrar una cuenta, su gasto pasado no
-- puede pasar a contarse en la principal.
-- Solo accede la clave de servicio. Prueba: `tests/db/apify_accounts.sql` (BEGIN…ROLLBACK).
-- Reversión: drop table public.apify_account_sources; drop table public.apify_accounts; alter table public.apify_runs drop column account_id;
create table if not exists public.apify_accounts (
  id uuid primary key default gen_random_uuid(),
  org_id text not null default 'cloud-wdc',
  name text not null check (char_length(btrim(name)) between 2 and 60),
  secret_ciphertext text not null,
  last4 text not null check (char_length(last4) <= 4),
  apify_user_id text,
  monthly_usd numeric(10,2) not null check (monthly_usd >= 1 and monthly_usd <= 5000),
  enabled boolean not null default true,
  updated_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists apify_accounts_user_key on public.apify_accounts (org_id, apify_user_id) where apify_user_id is not null;

create table if not exists public.apify_account_sources (
  org_id text not null default 'cloud-wdc',
  source text not null,
  account_id uuid not null references public.apify_accounts (id) on delete cascade,
  updated_by text not null,
  updated_at timestamptz not null default now(),
  primary key (org_id, source)
);
create index if not exists apify_account_sources_account_idx on public.apify_account_sources (account_id);

alter table public.apify_runs add column if not exists account_id uuid;

alter table public.apify_accounts enable row level security;
alter table public.apify_account_sources enable row level security;
revoke all on public.apify_accounts from anon, authenticated;
revoke all on public.apify_account_sources from anon, authenticated;
