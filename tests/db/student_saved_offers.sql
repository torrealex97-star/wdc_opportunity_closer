-- Prueba de 20261227_student_saved_offers.sql. No deja datos: todo va dentro de una transacción que termina en ROLLBACK.
begin;
do $$ declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); begin
  if to_regclass('public.student_saved_offers') is null then raise exception 'FALLO: falta la tabla'; end if;
  if not (select relrowsecurity from pg_class where oid = 'public.student_saved_offers'::regclass) then raise exception 'FALLO: RLS desactivado'; end if;
  if has_table_privilege('anon', 'public.student_saved_offers', 'select') or has_table_privilege('authenticated', 'public.student_saved_offers', 'select')
     or has_table_privilege('authenticated', 'public.student_saved_offers', 'insert') then raise exception 'FALLO: el navegador alcanza la tabla'; end if;
  if not has_table_privilege('service_role', 'public.student_saved_offers', 'insert') then raise exception 'FALLO: el servidor no puede guardar'; end if;
  -- El alta en auth exige estar en la lista de alumnas.
  insert into public.students (email, status) values ('guardadas-a@ejemplo.test', 'invited'), ('guardadas-b@ejemplo.test', 'invited');
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'guardadas-a@ejemplo.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (b, 'guardadas-b@ejemplo.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.student_saved_offers (user_id, offer_ref) values (a, 'ext-1'), (b, 'ext-1');
  begin
    insert into public.student_saved_offers (user_id, offer_ref) values (a, 'ext-1');
    raise exception 'FALLO: admite la misma oferta dos veces';
  exception when unique_violation then null; end;
  begin
    insert into public.student_saved_offers (user_id, offer_ref) values (a, '');
    raise exception 'FALLO: admite una referencia vacía';
  exception when check_violation then null; end;
  delete from auth.users where id = a;
  if exists (select 1 from public.student_saved_offers where user_id = a) then raise exception 'FALLO: la baja deja guardadas'; end if;
  if not exists (select 1 from public.student_saved_offers where user_id = b) then raise exception 'FALLO: la baja borra las de otra alumna'; end if;
end $$;
rollback;
