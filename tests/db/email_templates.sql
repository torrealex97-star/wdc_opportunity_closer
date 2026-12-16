-- Prueba de comportamiento de email_templates / email_template_versions / email_log con BEGIN…ROLLBACK.
-- Espera RLS_OK en la salida. Se ejecuta con execute_sql contra el proyecto real (sin dejar datos).

begin;

do $$
declare
  n int;
begin
  -- 1) Las tres tablas existen y tienen RLS activo.
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname = 'public' and c.relname in ('email_templates', 'email_template_versions', 'email_log') and c.relrowsecurity;
  if n <> 3 then raise exception 'RLS no activo en las tres tablas (%)', n; end if;

  -- 2) anon y authenticated no tienen privilegios.
  select count(*) into n from information_schema.role_table_grants
   where table_schema = 'public' and table_name in ('email_templates', 'email_template_versions', 'email_log')
     and grantee in ('anon', 'authenticated');
  if n <> 0 then raise exception 'hay privilegios para anon/authenticated (%)', n; end if;

  -- 3) Alta, versión y registro; longitudes y checks rechazan basura.
  insert into public.email_templates (org_id, key, subject, preheader, html, text_body, updated_by)
  values ('cloud-wdc', 'recovery', 'Asunto', 'Previo', '<p>Hola</p>', 'Hola', 'prueba@test.dev');
  insert into public.email_template_versions (org_id, template_key, subject, preheader, html, text_body, saved_by)
  values ('cloud-wdc', 'recovery', 'Asunto', 'Previo', '<p>Hola</p>', 'Hola', 'prueba@test.dev');
  insert into public.email_log (org_id, template_key, recipient, subject, kind, status, detail)
  values ('cloud-wdc', 'recovery', 'alumna@test.dev', 'Asunto', 'test', 'sent', 'Enviado.');
  select count(*) into n from public.email_templates where org_id = 'cloud-wdc' and key = 'recovery';
  if n <> 1 then raise exception 'no se guardó la plantilla'; end if;

  begin
    insert into public.email_templates (org_id, key, subject, html) values ('cloud-wdc', 'bad key', 'x', 'x');
    raise exception 'debió rechazar clave inválida';
  exception when check_violation then null;
  end;
  begin
    insert into public.email_log (org_id, template_key, recipient, subject, kind, status) values ('cloud-wdc', 'recovery', 'a@b.c', 'x', 'otro', 'sent');
    raise exception 'debió rechazar kind inválido';
  exception when check_violation then null;
  end;
  begin
    insert into public.email_templates (org_id, key, subject, html) values ('cloud-wdc', 'recovery', 'x', 'x');
    raise exception 'debió rechazar duplicado (org, key)';
  exception when unique_violation then null;
  end;
end $$;

rollback;

select 'RLS_OK' as result;
