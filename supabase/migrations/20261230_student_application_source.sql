-- Fuente de la oferta en la candidatura (código del catálogo, p. ej. infojobs, jobtoday, company).
-- Aditiva. Se guarda al marcar «Ya he aplicado» para que el Resumen y el marcador por fuente cuenten
-- también las ofertas del motor, que no viven en external_offers. Solo la escribe el servidor.
-- Prueba: tests/db/student_application_source.sql (BEGIN…ROLLBACK).
-- Reversión: alter table public.student_applications drop column if exists offer_source;
alter table public.student_applications add column if not exists offer_source text;
alter table public.student_applications drop constraint if exists student_applications_offer_source_check;
alter table public.student_applications add constraint student_applications_offer_source_check
  check (offer_source is null or offer_source ~ '^[a-z0-9-]{2,40}$');
comment on column public.student_applications.offer_source is
  'Código de la fuente de la oferta (catálogo externo o motor); null en filas anteriores a esta columna.';
