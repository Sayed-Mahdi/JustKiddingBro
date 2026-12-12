begin;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema nobio_private;
revoke all on schema nobio_private from public, anon, authenticated;

create table nobio_private.guests (
  id uuid primary key default gen_random_uuid(),
  joined timestamptz not null default now(),
  deleted boolean not null default false
);
create table nobio_private.identities (
  auth_id uuid primary key references auth.users(id) on delete cascade,
  owner uuid not null references nobio_private.guests(id),
  active boolean not null default true,
  revoked_at timestamptz
);
create unique index identity_active_owner on nobio_private.identities(owner) where active;
create table nobio_private.posts (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null references nobio_private.guests(id),
  body text not null check(length(body)<=500),
  created timestamptz not null default now(),
  edited timestamptz,
  challenge text,
  country text check(country ~ '^[A-Z]{2}$'),
  language text check(language ~ '^[a-z]{2}$'),
  hidden boolean not null default false
);
create table nobio_private.comments (
  id uuid primary key default gen_random_uuid(),
  post uuid not null references nobio_private.posts(id),
  owner uuid not null references nobio_private.guests(id),
  parent uuid,
  depth smallint not null check(depth between 0 and 4),
  body text not null check(length(body)<=400),
  country text check(country ~ '^[A-Z]{2}$'),
  created timestamptz not null default now(),
  unique(post,id),
  foreign key(post,parent) references nobio_private.comments(post,id)
);
create table nobio_private.reactions (
  post uuid not null references nobio_private.posts(id),
  owner uuid not null references nobio_private.guests(id),
  first_at timestamptz not null default now(),
  kind text not null check(kind in ('laugh','hilarious','dead','tears','clown','relatable')),
  active boolean not null,
  primary key(post,owner)
);
create table nobio_private.bookmarks (
  post uuid not null references nobio_private.posts(id),
  owner uuid not null references nobio_private.guests(id),
  primary key(post,owner)
);
create table nobio_private.reports (
  post uuid not null references nobio_private.posts(id),
  owner uuid not null references nobio_private.guests(id),
  reason text not null check(length(reason)<=80),
  created timestamptz not null default now(),
  primary key(post,owner)
);
create table nobio_private.pulse_entries (
  post uuid primary key references nobio_private.posts(id),
  created timestamptz not null default now()
);
create table nobio_private.recovery_keys (
  owner uuid primary key references nobio_private.guests(id),
  digest bytea not null unique,
  expires timestamptz not null
);
create table nobio_private.quota (
  scope text primary key, minute bigint not null, count integer not null
);
create table nobio_private.presence (
  owner uuid primary key references nobio_private.guests(id),
  country text check(country ~ '^[A-Z]{2}$'),
  seen timestamptz not null
);
create table nobio_private.presence_buckets (
  bucket timestamptz not null,
  owner uuid not null references nobio_private.guests(id),
  primary key(bucket,owner)
);
create index posts_feed on nobio_private.posts(created desc,id) where not hidden;
create index posts_owner on nobio_private.posts(owner,created desc);
create index posts_challenge on nobio_private.posts(challenge,created desc) where not hidden;
create index comments_post on nobio_private.comments(post,created,id);
create index comments_owner on nobio_private.comments(owner,created desc);
create index reactions_owner on nobio_private.reactions(owner) where active;
create index reactions_pulse on nobio_private.reactions(first_at,post) where active and kind in ('laugh','hilarious','dead','tears');
create index bookmarks_owner on nobio_private.bookmarks(owner);
create index quota_minute on nobio_private.quota(minute);

do $$
declare table_name record;
begin
  for table_name in select tablename from pg_tables where schemaname='nobio_private' loop
    execute format('alter table nobio_private.%I enable row level security',table_name.tablename);
  end loop;
end $$;
revoke all on all tables in schema nobio_private from public, anon, authenticated;

create function nobio_private.guest_id() returns uuid language sql stable set search_path='' as $$
  select i.owner from nobio_private.identities i join nobio_private.guests g on g.id=i.owner
  where i.auth_id=auth.uid() and i.active and not g.deleted
