begin;

alter table nobio_private.guests
  add column disclose_country boolean not null default false,
  add column aggregate_country boolean not null default false;

alter function public.nobio_mutate(jsonb) rename to nobio_challenged_mutate;
alter function public.nobio_challenged_mutate(jsonb) set schema nobio_private;
alter function public.nobio_heartbeat(text) set schema nobio_private;
revoke all on function nobio_private.nobio_challenged_mutate(jsonb), nobio_private.nobio_heartbeat(text) from public,anon,authenticated;

create function nobio_private.require_country_proof(operation text, code text, epoch_text text, proof text)
returns void language plpgsql set search_path='' as $$
declare signing_key text; stamp bigint; current_epoch bigint := floor(extract(epoch from clock_timestamp()));
begin
  if code !~ '^[A-Z]{2}$' or epoch_text is null or epoch_text !~ '^[0-9]{10}$'
    or proof is null or proof !~ '^[a-f0-9]{64}$' then
    raise exception 'Untrusted country information.' using errcode='PT400';
  end if;
  stamp := epoch_text::bigint;
  if stamp < current_epoch-30 or stamp > current_epoch+5 then
    raise exception 'Untrusted country information.' using errcode='PT400';
  end if;
  select decrypted_secret into signing_key from vault.decrypted_secrets where name='nobio_geo_proof';
  if signing_key is null or extensions.hmac('country:'||auth.uid()||':'||operation||':'||code||':'||epoch_text,signing_key,'sha256')
    <> decode(proof,'hex') then
    raise exception 'Untrusted country information.' using errcode='PT400';
  end if;
end $$;
revoke all on function nobio_private.require_country_proof(text,text,text,text) from public,anon,authenticated;

create function public.nobio_country_privacy()
returns jsonb language sql stable security definer set search_path='' as $$
select coalesce((select jsonb_build_object('disclose',disclose_country,'aggregate',aggregate_country)
  from nobio_private.guests where id=nobio_private.guest_id()),'{"disclose":false,"aggregate":false}'::jsonb)
$$;

create function public.nobio_mutate(payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare operation text := payload->>'action'; code text := payload->>'country'; who uuid; disclose boolean;
begin
  if operation='country-privacy' then
    who:=nobio_private.write_guest();
    perform nobio_private.rate('country-privacy:'||who,12);
    if payload->>'field' not in ('disclose','aggregate') or payload->>'field' is null
       or jsonb_typeof(payload->'enabled') is distinct from 'boolean' then
      raise exception 'Invalid country privacy setting.' using errcode='PT400';
    end if;
    disclose:=(payload->>'enabled')::boolean;
    if payload->>'field'='disclose' then
      update nobio_private.guests set disclose_country=disclose where id=who;
      if not disclose then
        update nobio_private.posts set country=null where owner=who and country is not null;
        update nobio_private.comments set country=null where owner=who and country is not null;
      end if;
    else
      update nobio_private.guests set aggregate_country=disclose where id=who;
      if not disclose then update nobio_private.presence set country=null where owner=who; end if;
    end if;
    return jsonb_build_object('ok',true);
  end if;
  if code is not null then
    if operation not in ('post','comment') or operation is null then
      raise exception 'Untrusted country information.' using errcode='PT400';
    end if;
    perform nobio_private.require_country_proof(operation,code,payload->>'countryTime',payload->>'countryProof');
    who:=nobio_private.write_guest();
    if not (select disclose_country from nobio_private.guests where id=who) then payload:=payload-'country'; end if;
  end if;
  return nobio_private.nobio_challenged_mutate(payload-'countryTime'-'countryProof');
end $$;

create function public.nobio_heartbeat(code text default null, country_time text default null, country_proof text default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare who uuid;
begin
  if code is not null then
    perform nobio_private.require_country_proof('presence',code,country_time,country_proof);
    who:=nobio_private.write_guest();
    if not (select aggregate_country from nobio_private.guests where id=who) then code:=null; end if;
  end if;
  return nobio_private.nobio_heartbeat(code);
end $$;
revoke all on function public.nobio_mutate(jsonb), public.nobio_country_privacy(), public.nobio_heartbeat(text,text,text) from public,anon,authenticated;
grant execute on function public.nobio_mutate(jsonb), public.nobio_country_privacy(), public.nobio_heartbeat(text,text,text) to authenticated;
create or replace function public.nobio_world() returns jsonb language sql stable security definer set search_path='' as $$
with cutoff as (select date_trunc('minute',now()) as t),
 visitors as (select distinct b.owner from nobio_private.presence_buckets b, cutoff where b.bucket>=t-interval '30 minutes' and b.bucket<t),
 grouped as (
   select country,count(*) active,0::bigint joins,0::bigint posts from visitors v join nobio_private.presence p using(owner) join nobio_private.guests g on g.id=p.owner
     where g.aggregate_country and country is not null group by country
   union all select p.country,0,count(*),0 from nobio_private.presence p join nobio_private.guests g on g.id=p.owner,cutoff
     where g.aggregate_country and p.country is not null and g.joined>=t-interval '24 hours' and g.joined<t group by p.country
   union all select country,0,0,count(*) from nobio_private.posts p join nobio_private.guests g on g.id=p.owner,cutoff
     where g.aggregate_country and p.country is not null and not p.hidden
     and p.created>=t-interval '24 hours' and p.created<t group by p.country having count(distinct p.owner)>=5
 ), countries as (select country,sum(active) a,sum(joins) j,sum(posts) p from grouped group by country
    having greatest(sum(active),sum(joins),sum(posts))>=5)
select jsonb_build_object('asOf',nobio_private.ms(t),
 'active',(select case when count(*)>=5 then count(*)/5*5 end from visitors),
 'activeCountries',(select count(*) from countries where a>=5),
 'jokes',(select case when count(distinct owner)>=5 then count(*)/5*5 end from nobio_private.posts
   where not hidden and created>=t-interval '24 hours' and created<t),
 'laughs',(select case when count(distinct l.owner)>=5 then count(*)/5*5 end
   from nobio_private.reactions l join nobio_private.posts p on p.id=l.post
   where not p.hidden and l.active and l.kind in ('laugh','hilarious','dead','tears') and l.first_at>=t-interval '24 hours' and l.first_at<t),
 'regions',coalesce((select jsonb_agg(jsonb_build_object('country',country,'active',case when a>=5 then floor(a/5)*5 end,
   'joins',case when j>=5 then floor(j/5)*5 end,'posts',case when p>=5 then floor(p/5)*5 end)
   order by a desc,p desc,j desc,country) from countries),'[]'::jsonb)) from cutoff
$$;
commit;
