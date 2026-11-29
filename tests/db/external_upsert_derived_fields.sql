-- Prueba de comportamiento de 20261129_external_upsert_derived_fields.sql. No deja datos: todo va dentro de una transacción que termina en
-- ROLLBACK (incluida la propia función nueva, que se crea dentro). Uso: pegar el archivo completo en el SQL Editor (o MCP `execute_sql`).
begin;

create or replace function public.external_upsert(p_org text, p_source text, p_rows jsonb)
returns integer
language plpgsql
set search_path to ''
as $function$
declare r jsonb; n integer := 0; dup uuid; fp text;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    fp := nullif(r->>'fingerprint', '');
    dup := null;
    if fp is not null and not exists (select 1 from public.external_offers o where o.org_id = p_org and o.source = p_source and o.external_id = r->>'external_id') then
      select o.id into dup from public.external_offers o where o.org_id = p_org and o.fingerprint = fp and o.source <> p_source limit 1;
    end if;
    if dup is not null then
      update public.external_offers set last_seen_at = now(), expires_at = now() + interval '10 days',
        also_seen = (select coalesce(array_agg(distinct s), '{}') from unnest(also_seen || p_source) s) where id = dup;
    else
      insert into public.external_offers (org_id, source, external_id, title, company, location, url, salary, description, posted_at, raw,
                                          role, spain, score, fingerprint, market, market_basis, currency, apply_url, company_url, contact,
                                          remote, language, pay_model)
      values (p_org, p_source, r->>'external_id', r->>'title', r->>'company', r->>'location', r->>'url', r->>'salary', r->>'description',
              nullif(r->>'posted_at', '')::timestamptz, coalesce(r->'raw', '{}'::jsonb),
              r->>'role', (r->>'spain')::boolean, coalesce((r->>'score')::int, 0), fp,
              nullif(r->>'market', ''), nullif(r->>'market_basis', ''), nullif(r->>'currency', ''),
              nullif(r->>'apply_url', ''), nullif(r->>'company_url', ''),
              case when jsonb_typeof(r->'contact') = 'object' then r->'contact' end,
              (r->>'remote')::boolean, nullif(r->>'language', ''), nullif(r->>'pay_model', ''))
      on conflict (org_id, source, external_id) do update
        set last_seen_at = now(), expires_at = now() + interval '10 days', title = excluded.title, url = excluded.url,
            company = coalesce(excluded.company, public.external_offers.company),
            location = coalesce(excluded.location, public.external_offers.location),
            salary = coalesce(excluded.salary, public.external_offers.salary),
            description = coalesce(excluded.description, public.external_offers.description),
            posted_at = coalesce(excluded.posted_at, public.external_offers.posted_at),
            role = excluded.role, spain = excluded.spain, score = excluded.score,
            fingerprint = coalesce(excluded.fingerprint, public.external_offers.fingerprint),
            market = coalesce(excluded.market, public.external_offers.market),
            market_basis = coalesce(excluded.market_basis, public.external_offers.market_basis),
            currency = coalesce(excluded.currency, public.external_offers.currency),
            apply_url = coalesce(excluded.apply_url, public.external_offers.apply_url),
            company_url = coalesce(excluded.company_url, public.external_offers.company_url),
            contact = coalesce(excluded.contact, public.external_offers.contact),
            remote = coalesce(excluded.remote, public.external_offers.remote),
            language = coalesce(excluded.language, public.external_offers.language),
            pay_model = coalesce(excluded.pay_model, public.external_offers.pay_model);
    end if;
    n := n + 1;
  end loop;
  return n;
end $function$;


-- 1) Fila con el formato ANTERIOR (sin las claves nuevas): se inserta y los campos nuevos quedan en null.
select public.external_upsert('test-org', 'test-src', '[{"external_id":"old-1","title":"Closer","url":"https://x.test/1","score":70}]'::jsonb);
do $$ declare r record; begin
  select * into r from public.external_offers where org_id = 'test-org' and external_id = 'old-1';
  if r.id is null then raise exception 'FALLO: no insertó la fila con formato anterior'; end if;
  if r.remote is not null or r.language is not null or r.pay_model is not null then raise exception 'FALLO: campos nuevos con valor sin que llegaran'; end if;
end $$;

-- 2) Fila con los campos nuevos: se guardan.
select public.external_upsert('test-org', 'test-src', '[{"external_id":"new-1","title":"Closer remoto","url":"https://x.test/2","score":80,"remote":true,"language":"es","pay_model":"mixto"}]'::jsonb);
do $$ declare r record; begin
  select * into r from public.external_offers where org_id = 'test-org' and external_id = 'new-1';
  if r.remote is distinct from true or r.language <> 'es' or r.pay_model <> 'mixto' then raise exception 'FALLO: no guardó remote/language/pay_model (%, %, %)', r.remote, r.language, r.pay_model; end if;
end $$;

-- 3) Volver a ver la oferta SIN esos datos (null) no borra lo que ya se sabía (p. ej. lo propuesto por la IA).
select public.external_upsert('test-org', 'test-src', '[{"external_id":"new-1","title":"Closer remoto","url":"https://x.test/2","score":80}]'::jsonb);
do $$ declare r record; begin
  select * into r from public.external_offers where org_id = 'test-org' and external_id = 'new-1';
  if r.remote is distinct from true or r.language <> 'es' or r.pay_model <> 'mixto' then raise exception 'FALLO: un null borró un campo ya guardado (%, %, %)', r.remote, r.language, r.pay_model; end if;
end $$;

-- 4) Un valor nuevo SÍ actualiza (el anuncio cambió a híbrido).
select public.external_upsert('test-org', 'test-src', '[{"external_id":"new-1","title":"Closer remoto","url":"https://x.test/2","score":80,"remote":false,"pay_model":"fijo"}]'::jsonb);
do $$ declare r record; begin
  select * into r from public.external_offers where org_id = 'test-org' and external_id = 'new-1';
  if r.remote is distinct from false or r.pay_model <> 'fijo' or r.language <> 'es' then raise exception 'FALLO: un valor nuevo no actualizó (%, %, %)', r.remote, r.pay_model, r.language; end if;
end $$;

-- 5) Cadena vacía = sin dato (no se guarda como texto vacío).
select public.external_upsert('test-org', 'test-src', '[{"external_id":"empty-1","title":"C","url":"https://x.test/3","language":"","pay_model":""}]'::jsonb);
do $$ declare r record; begin
  select * into r from public.external_offers where org_id = 'test-org' and external_id = 'empty-1';
  if r.language is not null or r.pay_model is not null then raise exception 'FALLO: guardó cadena vacía'; end if;
end $$;

rollback;