$$;
create function nobio_private.write_guest() returns uuid language plpgsql set search_path='' as $$
declare uid uuid:=auth.uid(); who uuid;
begin
  if uid is null then raise exception 'Guest session required.' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  select nobio_private.guest_id() into who;
  if who is null then
    if exists(select 1 from nobio_private.identities where auth_id=uid) then
      raise exception 'Guest session no longer active.' using errcode='42501';
    end if;
    if coalesce(auth.jwt()->>'is_anonymous','false')<>'true' then
      raise exception 'Start with an anonymous session.' using errcode='42501';
    end if;
    insert into nobio_private.guests default values returning id into who;
    insert into nobio_private.identities(auth_id,owner) values(uid,who);
  end if;
  perform id from nobio_private.guests where id=who for update;
  if nobio_private.guest_id() is distinct from who then
    raise exception 'Guest session no longer active.' using errcode='42501';
  end if;
  return who;
end $$;
create function nobio_private.rate(scope_key text, cap integer) returns void language plpgsql set search_path='' as $$
declare bucket bigint:=floor(extract(epoch from clock_timestamp())/60);
begin
  insert into nobio_private.quota as q values(scope_key,bucket,1)
  on conflict(scope) do update set minute=bucket,count=case when q.minute=bucket then q.count+1 else 1 end
  where q.minute<>bucket or q.count<cap;
  if not found then raise exception 'Too many requests. Try again in a minute.' using errcode='PT429'; end if;
end $$;
create function nobio_private.ms(time_value timestamptz) returns bigint language sql immutable set search_path='' as $$
  select (extract(epoch from time_value)*1000)::bigint
$$;
create function nobio_private.challenge() returns jsonb language sql stable set search_path='' as $$
  select jsonb_build_object('id','comedy:'||(now() at time zone 'UTC')::date::text,'body',
    (array['Describe your job badly.','Finish the sentence: My biggest financial mistake was…',
      'Give the worst possible dating advice.','Describe adulthood in five words.',
      'What’s the most useless talent you have?','Write a motivational quote that motivates absolutely nobody.',
      'Explain your sleep schedule without using the word disaster.'])[1+(floor(extract(epoch from now())/86400)::integer%7)])
$$;
create function nobio_private.rank(window_start timestamptz, entries integer)
returns table(id uuid,score bigint) language sql stable set search_path='' as $$
  select p.id,count(*) from nobio_private.posts p join nobio_private.reactions r on r.post=p.id
  where not p.hidden and r.active and r.first_at>window_start and r.first_at<=now()
    and r.kind in ('laugh','hilarious','dead','tears')
  group by p.id order by count(*) desc,p.created desc,p.id limit entries
$$;
create function nobio_private.post_data(item nobio_private.posts) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',item.id,'body',item.body,'created',nobio_private.ms(item.created),
   'edited',nobio_private.ms(item.edited),'country',item.country,'language',item.language,'challenge',item.challenge,
   'laughs',(select count(*) from nobio_private.reactions where post=item.id and active and kind in ('laugh','hilarious','dead','tears')),
   'reactions',(select count(*) from nobio_private.reactions where post=item.id and active),
   'comments',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'parent',c.parent,'body',case when c.body='' then 'Reply removed.' else c.body end,
     'created',nobio_private.ms(c.created),'depth',c.depth,'country',case when c.body<>'' then c.country end,'removed',c.body='') order by c.created,c.id)
     from nobio_private.comments c where c.post=item.id),'[]'::jsonb))
$$;

create function public.nobio_snapshot(focus uuid default null) returns jsonb language sql stable security definer set search_path='' as $$
with me as (select nobio_private.guest_id() as id),
 daily as (select * from nobio_private.rank(now()-interval '24 hours',100)),
 weekly as (select * from nobio_private.rank(now()-interval '7 days',5)),
 overall as (select * from nobio_private.rank('-infinity',5)),
 latest as (select id from nobio_private.posts where not hidden order by created desc,id limit 100),
 appearances as (select 'pulse-'||p.id::text id,p.id post,'Your joke entered The Pulse.' body,nobio_private.ms(e.created) created
   from nobio_private.pulse_entries e join nobio_private.posts p on p.id=e.post,me where p.owner=me.id and not p.hidden),
 replies as (select c.id::text id,c.post,c.body,nobio_private.ms(c.created) created
   from nobio_private.comments c join nobio_private.posts p on p.id=c.post,me where c.owner=me.id and not p.hidden and c.body<>''),
 notices as (select a.id,a.post,'The internet thinks you’re funny. Your joke just entered The Pulse.' body,a.created from appearances a
   union all select c.id::text,c.post,case when c.parent is null then 'Someone replied to your joke.' else 'Someone replied in your thread.' end,
     nobio_private.ms(c.created)
   from nobio_private.comments c join nobio_private.posts p on p.id=c.post left join nobio_private.comments parent on parent.id=c.parent,me
   where not p.hidden and c.body<>'' and c.owner<>me.id and coalesce(parent.owner,p.owner)=me.id)
