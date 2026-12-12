begin;
alter table nobio_private.comments add column language text check(language ~ '^[a-z]{2}$');

alter function public.nobio_mutate(jsonb) rename to nobio_country_mutate;
alter function public.nobio_country_mutate(jsonb) set schema nobio_private;
revoke all on function nobio_private.nobio_country_mutate(jsonb) from public,anon,authenticated;

create function nobio_private.apply_comment_language() returns trigger
language plpgsql set search_path='' as $$
begin
  new.language:=nullif(current_setting('nobio.comment_language',true),'');
  return new;
end $$;
revoke all on function nobio_private.apply_comment_language() from public,anon,authenticated;
create trigger comment_language_before_insert before insert on nobio_private.comments
for each row execute function nobio_private.apply_comment_language();

create function public.nobio_mutate(payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  if payload->>'action'='comment' then
    perform set_config('nobio.comment_language',coalesce(payload->>'language',''),true);
  end if;
  return nobio_private.nobio_country_mutate(payload);
end $$;
revoke all on function public.nobio_mutate(jsonb) from public,anon,authenticated;
grant execute on function public.nobio_mutate(jsonb) to authenticated;

create or replace function nobio_private.post_data(item nobio_private.posts) returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('id',item.id,'body',item.body,'created',nobio_private.ms(item.created),
   'edited',nobio_private.ms(item.edited),'country',item.country,'language',item.language,'challenge',item.challenge,
   'laughs',(select count(*) from nobio_private.reactions where post=item.id and active and kind in ('laugh','hilarious','dead','tears')),
   'reactions',(select count(*) from nobio_private.reactions where post=item.id and active),
   'comments',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'parent',c.parent,'body',case when c.body='' then 'Reply removed.' else c.body end,
     'created',nobio_private.ms(c.created),'depth',c.depth,'country',case when c.body<>'' then c.country end,'language',case when c.body<>'' then c.language end,'removed',c.body='') order by c.created,c.id)
     from nobio_private.comments c where c.post=item.id),'[]'::jsonb))
$$;

create or replace function public.nobio_text(item_kind text,item_id uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select case when item_kind='post' then
   (select jsonb_build_object('body',body,'country',country,'language',language) from nobio_private.posts where id=item_id and not hidden)
 when item_kind='comment' then
   (select jsonb_build_object('body',c.body,'language',c.language) from nobio_private.comments c join nobio_private.posts p on p.id=c.post
    where c.id=item_id and c.body<>'' and not p.hidden)
 end
$$;
commit;
