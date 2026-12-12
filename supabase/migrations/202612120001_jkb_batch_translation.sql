-- Batch translation: one row per item and reader language, database-enforced
-- character budgets, failure backoff, and cached text inside feed responses.
begin;

drop function public.nobio_translation_cache(text,text,uuid,text,text,text,text,text,text,bigint,text);
drop table nobio_private.translation_cache;

create table nobio_private.translations (
  kind text not null check(kind in ('post','comment')),
  item uuid not null,
  target text not null check(target ~ '^[a-z]{2}$'),
  body_hash text not null,
  engine text not null,
  source text,
  value text,
  lease text,
  lease_until timestamptz,
  failures smallint not null default 0,
  retry_at timestamptz,
  primary key(kind,item,target)
);
create table nobio_private.translation_usage (
  period text primary key,
  chars bigint not null,
  expires timestamptz not null
);
alter table nobio_private.translations enable row level security;
alter table nobio_private.translation_usage enable row level security;
revoke all on nobio_private.translations, nobio_private.translation_usage from public,anon,authenticated;

-- A translation never outlives the text it was made from.
create function nobio_private.drop_translations() returns trigger
language plpgsql set search_path='' as $$
begin
  delete from nobio_private.translations where kind=tg_argv[0] and item=old.id;
  return null;
end $$;
revoke all on function nobio_private.drop_translations() from public,anon,authenticated;
create trigger post_translations_stale after update of body on nobio_private.posts
  for each row when (old.body is distinct from new.body) execute function nobio_private.drop_translations('post');
create trigger comment_translations_stale after update of body on nobio_private.comments
  for each row when (old.body is distinct from new.body) execute function nobio_private.drop_translations('comment');

-- Reserve characters against every period, or reserve nothing. Returns seconds to wait when a period is full.
create function nobio_private.reserve_translation(amount integer, per_minute bigint, per_day bigint, per_month bigint)
returns integer language plpgsql set search_path='' as $$
declare
  t timestamptz := clock_timestamp();
  utc timestamp := t at time zone 'UTC';
  entry record;
begin
  -- The fixed order (month, day, minute) keeps concurrent reservations free of deadlocks.
  for entry in select * from (values
    (1,'month:'||to_char(utc,'YYYY-MM'),per_month,(date_trunc('month',utc)+interval '1 month') at time zone 'UTC'),
    (2,'day:'||to_char(utc,'YYYY-MM-DD'),per_day,(date_trunc('day',utc)+interval '1 day') at time zone 'UTC'),
    (3,'minute:'||to_char(utc,'YYYY-MM-DD HH24:MI'),per_minute,(date_trunc('minute',utc)+interval '1 minute') at time zone 'UTC')
  ) p(position,period,cap,ends) order by position loop
    insert into nobio_private.translation_usage values(entry.period,0,entry.ends) on conflict do nothing;
    perform 1 from nobio_private.translation_usage where period=entry.period for update;
    if (select chars from nobio_private.translation_usage where period=entry.period)+amount>entry.cap then
      return greatest(1,ceil(extract(epoch from entry.ends-t))::integer);
    end if;
  end loop;
  update nobio_private.translation_usage set chars=chars+amount where period in (
    'month:'||to_char(utc,'YYYY-MM'),'day:'||to_char(utc,'YYYY-MM-DD'),'minute:'||to_char(utc,'YYYY-MM-DD HH24:MI'));
  return 0;
end $$;
revoke all on function nobio_private.reserve_translation(integer,bigint,bigint,bigint) from public,anon,authenticated;

-- Called only by the web server, which signs every request. The publishable key alone cannot use it.
create function public.nobio_translation_batch(operation text, request text, issued bigint, proof text)
returns jsonb language plpgsql strict security definer set search_path='' as $$
declare
  signing_key text;
  input jsonb;
  entry jsonb;
  content jsonb;
  content_body text;
  hash text;
  wait integer;
  target_code text;
  lease_token text;
  row nobio_private.translations%rowtype;
  results jsonb := '[]'::jsonb;
  state jsonb;
  t timestamptz := clock_timestamp();
