-- Reply-level reports and moderation, author deletion of replies, duplicate detection and a staff queue.
begin;

alter table nobio_private.comments add column moderated_body text check(length(moderated_body)<=400);
alter table nobio_private.reports drop constraint reports_pkey;
alter table nobio_private.reports
  add column id bigint generated always as identity primary key,
  add column comment uuid,
  add column resolved timestamptz,
  add foreign key(post,comment) references nobio_private.comments(post,id);
create unique index report_once on nobio_private.reports(owner,post,coalesce(comment,'00000000-0000-0000-0000-000000000000'::uuid));
create index reports_open on nobio_private.reports(post,comment) where resolved is null;
alter table nobio_private.moderation_events
  add column comment uuid,
  add column staff uuid references auth.users(id) on delete set null,
  add foreign key(post,comment) references nobio_private.comments(post,id);

-- Punctuation, spacing and letter case do not make spam original.
create function nobio_private.fingerprint(body text) returns text language sql immutable set search_path='' as $$
  select case when body='' then null else encode(sha256(convert_to(
    coalesce(nullif(lower(regexp_replace(body,'[[:space:][:punct:]]+','','g')),''),body),'UTF8')),'hex') end
$$;
create function nobio_private.apply_fingerprint() returns trigger language plpgsql set search_path='' as $$
begin new.fingerprint:=nobio_private.fingerprint(new.body); return new; end $$;
alter table nobio_private.posts add column fingerprint text;
alter table nobio_private.comments add column fingerprint text;
update nobio_private.posts set fingerprint=nobio_private.fingerprint(body);
update nobio_private.comments set fingerprint=nobio_private.fingerprint(body);
create trigger post_fingerprint before insert or update of body on nobio_private.posts
  for each row execute function nobio_private.apply_fingerprint();
create trigger comment_fingerprint before insert or update of body on nobio_private.comments
  for each row execute function nobio_private.apply_fingerprint();
create index posts_fingerprint on nobio_private.posts(fingerprint,created desc);
create index comments_fingerprint on nobio_private.comments(fingerprint,created desc);

create function nobio_private.apply_report_comment() returns trigger language plpgsql set search_path='' as $$
begin new.comment:=nullif(current_setting('nobio.report_comment',true),'')::uuid; return new; end $$;
create trigger report_comment_before_insert before insert on nobio_private.reports
  for each row execute function nobio_private.apply_report_comment();

-- Duplicate rules. Very short lines such as "same" are common and only limited per author.
create function nobio_private.reject_duplicate(who uuid, operation text, body_value text, post_id uuid)
returns void language plpgsql set search_path='' as $$
declare print text := nobio_private.fingerprint(body_value); substantial boolean := char_length(body_value)>=12;
begin
  if print is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(operation||print,1));
  if operation='post' then
    if exists(select 1 from nobio_private.posts where fingerprint=print and owner=who and created>now()-interval '24 hours') then
      raise exception 'You already posted this joke.' using errcode='PT409';
    end if;
    if substantial and ((select count(*) from nobio_private.posts where fingerprint=print and created>now()-interval '24 hours')>=2
      or exists(select 1 from nobio_private.posts p where p.fingerprint=print and p.hidden and p.created>now()-interval '30 days')) then
      raise exception 'This joke is already making the rounds. Try a fresh one.' using errcode='PT409';
    end if;
  else
    if exists(select 1 from nobio_private.comments where fingerprint=print and owner=who and post=post_id and created>now()-interval '24 hours')
      or substantial and (select count(*) from nobio_private.comments where fingerprint=print and created>now()-interval '1 hour')>=4 then
      raise exception 'This reply has already been posted.' using errcode='PT409';
    end if;
  end if;
end $$;

alter function public.nobio_mutate(jsonb) rename to nobio_language_mutate;
alter function public.nobio_language_mutate(jsonb) set schema nobio_private;
revoke all on function nobio_private.nobio_language_mutate(jsonb) from public,anon,authenticated;