select jsonb_build_object(
 'session',me.id is not null,
 'challenge',nobio_private.challenge(),
 'posts',coalesce((select jsonb_agg(nobio_private.post_data(p) order by (p.id in (select id from latest)) desc,p.created desc,p.id)
   from nobio_private.posts p where not p.hidden and (p.id=focus or p.id in (select id from latest) or p.id in (select id from daily)
   or p.id in (select id from weekly) or p.id in (select id from overall) or p.owner=me.id
   or p.challenge=nobio_private.challenge()->>'id'
   or exists(select 1 from nobio_private.reactions r where r.post=p.id and r.owner=me.id and r.active)
   or exists(select 1 from nobio_private.bookmarks b where b.post=p.id and b.owner=me.id))),'[]'::jsonb),
 'pulse',jsonb_build_object('Daily',coalesce((select jsonb_agg(to_jsonb(row)) from (select * from daily limit 5) row),'[]'::jsonb),
   'Weekly',coalesce((select jsonb_agg(to_jsonb(row)) from weekly row),'[]'::jsonb),
   'All time',coalesce((select jsonb_agg(to_jsonb(row)) from overall row),'[]'::jsonb)),
 'trending',coalesce((select jsonb_agg(id) from daily),'[]'::jsonb),
 'mine',coalesce((select jsonb_agg(id order by created desc) from nobio_private.posts where owner=me.id and not hidden),'[]'::jsonb),
 'challengeEntries',coalesce((select jsonb_agg(id order by created desc) from nobio_private.posts where challenge=nobio_private.challenge()->>'id' and not hidden),'[]'::jsonb),
 'laughed',coalesce((select jsonb_agg(r.post) from nobio_private.reactions r join nobio_private.posts p on p.id=r.post where r.owner=me.id and r.active and not p.hidden),'[]'::jsonb),
 'myReactions',coalesce((select jsonb_object_agg(r.post,r.kind) from nobio_private.reactions r join nobio_private.posts p on p.id=r.post where r.owner=me.id and r.active and not p.hidden),'{}'::jsonb),
 'saved',coalesce((select jsonb_agg(b.post) from nobio_private.bookmarks b join nobio_private.posts p on p.id=b.post where b.owner=me.id and not p.hidden),'[]'::jsonb),
 'comments',coalesce((select jsonb_agg(to_jsonb(r) order by r.created desc) from replies r),'[]'::jsonb),
 'notifications',coalesce((select jsonb_agg(to_jsonb(n) order by n.created desc) from notices n),'[]'::jsonb),
 'appearances',coalesce((select jsonb_agg(to_jsonb(a) order by a.created desc) from appearances a),'[]'::jsonb),
 'received',coalesce((select jsonb_agg(to_jsonb(x)) from (
   select p.id,count(*) from nobio_private.posts p join nobio_private.reactions r on r.post=p.id
   where p.owner=me.id and not p.hidden and r.active group by p.id order by count(*) desc,p.id
 ) x),'[]'::jsonb),
 'recovery',jsonb_build_object('key',exists(select 1 from nobio_private.recovery_keys where owner=me.id and expires>now()),'email',false,'available',true)
) from me
$$;