begin
  select decrypted_secret into signing_key from vault.decrypted_secrets where name='nobio_translation_proof';
  if signing_key is null or proof !~ '^[a-f0-9]{64}$' or abs(floor(extract(epoch from t))-issued)>30
    or extensions.hmac(operation||':'||issued||':'||encode(sha256(convert_to(request,'UTF8')),'hex'),signing_key,'sha256')
      <> decode(proof,'hex') then
    raise exception 'Translation authorization failed.' using errcode='42501';
  end if;
  input := request::jsonb;
  target_code := input->>'target';
  lease_token := input->>'lease';
  if operation not in ('claim','finish') or coalesce(target_code,'') !~ '^[a-z]{2}$' or coalesce(lease_token,'') !~ '^[0-9a-f]{32}$'
    or jsonb_typeof(input->'items') is distinct from 'array' or jsonb_array_length(input->'items')>24 then
    raise exception 'Invalid translation request.' using errcode='PT400';
  end if;

  -- Sorting gives concurrent batches the same lock order.
  for entry in select value from jsonb_array_elements(input->'items') order by value->>'kind',value->>'id' loop
    if entry->>'kind' is null or entry->>'kind' not in ('post','comment') then
      raise exception 'Invalid translation request.' using errcode='PT400';
    end if;
    state := jsonb_build_object('kind',entry->>'kind','id',entry->>'id');
    content := public.nobio_text(entry->>'kind',(entry->>'id')::uuid);
    content_body := content->>'body';
    if content_body is null then
      results := results||jsonb_build_array(state||'{"state":"missing"}'::jsonb);
      continue;
    end if;
    hash := encode(sha256(convert_to(content_body,'UTF8')),'hex');

    if operation='finish' then
      if entry ? 'value' then
        update nobio_private.translations set value=entry->>'value',source=entry->>'source',
          lease=null,lease_until=null,failures=0,retry_at=null
          where kind=entry->>'kind' and item=(entry->>'id')::uuid and target=target_code and lease=lease_token and body_hash=hash;
        -- The provider has now identified the language, so readers of that language never need another call.
        if found and entry->>'source' ~ '^[a-z]{2}$' then
          if entry->>'kind'='post' then
            update nobio_private.posts set language=entry->>'source' where id=(entry->>'id')::uuid and language is null;
          else
            update nobio_private.comments set language=entry->>'source' where id=(entry->>'id')::uuid and language is null;
          end if;
        end if;
      else
        update nobio_private.translations set lease=null,lease_until=null,failures=least(failures+1,10),
          retry_at=t+least(interval '6 hours',interval '20 seconds'*power(4,least(failures,8)))
          where kind=entry->>'kind' and item=(entry->>'id')::uuid and target=target_code and lease=lease_token;
        if found and (entry->>'refund')::boolean then
          update nobio_private.translation_usage set chars=greatest(0,chars-char_length(content_body)) where expires>t;
        end if;
      end if;
      continue;
    end if;

    -- Explicit ranges skip emoji-only text without depending on the database locale.
    if content->>'language'=target_code or content_body !~ '[A-Za-z\u00C0-\u1FFF\u2C00-\u2DFF\u3040-\uD7FF\uF900-\uFDFF]' then
      results := results||jsonb_build_array(state||jsonb_build_object('state','same','source',coalesce(content->>'language',target_code)));
      continue;
    end if;
    insert into nobio_private.translations(kind,item,target,body_hash,engine)
      values(entry->>'kind',(entry->>'id')::uuid,target_code,hash,coalesce(input->>'engine','')) on conflict do nothing;
    select * into row from nobio_private.translations
      where kind=entry->>'kind' and item=(entry->>'id')::uuid and target=target_code for update;
    if row.body_hash=hash and row.value is not null then
      state := state||jsonb_build_object('state','done','value',row.value,'source',row.source);
    elsif row.body_hash=hash and row.lease_until>t then
      state := state||'{"state":"pending"}'::jsonb;
    elsif row.body_hash=hash and row.retry_at>t then
      state := state||jsonb_build_object('state','failed','retryAfter',ceil(extract(epoch from row.retry_at-t)));
    else
      wait := nobio_private.reserve_translation(char_length(content_body),
        (input->>'perMinute')::bigint,(input->>'perDay')::bigint,(input->>'perMonth')::bigint);
      if wait>0 then
        state := state||jsonb_build_object('state','busy','retryAfter',wait);
      else
        update nobio_private.translations set body_hash=hash,engine=coalesce(input->>'engine',''),value=null,source=null,
          lease=lease_token,lease_until=t+interval '12 seconds',
          failures=case when row.body_hash=hash then row.failures else 0 end
          where kind=row.kind and item=row.item and target=row.target;
        state := state||jsonb_build_object('state','claimed','body',content_body,'source',content->>'language');
      end if;
    end if;
    results := results||jsonb_build_array(state);
  end loop;
  if operation='claim' then delete from nobio_private.translation_usage where expires<t-interval '40 days'
    or (expires<t-interval '1 hour' and period like 'minute:%'); end if;
  return results;
end $$;
revoke all on function public.nobio_translation_batch(text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.nobio_translation_batch(text,text,bigint,text) to anon;

-- Attach finished translations to already public posts and replies.
create function nobio_private.with_translations(posts jsonb, target_code text) returns jsonb
language sql stable set search_path='' as $$
  with entry as (
    select p.value as post,p.ordinality as position from jsonb_array_elements(posts) with ordinality p
  )
  select coalesce(jsonb_agg(entry.post
    ||coalesce((select jsonb_build_object('translation',jsonb_build_object('value',t.value,'source',t.source,'target',t.target))
      from nobio_private.translations t where t.kind='post' and t.item=(entry.post->>'id')::uuid
        and t.target=target_code and t.value is not null),'{}'::jsonb)
    ||jsonb_build_object('comments',coalesce((select jsonb_agg(c.value||case when t.value is null then '{}'::jsonb
        else jsonb_build_object('translation',jsonb_build_object('value',t.value,'source',t.source,'target',t.target)) end order by c.ordinality)
      from jsonb_array_elements(entry.post->'comments') with ordinality c
      left join nobio_private.translations t on t.kind='comment' and t.item=(c.value->>'id')::uuid
        and t.target=target_code and not (c.value->>'removed')::boolean),'[]'::jsonb))
    order by entry.position),'[]'::jsonb) from entry
$$;
revoke all on function nobio_private.with_translations(jsonb,text) from public,anon,authenticated;

create function public.nobio_feed_page(feed_kind text, after_offset integer, as_of_ms bigint, reader_language text)
returns jsonb language sql stable security definer set search_path='' as $$
  select page||jsonb_build_object('posts',nobio_private.with_translations(page->'posts',reader_language))
  from (select public.nobio_feed_page(feed_kind,after_offset,as_of_ms) page) q
$$;
create function public.nobio_snapshot(focus uuid, reader_language text)
returns jsonb language sql stable security definer set search_path='' as $$
  select state||jsonb_build_object('posts',nobio_private.with_translations(state->'posts',reader_language))
  from (select public.nobio_snapshot(focus) state) q
$$;
revoke all on function public.nobio_feed_page(text,integer,bigint,text), public.nobio_snapshot(uuid,text) from public,anon,authenticated;
grant execute on function public.nobio_feed_page(text,integer,bigint,text), public.nobio_snapshot(uuid,text) to anon,authenticated;
commit;
