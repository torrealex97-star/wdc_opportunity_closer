-- Prueba de comportamiento de 20261129_apify_runs_search_memory.sql. No deja datos: todo va dentro de una transacción
-- que termina en ROLLBACK. Uso: pegar el archivo completo en el SQL Editor de Supabase (o MCP `execute_sql`).
begin;

-- 1) Las tres columnas existen, son nulables y las filas viejas no se inventan un valor.
do $$ declare c int; begin
  select count(*) into c from information_schema.columns
   where table_schema = 'public' and table_name = 'apify_runs' and column_name in ('query', 'window_hours', 'items_new') and is_nullable = 'YES';
  if c <> 3 then raise exception 'FALLO: faltan columnas nulables de memoria de búsqueda (hay %)', c; end if;
  -- Solo las filas ANTERIORES a la migración (corte fijo): después de aplicarla las nuevas llevan valores legítimamente.
  if exists (select 1 from public.apify_runs where (query is not null or window_hours is not null or items_new is not null) and started_at < timestamptz '2026-11-29 00:00:00+00') then
    raise exception 'FALLO: filas anteriores a la migración con valores inventados';
  end if;
end $$;

-- 2) Una ejecución con memoria se guarda y se lee; los límites se cumplen. Necesita un actor existente (clave foránea).
do $$ declare actor uuid; begin
  select id into actor from public.apify_actors limit 1;
  if actor is null then raise notice 'AVISO: sin actores; se omite el insert de comportamiento (las columnas ya se comprobaron)'; return; end if;
  insert into public.apify_runs (actor_id, run_id, started_by, query, window_hours, items_new) values (actor, 'test-run-memory', 'test', 'closer online', 72, 0);
  if (select items_new from public.apify_runs where run_id = 'test-run-memory') is distinct from 0 then raise exception 'FALLO: items_new = 0 no se guarda como 0'; end if;
  begin insert into public.apify_runs (actor_id, run_id, started_by, window_hours) values (actor, 'test-run-bad-window', 'test', 0); raise exception 'FALLO: aceptó window_hours = 0';
  exception when check_violation then null; end;
  begin insert into public.apify_runs (actor_id, run_id, started_by, window_hours) values (actor, 'test-run-bad-window2', 'test', 241); raise exception 'FALLO: aceptó window_hours = 241 (≥ 10 días)';
  exception when check_violation then null; end;
  begin insert into public.apify_runs (actor_id, run_id, started_by, items_new) values (actor, 'test-run-bad-new', 'test', -1); raise exception 'FALLO: aceptó items_new negativo';
  exception when check_violation then null; end;
  begin insert into public.apify_runs (actor_id, run_id, started_by, query) values (actor, 'test-run-bad-query', 'test', repeat('x', 201)); raise exception 'FALLO: aceptó un término de 201 caracteres';
  exception when check_violation then null; end;
end $$;

rollback;
