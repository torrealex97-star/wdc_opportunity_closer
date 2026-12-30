-- Prueba de 20261230_student_application_source.sql. No deja datos: todo va dentro de una transacción que termina en ROLLBACK.
begin;
do $$ declare a uuid := gen_random_uuid(); n int; v text; begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'student_applications' and column_name = 'offer_source') then
    raise exception 'FALLO: falta student_applications.offer_source';
  end if;
  insert into public.students (email, status) values ('fuente-a@ejemplo.test', 'invited');
  insert into auth.users (id, email, instance_id, aud, role) values
    (a, 'fuente-a@ejemplo.test', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  -- Por defecto queda null; se puede guardar un código de fuente válido del catálogo.
  insert into public.student_applications (user_id, offer_ref, offer_title, offer_url) values (a, 'job-1', 'Closer', 'https://x.test/1');
  select offer_source into v from public.student_applications where user_id = a and offer_ref = 'job-1';
  if v is not null then raise exception 'FALLO: offer_source no empieza en null'; end if;
  update public.student_applications set offer_source = 'infojobs' where user_id = a and offer_ref = 'job-1';
  select offer_source into v from public.student_applications where user_id = a and offer_ref = 'job-1';
  if v <> 'infojobs' then raise exception 'FALLO: no guarda la fuente'; end if;
  -- Un código con espacios, mayúsculas o demasiado largo no entra.
  begin
    update public.student_applications set offer_source = 'Info Jobs' where user_id = a and offer_ref = 'job-1';
    raise exception 'FALLO: admite un código no válido';
  exception when check_violation then null; end;
  -- La alumna autenticada puede leerla (va en la fila) pero no escribirla directamente.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.student_applications where user_id = a;
  if n <> 1 then raise exception 'FALLO: la alumna no lee su candidatura'; end if;
  begin
    update public.student_applications set offer_source = 'otra' where user_id = a and offer_ref = 'job-1';
    raise exception 'FALLO: la alumna puede cambiar la fuente';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