create function public.nobio_text(item_kind text,item_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select case when item_kind='post' then
   (select jsonb_build_object('body',body,'country',country,'language',language) from nobio_private.posts where id=item_id and not hidden)
 when item_kind='comment' then
   (select jsonb_build_object('body',c.body,'language',null) from nobio_private.comments c join nobio_private.posts p on p.id=c.post
    where c.id=item_id and c.body<>'' and not p.hidden)
 end
$$;
create function public.nobio_random() returns uuid language sql volatile security definer set search_path='' as $$
 select id from nobio_private.posts where not hidden order by random() limit 1
$$;

create function public.nobio_restore_key(secret text) returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); who uuid; hashed bytea;
begin
  if uid is null or coalesce(auth.jwt()->>'is_anonymous','false')<>'true' then
    raise exception 'Start recovery in a browser without a guest session.' using errcode='42501';
  end if;
  if secret !~ '^[a-f0-9]{64}$' then raise exception 'Invalid or expired recovery key.' using errcode='PT400'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  if exists(select 1 from nobio_private.identities where auth_id=uid) then
    raise exception 'Start recovery in a browser without a guest session.' using errcode='PT409';
  end if;
  hashed := sha256(convert_to(secret,'UTF8'));
  select owner into who from nobio_private.recovery_keys where digest=hashed and expires>now();
  if who is null then raise exception 'Invalid or expired recovery key.' using errcode='PT400'; end if;
  perform id from nobio_private.guests where id=who and not deleted for update;
  if not found then raise exception 'Invalid or expired recovery key.' using errcode='PT400'; end if;
  delete from nobio_private.recovery_keys where owner=who and digest=hashed and expires>now();
  if not found then raise exception 'Invalid or expired recovery key.' using errcode='PT400'; end if;
  update nobio_private.identities set active=false,revoked_at=clock_timestamp() where owner=who and active;
  insert into nobio_private.identities(auth_id,owner) values(uid,who);
  return true;
end $$;

-- A fresh verified sign-in may reclaim its original identity after a key recovery.
-- Refreshing an older JWT preserves AMR timestamps and cannot reactivate a revoked binding.
create function public.nobio_resume_identity() returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); identity nobio_private.identities%rowtype;
begin
  if uid is null or coalesce(auth.jwt()->>'is_anonymous','true')<>'false' then return false; end if;
  select * into identity from nobio_private.identities where auth_id=uid;
  if not found then return false; end if;
  perform id from nobio_private.guests where id=identity.owner and not deleted for update;
  if not found then return false; end if;
  select * into identity from nobio_private.identities where auth_id=uid;
  if identity.active then return true; end if;
  if not exists(select 1 from jsonb_array_elements(coalesce(auth.jwt()->'amr','[]'::jsonb)) method
    where method->>'method' in ('otp','oauth','magiclink') and method->>'timestamp' ~ '^[0-9]+$'
    and to_timestamp((method->>'timestamp')::double precision)>identity.revoked_at) then return false; end if;
  update nobio_private.identities set active=false,revoked_at=clock_timestamp() where owner=identity.owner and active;
  update nobio_private.identities set active=true,revoked_at=null where auth_id=uid;
  return true;
end $$;

