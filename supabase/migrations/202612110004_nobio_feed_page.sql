begin;

create function public.nobio_feed_page(feed_kind text, after_offset integer, as_of_ms bigint)
returns jsonb language sql stable security definer set search_path='' as $$
with input as (
  select least(to_timestamp(as_of_ms/1000.0),now()) as as_of
  where feed_kind in ('Latest','Trending','Challenge') and after_offset between 0 and 100000
), candidates as (
  select p.id,p.created,0::bigint score from nobio_private.posts p,input
    where feed_kind in ('Latest','Challenge') and not p.hidden and p.created<=input.as_of
    and (feed_kind <> 'Challenge' or p.challenge=nobio_private.challenge()->>'id')
  union all
  select p.id,p.created,count(*) from nobio_private.posts p
    join nobio_private.reactions r on r.post=p.id cross join input
    where feed_kind='Trending' and not p.hidden and r.active and r.kind in ('laugh','hilarious','dead','tears')
    and r.first_at>input.as_of-interval '24 hours' and r.first_at<=input.as_of
    group by p.id
), page as (
  select * from candidates order by score desc,created desc,id
  offset greatest(after_offset,0) limit 13
)
select jsonb_build_object('posts',coalesce((select jsonb_agg(nobio_private.post_data(p) order by rows.score desc,rows.created desc,rows.id)
  from (select * from page order by score desc,created desc,id limit 12) rows
  join nobio_private.posts p on p.id=rows.id),'[]'::jsonb),
  'next',case when (select count(*) from page)>12 then after_offset+12 else null end)
$$;
revoke all on function public.nobio_feed_page(text,integer,bigint) from public,anon,authenticated;
grant execute on function public.nobio_feed_page(text,integer,bigint) to anon,authenticated;
commit;
