-- Guardar al entrar los campos deducidos del texto (2026-11-29, orden del propietario): `remote`, `language` y `pay_model` estaban siempre
-- vacíos (0 de 2.075 ofertas de 30 días). `external_upsert` los lee de cada fila JSON (claves `remote`, `language`, `pay_model`; las
-- filas antiguas sin esas claves siguen funcionando igual) y, al volver a ver una oferta, un valor nuevo manda pero un `null` NUNCA borra
-- lo que ya se supiera (p. ej. lo que propuso la IA). Misma firma y mismo resultado: reversible con la definición anterior.
-- Prueba: tests/db/external_upsert_derived_fields.sql (BEGIN…ROLLBACK).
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
