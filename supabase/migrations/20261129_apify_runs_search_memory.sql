-- Memoria de búsqueda por ejecución de Apify (2026-11-29, orden del propietario): saber QUÉ término y QUÉ ventana de fechas
-- se pidió y cuántas ofertas NUEVAS trajo, para no repetir lo ya recogido y probar otra fecha cuando un término se agota
-- (apps/web/lib/searchRules.ts). Tres columnas NULLABLES y aditivas: las filas anteriores quedan en null (= desconocido, no 0).
--  · query: el término enviado (≤ 200 caracteres).
--  · window_hours: la ventana de fechas pedida (1-240 h; el producto solo quiere ofertas de menos de 10 días). Null = el actor
--    no tiene campo de fechas verificado o la ejecución no la fijó.
--  · items_new: ofertas de la fuente vistas por primera vez desde que arrancó la ejecución (aproximado: cuenta todas las nuevas
--    de la fuente en ese intervalo). Null = no se pudo contar.
-- Reversible: alter table public.apify_runs drop column query, drop column window_hours, drop column items_new.
-- Prueba: tests/db/apify_runs_search_memory.sql (BEGIN…ROLLBACK).
alter table public.apify_runs
  add column if not exists query text check (query is null or char_length(query) <= 200),
  add column if not exists window_hours integer check (window_hours is null or window_hours between 1 and 240),
  add column if not exists items_new integer check (items_new is null or items_new >= 0);
