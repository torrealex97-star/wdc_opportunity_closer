-- Registro de incidencias de fuentes (SOFIA §8, orden del propietario 2026-11-30): cada fuente que no rinde tiene una incidencia con su
-- estado, causa raíz, evidencia, siguiente paso y fecha de revisión. Memoria persistente del ciclo diario; el panel «Misión» la muestra.
--  · Estados (§8.5): INVESTIGATING · BLOCKED · TECHNICAL_BLOCKER (abiertos: exigen siguiente paso y fecha de revisión) y RECOVERED ·
--    IMPROVED · NO_DEMAND · REPLACED (resueltos).
--  · Causas (§8.3): las trece de SOFIA.
--  · Una sola incidencia ABIERTA por fuente (índice único parcial); el historial no se borra: al resolverla se rellena `closed_at`.
-- Solo con clave de servicio (RLS activada y sin políticas, como el resto de tablas internas). Aditiva y reversible (drop table).
-- Prueba: tests/db/source_incidents.sql (BEGIN…ROLLBACK).
create table if not exists public.source_incidents (
  id uuid primary key default gen_random_uuid(),
  org_id text not null default 'cloud-wdc',
  source text not null check (char_length(source) between 1 and 120),
  state text not null check (state in ('INVESTIGATING', 'BLOCKED', 'TECHNICAL_BLOCKER', 'RECOVERED', 'IMPROVED', 'NO_DEMAND', 'REPLACED')),
  cause text not null check (cause in ('KEYWORD_FAILURE', 'SEARCH_SCOPE_FAILURE', 'DISCOVERY_FAILURE', 'PAGINATION_FAILURE', 'EXTRACTION_FAILURE',
    'PARSER_FAILURE', 'ACCESS_FAILURE', 'SOURCE_INACTIVE', 'DATE_VALIDATION_FAILURE', 'CLASSIFICATION_FAILURE', 'DEDUPLICATION_FAILURE',
    'STORAGE_FAILURE', 'UNKNOWN_FAILURE')),
  evidence text not null check (char_length(evidence) between 1 and 1000),
  next_step text check (next_step is null or char_length(next_step) <= 500),
  review_on date,
  opened_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text check (updated_by is null or char_length(updated_by) <= 120),
  closed_at timestamptz,
  -- Abierta = sin cerrar y en estado abierto: necesita siguiente paso y fecha de revisión (SOFIA: «toda incidencia con siguiente paso y fecha»).
  check (closed_at is not null or state not in ('INVESTIGATING', 'BLOCKED', 'TECHNICAL_BLOCKER') or (next_step is not null and review_on is not null)),
  -- Un estado abierto no puede estar cerrado.
  check (closed_at is null or state not in ('INVESTIGATING', 'BLOCKED', 'TECHNICAL_BLOCKER'))
);
create unique index if not exists source_incidents_one_open_idx on public.source_incidents (org_id, source) where closed_at is null;
create index if not exists source_incidents_review_idx on public.source_incidents (org_id, review_on) where closed_at is null;
alter table public.source_incidents enable row level security;
revoke all on public.source_incidents from anon, authenticated;
