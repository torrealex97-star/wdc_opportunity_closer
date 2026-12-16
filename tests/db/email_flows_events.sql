-- Prueba de comportamiento de email_flows / email_events / email_suppressions / student_email_prefs con BEGIN…ROLLBACK.
-- Espera RLS_OK en la salida. Se ejecuta con execute_sql contra el proyecto real (sin dejar datos).

begin;

do $$
declare
  n int;
  uid uuid := gen_random_uuid();
begin
  -- 1) Las cuatro tablas existen y tienen RLS activo.
  select count(*) into n from pg_class c join pg_namespace s on s.oid = c.relnamespace
   where s.nspname = 'public' and c.relname in ('email_flows', 'email_events', 'email_suppressions', 'student_email_prefs') and c.relrowsecurity;
  if n <> 4 then raise exception 'RLS no activo en las cuatro tablas (%)', n; end if;

  -- 2) anon y authenticated no tienen privilegios.
  select count(*) into n from information_schema.role_table_grants
   where table_schema = 'public' and table_name in ('email_flows', 'email_events', 'email_suppressions', 'student_email_prefs')
     and grantee in ('anon', 'authenticated');
  if n <> 0 then raise exception 'hay privilegios para anon/authenticated (%)', n; end if;

  -- 3) Flujos: alta, actualización y validación del retardo.
  insert into public.email_flows (org_id, key, enabled, delay_days, updated_by)
  values ('cloud-wdc', 'reminders', true, 7, 'prueba@test.dev');
  update public.email_flows set enabled = false where org_id = 'cloud-wdc' and key = 'reminders';
  select count(*) into n from public.email_flows where org_id = 'cloud-wdc' and key = 'reminders' and enabled = false;
  if n <> 1 then raise exception 'no se guardó el flujo'; end if;
  begin
    insert into public.email_flows (org_id, key, enabled, delay_days) values ('cloud-wdc', 'prueba_delay', true, 0);
    raise exception 'debió rechazar delay_days fuera de rango';
  exception when check_violation then null;
  end;

  -- 4) Eventos: alta y deduplicación por id.
  insert into public.email_events (id, org_id, provider_id, event_type, recipient, occurred_at, detail)
  values ('evt-1', 'cloud-wdc', 'email-1', 'email.bounced', 'alumna@test.dev', now(), '{"type":"hard"}');
  begin
    insert into public.email_events (id, event_type) values ('evt-1', 'email.bounced');
    raise exception 'debió rechazar evento duplicado';
  exception when unique_violation then null;
  end;

  -- 5) Supresiones: alta y motivo válido.
  insert into public.email_suppressions (org_id, email, reason, detail, created_by)
  values ('cloud-wdc', 'alumna@test.dev', 'bounce', 'hard', 'prueba@test.dev');
  begin
    insert into public.email_suppressions (org_id, email, reason) values ('cloud-wdc', 'otra@test.dev', 'otro');
    raise exception 'debió rechazar motivo inválido';
  exception when check_violation then null;
  end;

  -- 6) Preferencias de recordatorios: alta y actualización.
  insert into public.student_email_prefs (org_id, user_id, reminders_opted_in_at, reminders_opt_in_version, updated_at)
  values ('cloud-wdc', uid, now(), 'v1-borrador', now());
  begin
    insert into public.student_email_prefs (org_id, user_id, reminders_opted_in_at, reminders_opt_in_version)
    values ('cloud-wdc', gen_random_uuid(), now(), '');
    raise exception 'debió rechazar una versión vacía';
  exception when check_violation then null;
  end;
  update public.student_email_prefs set reminders_opted_in_at = null, reminders_opt_in_version = null where org_id = 'cloud-wdc' and user_id = uid;
  select count(*) into n from public.student_email_prefs where org_id = 'cloud-wdc' and user_id = uid and reminders_opted_in_at is null;
  if n <> 1 then raise exception 'no se guardó la preferencia'; end if;
end $$;

rollback;

select 'RLS_OK' as result;
