begin;
create table nobio_private.translation_cache (
  key text primary key,
  lease text not null,
  expires timestamptz not null,
  value jsonb
);
create index translation_expiry on nobio_private.translation_cache(expires);
alter table nobio_private.translation_cache enable row level security;
revoke all on nobio_private.translation_cache from public,anon,authenticated;

create function public.nobio_translation_cache(
  operation text, item_kind text, item_id uuid, source_code text, target_code text, engine text,
  lease_token text, expected_key text, result_text text, issued bigint, proof text
) returns jsonb
language plpgsql strict security definer set search_path='' as $$
declare
  body text; content jsonb; cache_key text; signing_key text; cached nobio_private.translation_cache%rowtype;
  current_epoch bigint := floor(extract(epoch from clock_timestamp()));
begin
  select decrypted_secret into signing_key from vault.decrypted_secrets where name='nobio_translation_proof';
  if signing_key is null or proof is null or proof !~ '^[a-f0-9]{64}$' or abs(current_epoch-issued)>30
    or encode(extensions.hmac(concat_ws(':',operation,item_kind,item_id,source_code,target_code,engine,
      lease_token,expected_key,encode(sha256(convert_to(result_text,'UTF8')),'hex'),issued),signing_key,'sha256'),'hex') <> proof then
    raise exception 'Translation authorization failed.' using errcode='42501';
  end if;
  if operation not in ('claim','finish','release') or item_kind not in ('post','comment')
    or source_code !~ '^(auto|[a-z]{2})$' or target_code !~ '^[a-z]{2}$'
    or engine !~ '^[a-z0-9-]{1,32}$' or lease_token !~ '^[0-9a-f]{32}$' or length(result_text)>20000 then
    raise exception 'Invalid translation request.' using errcode='PT400';
  end if;
  if operation='release' then
    delete from nobio_private.translation_cache where key=expected_key and lease=lease_token and value is null;
    return '{}'::jsonb;
  end if;
  content := public.nobio_text(item_kind,item_id);
  body := content->>'body';
  source_code := coalesce(content->>'language',source_code);
  if body is null then return jsonb_build_object('state','missing'); end if;
  cache_key := encode(sha256(convert_to(jsonb_build_array(item_kind,item_id,source_code,target_code,engine,body)::text,'UTF8')),'hex');
  if operation='finish' then
    if expected_key<>cache_key then return jsonb_build_object('state','missing'); end if;
    update nobio_private.translation_cache set value=result_text::jsonb,expires=now()+interval '30 days'
      where key=cache_key and lease=lease_token and value is null;
    if not found then return jsonb_build_object('state','pending'); end if;
    return jsonb_build_object('state','hit','value',result_text::jsonb);
  end if;
  select * into cached from nobio_private.translation_cache where key=cache_key and expires>now();
  if found then
    if cached.value is not null then return jsonb_build_object('state','hit','value',cached.value); end if;
    return jsonb_build_object('state','pending');
  end if;
  insert into nobio_private.translation_cache as c values(cache_key,lease_token,now()+interval '8 seconds',null)
    on conflict(key) do update set lease=excluded.lease,expires=excluded.expires,value=null where c.expires<=now();
  if not found then return jsonb_build_object('state','pending'); end if;
  delete from nobio_private.translation_cache where key in (
    select key from nobio_private.translation_cache where expires<now() order by expires limit 50
  );
  return jsonb_build_object('state','claimed','key',cache_key,'body',body,'source',source_code);
end $$;
revoke all on function public.nobio_translation_cache(text,text,uuid,text,text,text,text,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.nobio_translation_cache(text,text,uuid,text,text,text,text,text,text,bigint,text) to anon;
commit;