create function public.nobio_mutate(payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare who uuid; action text:=payload->>'action'; p uuid; reply uuid; parent_reply uuid;
  depth_value integer; body_value text:=btrim(payload->>'body'); country_value text:=payload->>'country';
  locale text:=payload->>'language'; reaction text; code text; before_pulse uuid[];
begin
  who:=nobio_private.write_guest();
  perform nobio_private.rate('write:'||who,90);
  if action='session' then return jsonb_build_object('ok',true); end if;
  if action='issue-recovery' then
    perform nobio_private.rate('key:'||who,3);
    code:=encode(extensions.gen_random_bytes(32),'hex');
    insert into nobio_private.recovery_keys values(who,sha256(convert_to(code,'UTF8')),now()+interval '365 days')
      on conflict(owner) do update set digest=excluded.digest,expires=excluded.expires;
    return jsonb_build_object('code',code);
  end if;
  if action='revoke-recovery' then
    delete from nobio_private.recovery_keys where owner=who;
    return jsonb_build_object('ok',true);
  end if;
  if action='export' then
    return jsonb_build_object(
      'posts',coalesce((select jsonb_agg(jsonb_build_object('id',id,'body',body,'country',country,'language',language,
        'challenge',challenge,'hidden',hidden,'created',nobio_private.ms(created),'edited',nobio_private.ms(edited)))
        from nobio_private.posts where owner=who and body<>''),'[]'::jsonb),
      'replies',coalesce((select jsonb_agg(jsonb_build_object('id',id,'post',post,'parent',parent,'body',body,'country',country,
        'created',nobio_private.ms(created))) from nobio_private.comments where owner=who and body<>''),'[]'::jsonb),
      'reactions',coalesce((select jsonb_agg(to_jsonb(r)-'owner') from nobio_private.reactions r where owner=who),'[]'::jsonb),
      'bookmarks',coalesce((select jsonb_agg(post) from nobio_private.bookmarks where owner=who),'[]'::jsonb),
      'appearances',public.nobio_snapshot()->'appearances','notifications',public.nobio_snapshot()->'notifications',
      'received',public.nobio_snapshot()->'received');
  end if;
  if action='delete-guest' then
    if coalesce(payload->>'confirm','')<>'DELETE' then raise exception 'Type DELETE to confirm.' using errcode='PT400'; end if;
    update nobio_private.posts set hidden=true,body='',country=null,language=null,challenge=null where owner=who;
    update nobio_private.comments set body='',country=null where owner=who;
    delete from nobio_private.reactions where owner=who;
    delete from nobio_private.bookmarks where owner=who;
    delete from nobio_private.reports where owner=who;
    delete from nobio_private.presence_buckets where owner=who;
    delete from nobio_private.presence where owner=who;
    delete from nobio_private.recovery_keys where owner=who;
    delete from nobio_private.pulse_entries where post in (select id from nobio_private.posts where owner=who);
    update nobio_private.identities set active=false where owner=who;
    update nobio_private.guests set deleted=true where id=who;
    delete from auth.users where id in (select auth_id from nobio_private.identities where owner=who);
    return jsonb_build_object('ok',true);
  end if;
  if country_value is not null and country_value <> all(array['AD','AE','AF','AG','AI','AL','AM','AO','AQ','AR','AS','AT','AU','AW','AX','AZ','BA','BB','BD','BE','BF','BG','BH','BI','BJ','BL','BM','BN','BO','BQ','BR','BS','BT','BV','BW','BY','BZ','CA','CC','CD','CF','CG','CH','CI','CK','CL','CM','CN','CO','CR','CU','CV','CW','CX','CY','CZ','DE','DJ','DK','DM','DO','DZ','EC','EE','EG','EH','ER','ES','ET','FI','FJ','FK','FM','FO','FR','GA','GB','GD','GE','GF','GG','GH','GI','GL','GM','GN','GP','GQ','GR','GS','GT','GU','GW','GY','HK','HM','HN','HR','HT','HU','ID','IE','IL','IM','IN','IO','IQ','IR','IS','IT','JE','JM','JO','JP','KE','KG','KH','KI','KM','KN','KP','KR','KW','KY','KZ','LA','LB','LC','LI','LK','LR','LS','LT','LU','LV','LY','MA','MC','MD','ME','MF','MG','MH','MK','ML','MM','MN','MO','MP','MQ','MR','MS','MT','MU','MV','MW','MX','MY','MZ','NA','NC','NE','NF','NG','NI','NL','NO','NP','NR','NU','NZ','OM','PA','PE','PF','PG','PH','PK','PL','PM','PN','PR','PS','PT','PW','PY','QA','RE','RO','RS','RU','RW','SA','SB','SC','SD','SE','SG','SH','SI','SJ','SK','SL','SM','SN','SO','SR','SS','ST','SV','SX','SY','SZ','TC','TD','TF','TG','TH','TJ','TK','TL','TM','TN','TO','TR','TT','TV','TW','TZ','UA','UG','UM','US','UY','UZ','VA','VC','VE','VG','VI','VN','VU','WF','WS','YE','YT','ZA','ZM','ZW']::text[]) then raise exception 'Invalid country.' using errcode='PT400'; end if;
  if locale is not null and locale !~ '^[a-z]{2}$' then raise exception 'Invalid language.' using errcode='PT400'; end if;
  if action='post' then
    perform nobio_private.rate('post:'||who,5);
    if coalesce(length(body_value),0) not between 1 and 500 then raise exception 'Enter 1–500 characters.' using errcode='PT400'; end if;
    if payload->>'challenge' is not null and payload->>'challenge'<>nobio_private.challenge()->>'id' then
      raise exception 'Today’s comedy challenge has changed.' using errcode='PT409';
    end if;
    insert into nobio_private.posts(owner,body,challenge,country,language) values(who,body_value,payload->>'challenge',country_value,locale);
    return jsonb_build_object('ok',true);
  end if;
  p:=(payload->>'post')::uuid;
  if not exists(select 1 from nobio_private.posts where id=p and not hidden) then raise exception 'Post unavailable.' using errcode='PT404'; end if;
  case action
    when 'reaction','laugh','like' then
      if exists(select 1 from nobio_private.posts where id=p and owner=who) then raise exception 'You can’t react to your own joke.' using errcode='PT400'; end if;
      reaction:=case when action='reaction' then payload->>'kind' else 'laugh' end;
      if reaction is null or reaction not in ('laugh','hilarious','dead','tears','clown','relatable') or jsonb_typeof(payload->'active') is distinct from 'boolean'
      then raise exception 'Invalid reaction.' using errcode='PT400'; end if;
      perform pg_advisory_xact_lock(768105);
      before_pulse:=array(select id from nobio_private.rank(now()-interval '24 hours',5)
        union select id from nobio_private.rank(now()-interval '7 days',5)
        union select id from nobio_private.rank('-infinity',5));
      if (payload->>'active')::boolean then
        insert into nobio_private.reactions(post,owner,kind,active) values(p,who,reaction,true)
        on conflict(post,owner) do update set kind=excluded.kind,active=true;
      else update nobio_private.reactions set active=false where post=p and owner=who; end if;
      insert into nobio_private.pulse_entries(post)
        select id from (select id from nobio_private.rank(now()-interval '24 hours',5)
          union select id from nobio_private.rank(now()-interval '7 days',5)
          union select id from nobio_private.rank('-infinity',5)) ranked
        where not (id=any(before_pulse)) on conflict do nothing;
    when 'bookmark' then
      if jsonb_typeof(payload->'active') is distinct from 'boolean' then raise exception 'Invalid bookmark.' using errcode='PT400'; end if;
      if (payload->>'active')::boolean then insert into nobio_private.bookmarks values(p,who) on conflict do nothing;
      else delete from nobio_private.bookmarks where post=p and owner=who; end if;
    when 'comment' then
      perform nobio_private.rate('comment:'||who,10);
      if coalesce(length(body_value),0) not between 1 and 400 then raise exception 'Enter 1–400 characters.' using errcode='PT400'; end if;
      parent_reply:=(payload->>'parent')::uuid;
      depth_value:=0;
      if parent_reply is not null then
        select depth+1 into depth_value from nobio_private.comments where id=parent_reply and post=p;
        if depth_value is null or depth_value>4 then raise exception 'This reply is unavailable.' using errcode='PT400'; end if;
      end if;
      insert into nobio_private.comments(post,owner,parent,depth,body,country) values(p,who,parent_reply,depth_value,body_value,country_value);
    when 'remove-reply-country' then
      reply:=(payload->>'comment')::uuid;
      update nobio_private.comments set country=null where id=reply and post=p and owner=who and body<>'';
      if not found then raise exception 'Reply unavailable.' using errcode='PT404'; end if;
    when 'edit','delete','remove-country' then
      if action='edit' then
        if coalesce(length(body_value),0) not between 1 and 500 then raise exception 'Enter 1–500 characters.' using errcode='PT400'; end if;
        update nobio_private.posts set body=body_value,language=locale,edited=now() where id=p and owner=who and not hidden;
      elsif action='delete' then
        update nobio_private.posts set hidden=true,body='',country=null,language=null,challenge=null where id=p and owner=who and not hidden;
      else update nobio_private.posts set country=null where id=p and owner=who and not hidden; end if;
      if not found then raise exception 'Post unavailable.' using errcode='PT404'; end if;
    when 'report' then
      if coalesce(payload->>'reason','') not in ('Harassment','Personal information','Spam','Threats','Off topic','Other') then
        raise exception 'Choose a report reason.' using errcode='PT400';
      end if;
      insert into nobio_private.reports(post,owner,reason) values(p,who,payload->>'reason') on conflict do nothing;
    else raise exception 'Unknown action.' using errcode='PT400';
  end case;
  return jsonb_build_object('ok',true);
end $$;

create function public.nobio_heartbeat(code text default null) returns boolean language plpgsql security definer set search_path='' as $$
declare who uuid;
begin
  who:=nobio_private.write_guest();
  if code is not null and code <> all(array['AD','AE','AF','AG','AI','AL','AM','AO','AQ','AR','AS','AT','AU','AW','AX','AZ','BA','BB','BD','BE','BF','BG','BH','BI','BJ','BL','BM','BN','BO','BQ','BR','BS','BT','BV','BW','BY','BZ','CA','CC','CD','CF','CG','CH','CI','CK','CL','CM','CN','CO','CR','CU','CV','CW','CX','CY','CZ','DE','DJ','DK','DM','DO','DZ','EC','EE','EG','EH','ER','ES','ET','FI','FJ','FK','FM','FO','FR','GA','GB','GD','GE','GF','GG','GH','GI','GL','GM','GN','GP','GQ','GR','GS','GT','GU','GW','GY','HK','HM','HN','HR','HT','HU','ID','IE','IL','IM','IN','IO','IQ','IR','IS','IT','JE','JM','JO','JP','KE','KG','KH','KI','KM','KN','KP','KR','KW','KY','KZ','LA','LB','LC','LI','LK','LR','LS','LT','LU','LV','LY','MA','MC','MD','ME','MF','MG','MH','MK','ML','MM','MN','MO','MP','MQ','MR','MS','MT','MU','MV','MW','MX','MY','MZ','NA','NC','NE','NF','NG','NI','NL','NO','NP','NR','NU','NZ','OM','PA','PE','PF','PG','PH','PK','PL','PM','PN','PR','PS','PT','PW','PY','QA','RE','RO','RS','RU','RW','SA','SB','SC','SD','SE','SG','SH','SI','SJ','SK','SL','SM','SN','SO','SR','SS','ST','SV','SX','SY','SZ','TC','TD','TF','TG','TH','TJ','TK','TL','TM','TN','TO','TR','TT','TV','TW','TZ','UA','UG','UM','US','UY','UZ','VA','VC','VE','VG','VI','VN','VU','WF','WS','YE','YT','ZA','ZM','ZW']::text[]) then raise exception 'Invalid country.' using errcode='PT400'; end if;
  perform nobio_private.rate('presence:'||who,12);
  insert into nobio_private.presence values(who,code,now()) on conflict(owner) do update set country=excluded.country,seen=excluded.seen;
  insert into nobio_private.presence_buckets values(date_trunc('minute',now()),who) on conflict do nothing;
  return true;
end $$;

create function public.nobio_world() returns jsonb language sql stable security definer set search_path='' as $$
with cutoff as (select date_trunc('minute',now()) as t),
 visitors as (select distinct b.owner from nobio_private.presence_buckets b, cutoff where b.bucket>=t-interval '30 minutes' and b.bucket<t),
 grouped as (
   select country,count(*) active,0::bigint joins,0::bigint posts from visitors v join nobio_private.presence p using(owner) where country is not null group by country
   union all select p.country,0,count(*),0 from nobio_private.presence p join nobio_private.guests g on g.id=p.owner,cutoff
     where p.country is not null and g.joined>=t-interval '24 hours' and g.joined<t group by p.country
   union all select country,0,0,count(*) from nobio_private.posts,cutoff where country is not null and not hidden
     and created>=t-interval '24 hours' and created<t group by country having count(distinct owner)>=5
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

revoke all on function public.nobio_snapshot(uuid), public.nobio_text(text,uuid), public.nobio_random(),
  public.nobio_restore_key(text), public.nobio_resume_identity(), public.nobio_mutate(jsonb), public.nobio_heartbeat(text), public.nobio_world() from public,anon,authenticated;
grant execute on function public.nobio_snapshot(uuid), public.nobio_text(text,uuid), public.nobio_random(), public.nobio_world() to anon,authenticated;
grant execute on function public.nobio_restore_key(text), public.nobio_resume_identity(), public.nobio_mutate(jsonb), public.nobio_heartbeat(text) to authenticated;
commit;
