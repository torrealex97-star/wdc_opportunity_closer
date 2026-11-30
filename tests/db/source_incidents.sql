-- Prueba de comportamiento de 20261130_source_incidents.sql. No deja datos: todo va dentro de una transacción que termina en ROLLBACK.
-- Uso: pegar el archivo completo en el SQL Editor de Supabase (o MCP `execute_sql`). Debe terminar sin excepción.
begin;

do $$ begin
  -- 1) RLS activada y sin permisos para anon/authenticated.
  if not (select relrowsecurity from pg_class where oid = 'public.source_incidents'::regclass) then raise exception 'FALLO: RLS desactivada'; end if;
  if has_table_privilege('anon', 'public.source_incidents', 'select') or has_table_privilege('authenticated', 'public.source_incidents', 'select') then
    raise exception 'FALLO: anon/authenticated pueden leer incidencias';
  end if;

  -- 2) Una incidencia abierta con siguiente paso y revisión se guarda.
  insert into public.source_incidents (org_id, source, state, cause, evidence, next_step, review_on)
    values ('test-org', 'apify-test', 'INVESTIGATING', 'SEARCH_SCOPE_FAILURE', '0 de 241 válidas', 'Leer la salida del actor', current_date + 2);

  -- 3) Abierta sin siguiente paso o sin fecha: rechazada.
  begin insert into public.source_incidents (org_id, source, state, cause, evidence, review_on) values ('test-org', 'apify-otra', 'BLOCKED', 'ACCESS_FAILURE', '403', current_date);
    raise exception 'FALLO: aceptó una abierta sin siguiente paso'; exception when check_violation then null; end;
  begin insert into public.source_incidents (org_id, source, state, cause, evidence, next_step) values ('test-org', 'apify-otra', 'BLOCKED', 'ACCESS_FAILURE', '403', 'x');
    raise exception 'FALLO: aceptó una abierta sin fecha de revisión'; exception when check_violation then null; end;

  -- 4) Solo una abierta por fuente.
  begin insert into public.source_incidents (org_id, source, state, cause, evidence, next_step, review_on)
      values ('test-org', 'apify-test', 'BLOCKED', 'ACCESS_FAILURE', '429', 'Esperar', current_date);
    raise exception 'FALLO: aceptó dos incidencias abiertas de la misma fuente'; exception when unique_violation then null; end;

  -- 5) Estado o causa fuera de la lista: rechazados.
  begin insert into public.source_incidents (org_id, source, state, cause, evidence) values ('test-org', 'x', 'ROTA', 'UNKNOWN_FAILURE', 'e');
    raise exception 'FALLO: aceptó un estado inventado'; exception when check_violation then null; end;
  begin insert into public.source_incidents (org_id, source, state, cause, evidence) values ('test-org', 'x', 'REPLACED', 'CULPA_DE_NADIE', 'e');
    raise exception 'FALLO: aceptó una causa inventada'; exception when check_violation then null; end;

  -- 6) Al resolverla se cierra y se puede abrir otra para la misma fuente (el historial se conserva).
  update public.source_incidents set state = 'RECOVERED', closed_at = now() where org_id = 'test-org' and source = 'apify-test';
  insert into public.source_incidents (org_id, source, state, cause, evidence, next_step, review_on)
    values ('test-org', 'apify-test', 'INVESTIGATING', 'KEYWORD_FAILURE', 'vuelve a caer', 'Revisar términos', current_date + 1);
  if (select count(*) from public.source_incidents where org_id = 'test-org' and source = 'apify-test') <> 2 then raise exception 'FALLO: no se conserva el historial'; end if;

  -- 7) Un estado abierto no puede estar cerrado.
  begin update public.source_incidents set closed_at = now() where org_id = 'test-org' and source = 'apify-test' and closed_at is null;
    raise exception 'FALLO: cerró una incidencia en estado abierto'; exception when check_violation then null; end;
  raise notice 'TEST_OK';
end $$;

rollback;
