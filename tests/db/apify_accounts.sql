-- Prueba de 20261225_apify_accounts.sql. No deja datos: todo va dentro de una transacción que termina en ROLLBACK.
begin;
do $$ declare t text; begin
  foreach t in array array['apify_accounts', 'apify_account_sources'] loop
    if to_regclass('public.' || t) is null then raise exception 'FALLO: falta %', t; end if;
    if not (select relrowsecurity from pg_class where oid = to_regclass('public.' || t)) then raise exception 'FALLO: RLS desactivado en %', t; end if;
    if has_table_privilege('anon', 'public.' || t, 'select') or has_table_privilege('authenticated', 'public.' || t, 'select')
       or has_table_privilege('authenticated', 'public.' || t, 'insert') then raise exception 'FALLO: el navegador alcanza %', t; end if;
  end loop;
end $$;
do $$ declare a uuid; b uuid; n int; begin
  insert into public.apify_accounts (org_id, name, secret_ciphertext, last4, apify_user_id, monthly_usd, updated_by) values ('test-org', 'Una', 'x', '1234', 'u1', 5, 'test') returning id into a;
  insert into public.apify_accounts (org_id, name, secret_ciphertext, last4, apify_user_id, monthly_usd, updated_by) values ('test-org', 'Dos', 'x', '5678', 'u2', 5, 'test') returning id into b;
  begin
    insert into public.apify_accounts (org_id, name, secret_ciphertext, last4, apify_user_id, monthly_usd, updated_by) values ('test-org', 'Repe', 'x', '1234', 'u1', 5, 'test');
    raise exception 'FALLO: admite la misma cuenta dos veces';
  exception when unique_violation then null; end;
  begin
    insert into public.apify_accounts (org_id, name, secret_ciphertext, last4, monthly_usd, updated_by) values ('test-org', 'Sin tope', 'x', '1234', 0, 'test');
    raise exception 'FALLO: admite un tope de 0';
  exception when check_violation then null; end;
  insert into public.apify_account_sources (org_id, source, account_id, updated_by) values ('test-org', 's', a, 'test');
  insert into public.apify_account_sources (org_id, source, account_id, updated_by) values ('test-org', 's', b, 'test') on conflict (org_id, source) do update set account_id = excluded.account_id;
  select count(*) into n from public.apify_account_sources where org_id = 'test-org' and account_id = b;
  if n <> 1 then raise exception 'FALLO: un portal debe tener una sola cuenta'; end if;
  delete from public.apify_accounts where id = b;
  if exists (select 1 from public.apify_account_sources where org_id = 'test-org') then raise exception 'FALLO: al borrar la cuenta, su portal no vuelve a la principal'; end if;
end $$;
rollback;
