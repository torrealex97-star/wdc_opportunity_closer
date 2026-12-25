-- Prueba de 20261226_access_sync.sql. No deja datos: todo va dentro de una transacción que termina en ROLLBACK.
begin;
do $$ declare t text; s uuid; begin
  foreach t in array array['access_sync_settings', 'student_access_log'] loop
    if to_regclass('public.' || t) is null then raise exception 'FALLO: falta %', t; end if;
    if not (select relrowsecurity from pg_class where oid = to_regclass('public.' || t)) then raise exception 'FALLO: RLS desactivado en %', t; end if;
    if has_table_privilege('anon', 'public.' || t, 'select') or has_table_privilege('authenticated', 'public.' || t, 'select')
       or has_table_privilege('authenticated', 'public.' || t, 'insert') then raise exception 'FALLO: el navegador alcanza %', t; end if;
  end loop;
  insert into public.access_sync_settings (org_id, url, secret_ciphertext, last4, updated_by) values ('test-org', 'https://ejemplo.test/x', 'x', '1234', 'test');
  if (select live or grace_days <> 10 from public.access_sync_settings where org_id = 'test-org') then raise exception 'FALLO: debe nacer en simulación y con 10 días'; end if;
  insert into public.students (org_id, email) values ('test-org', 'prueba@ejemplo.test') returning id into s;
  if (select access_by from public.students where id = s) is not null then raise exception 'FALLO: access_by debe nacer vacío'; end if;
  begin
    update public.students set access_by = 'otro' where id = s;
    raise exception 'FALLO: admite un origen desconocido';
  exception when check_violation then null; end;
  insert into public.student_access_log (org_id, student_id, action, reason) values ('test-org', s, 'pause', 'prueba');
  delete from public.students where id = s;
  if exists (select 1 from public.student_access_log where org_id = 'test-org') then raise exception 'FALLO: la baja deja historial'; end if;
end $$;
rollback;
