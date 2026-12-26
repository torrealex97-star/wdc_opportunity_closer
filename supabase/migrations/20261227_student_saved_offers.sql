-- Ofertas guardadas de cada alumna, en su cuenta (antes solo en cada navegador). Aditiva: no toca ninguna tabla existente.
-- Guarda únicamente la referencia de la oferta, nunca datos personales. Solo accede la clave de servicio: el servidor saca el
-- `user_id` de la sesión. La baja de la cuenta borra sus filas.
-- Prueba: `tests/db/student_saved_offers.sql` (BEGIN…ROLLBACK). Reversión: drop table public.student_saved_offers;
create table if not exists public.student_saved_offers (
  user_id uuid not null references auth.users (id) on delete cascade,
  org_id text not null default 'cloud-wdc',
  offer_ref text not null check (char_length(offer_ref) between 1 and 64),
  created_at timestamptz not null default now(),
  primary key (user_id, offer_ref)
);
alter table public.student_saved_offers enable row level security;
revoke all on public.student_saved_offers from anon, authenticated;
grant select, insert, update, delete on public.student_saved_offers to service_role;