create function public.nobio_mutate(payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare operation text := payload->>'action'; who uuid; reply uuid; joke uuid;
begin
  if operation in ('post','comment') and length(btrim(coalesce(payload->>'body','')))>0 then
    who := nobio_private.write_guest();
    joke := case when operation='comment' then (payload->>'post')::uuid end;
    perform nobio_private.reject_duplicate(who,operation,btrim(payload->>'body'),joke);
  elsif operation='delete-reply' then
    who := nobio_private.write_guest();
    perform nobio_private.rate('write:'||who,90);
    update nobio_private.comments set body='',moderated_body=null,country=null,language=null
      where id=(payload->>'comment')::uuid and post=(payload->>'post')::uuid and owner=who and body<>'';
    if not found then raise exception 'Reply unavailable.' using errcode='PT404'; end if;
    return '{"ok":true}'::jsonb;
  elsif operation='delete-guest' and payload->>'confirm'='DELETE' then
    who := nobio_private.write_guest();
    update nobio_private.comments set moderated_body=null,language=null where owner=who;
  end if;
  reply := case when operation='report' then (payload->>'comment')::uuid end;
  if reply is not null and not exists(select 1 from nobio_private.comments
    where id=reply and post=(payload->>'post')::uuid and body<>'') then
    raise exception 'Reply unavailable.' using errcode='PT404';
  end if;
  perform set_config('nobio.report_comment',coalesce(reply::text,''),true);
  return nobio_private.nobio_language_mutate(payload);
end $$;
revoke all on function public.nobio_mutate(jsonb) from public,anon,authenticated;
grant execute on function public.nobio_mutate(jsonb) to authenticated;

-- Hiding a reply empties its public text, so every existing reader already treats it as removed.
create function nobio_private.decide(item_kind text, item uuid, decision text, explanation text, staff_member uuid default null)
returns void language plpgsql set search_path='' as $$
declare joke uuid; changed boolean := true;
begin
  if item_kind='post' then
    joke := item;
    if decision in ('hide','restore') then
      update nobio_private.posts set hidden=(decision='hide') where id=item and body<>''
        and not exists(select 1 from nobio_private.guests g where g.id=posts.owner and g.deleted);
      changed := found;
    end if;
  elsif item_kind='comment' then
    select post into joke from nobio_private.comments where id=item;
    if decision='hide' then
      update nobio_private.comments set moderated_body=body,body='' where id=item and body<>'';
      changed := found;
    elsif decision='restore' then
      update nobio_private.comments set body=moderated_body,moderated_body=null where id=item and moderated_body is not null;
      changed := found;
    end if;
  end if;
  if joke is null or not changed or decision not in ('hide','restore','keep') then
    raise exception 'Content unavailable.' using errcode='PT404';
  end if;
  update nobio_private.reports set resolved=now() where post=joke and resolved is null
    and comment is not distinct from case when item_kind='comment' then item end;
  insert into nobio_private.moderation_events(post,comment,hidden,note,staff)
    values(joke,case when item_kind='comment' then item end,decision='hide',btrim(explanation),staff_member);
end $$;

drop function nobio_private.moderate_joke(uuid,boolean,text);

create table nobio_private.staff (
  auth_id uuid primary key references auth.users(id) on delete cascade,
  added timestamptz not null default now()
);
alter table nobio_private.staff enable row level security;
revoke all on nobio_private.staff from public,anon,authenticated;

-- Staff need a permanent identity on the list and a second factor in the current session.
create function public.nobio_staff(request jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  member boolean := exists(select 1 from nobio_private.staff where auth_id=auth.uid())
    and coalesce(auth.jwt()->>'is_anonymous','true')='false';
  verified boolean := coalesce(auth.jwt()->>'aal','')='aal2';
begin
  if request->>'action'='status' then return jsonb_build_object('staff',member,'verified',member and verified); end if;
  if not member or not verified then raise exception 'Staff access required.' using errcode='PT404'; end if;
  perform nobio_private.rate('staff:'||auth.uid(),120);
  if request->>'action'='queue' then
    return jsonb_build_object(
      'open',coalesce((select jsonb_agg(to_jsonb(q)) from (
        select case when r.comment is null then 'post' else 'comment' end kind,coalesce(r.comment,r.post) id,r.post,
          coalesce(nullif(case when r.comment is null then p.body else c.body end,''),c.moderated_body,'') body,
          case when r.comment is null then p.hidden else c.moderated_body is not null end hidden,
          count(*) reports,jsonb_agg(distinct r.reason) reasons,nobio_private.ms(min(r.created)) since
        from nobio_private.reports r join nobio_private.posts p on p.id=r.post left join nobio_private.comments c on c.id=r.comment
        where r.resolved is null and case when r.comment is null then p.body<>'' else c.body<>'' end
        group by r.post,r.comment,p.body,p.hidden,c.body,c.moderated_body
        order by bool_or(r.reason in ('Threats','Personal information')) desc,count(*) desc,min(r.created) limit 50) q),'[]'::jsonb),
      'recent',coalesce((select jsonb_agg(to_jsonb(e)) from (
        select case when e.comment is null then 'post' else 'comment' end kind,coalesce(e.comment,e.post) id,e.post,e.note,
          nobio_private.ms(e.created) decided,e.hidden decided_hide,
          coalesce(nullif(case when e.comment is null then p.body else c.body end,''),c.moderated_body,'') body,
          case when e.comment is null then p.hidden and p.body<>'' else c.moderated_body is not null end hidden
        from nobio_private.moderation_events e join nobio_private.posts p on p.id=e.post left join nobio_private.comments c on c.id=e.comment
        order by e.created desc,e.id desc limit 20) e),'[]'::jsonb));
  elsif request->>'action'='decide' then
    if length(btrim(coalesce(request->>'note',''))) not between 1 and 500 then
      raise exception 'Add a short reason.' using errcode='PT400';
    end if;
    perform nobio_private.decide(request->>'kind',(request->>'id')::uuid,request->>'decision',request->>'note',auth.uid());
    return '{"ok":true}'::jsonb;
  end if;
  raise exception 'Unknown action.' using errcode='PT400';
end $$;
revoke all on function public.nobio_staff(jsonb) from public,anon,authenticated;
grant execute on function public.nobio_staff(jsonb) to authenticated;
revoke all on function nobio_private.fingerprint(text), nobio_private.apply_fingerprint(), nobio_private.apply_report_comment(),
  nobio_private.reject_duplicate(uuid,text,text,uuid), nobio_private.decide(text,uuid,text,text,uuid) from public,anon,authenticated;
commit;
