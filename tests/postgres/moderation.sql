begin;
delete from nobio_private.quota;
insert into auth.users(id) select ('00000000-0000-4000-a000-'||lpad(n::text,12,'0'))::uuid from generate_series(1,9) n;
insert into nobio_private.staff(auth_id) values('00000000-0000-4000-a000-000000000009');
create function public.fixture_as(n integer, claims jsonb default '{"is_anonymous":true}') returns void language sql as $$
  select set_config('request.jwt.claim.sub','00000000-0000-4000-a000-'||lpad(n::text,12,'0'),true),set_config('request.jwt.claims',claims::text,true)
$$;
set local role authenticated;
do $$
declare joke uuid; reply uuid; reply_body text := 'A reply that crosses the line.'; staff jsonb := '{"is_anonymous":false,"aal":"aal2"}'; queue jsonb;
begin
  perform public.fixture_as(1);
  perform public.nobio_mutate('{"action":"post","body":"Moderation fixture joke."}');
  joke := (public.nobio_snapshot()->'mine'->>0)::uuid;
  begin
    perform public.nobio_mutate('{"action":"post","body":"  moderation FIXTURE joke!! "}');
    raise exception 'author repeated a joke';
  exception when sqlstate 'PT409' then null; end;
  perform public.fixture_as(2);
  perform public.nobio_mutate('{"action":"post","body":"Moderation fixture joke"}');
  perform public.fixture_as(3);
  begin
    perform public.nobio_mutate('{"action":"post","body":"Moderation fixture joke."}');
    raise exception 'coordinated copies were accepted';
  exception when sqlstate 'PT409' then null; end;

  perform public.fixture_as(2);
  perform public.nobio_mutate(jsonb_build_object('action','comment','post',joke,'body',reply_body));
  reply := (public.nobio_snapshot()->'comments'->0->>'id')::uuid;
  perform public.fixture_as(3);
  begin
    perform public.nobio_mutate(jsonb_build_object('action','delete-reply','post',joke,'comment',reply));
    raise exception 'another guest deleted a reply';
  exception when sqlstate 'PT404' then null; end;
  perform public.nobio_mutate(jsonb_build_object('action','report','post',joke,'comment',reply,'reason','Threats'));
  perform public.nobio_mutate(jsonb_build_object('action','report','post',joke,'reason','Spam'));

  assert public.nobio_staff('{"action":"status"}')='{"staff":false,"verified":false}'::jsonb,'guest treated as staff';
  perform public.fixture_as(9,'{"is_anonymous":false,"aal":"aal1"}');
  begin
    perform public.nobio_staff('{"action":"queue"}');
    raise exception 'single-factor staff opened the queue';
  exception when sqlstate 'PT404' then null; end;
  perform public.fixture_as(3,staff);
  begin
    perform public.nobio_staff('{"action":"queue"}');
    raise exception 'unlisted identity opened the queue';
  exception when sqlstate 'PT404' then null; end;
  perform public.fixture_as(9,staff);
  queue := public.nobio_staff('{"action":"queue"}');
  assert jsonb_array_length(queue->'open')=2 and queue->'open'->0->>'kind'='comment','threatening reply was not first in the queue';
  assert queue::text not like '%owner%','queue exposed an account';
  begin
    perform public.nobio_staff(jsonb_build_object('action','decide','kind','comment','id',reply,'decision','hide','note',' '));
    raise exception 'decision recorded without a reason';
  exception when sqlstate 'PT400' then null; end;
  perform public.nobio_staff(jsonb_build_object('action','decide','kind','comment','id',reply,'decision','hide','note','Threat'));
  assert jsonb_array_length(public.nobio_staff('{"action":"queue"}')->'open')=1,'resolved report stayed open';
  assert public.nobio_text('comment',reply) is null,'hidden reply is still public';
  assert public.nobio_snapshot(joke)::text not like '%crosses the line%','hidden reply leaked through a snapshot';
  perform public.nobio_staff(jsonb_build_object('action','decide','kind','comment','id',reply,'decision','restore','note','Reviewed'));
  assert public.nobio_text('comment',reply)->>'body'=reply_body,'restored reply lost its text';
  perform public.nobio_staff(jsonb_build_object('action','decide','kind','post','id',joke,'decision','keep','note','Fine'));
  assert public.nobio_staff('{"action":"queue"}')->'open'='[]'::jsonb,'queue is not empty';
  assert public.nobio_text('post',joke) is not null,'kept joke disappeared';

  perform public.fixture_as(2);
  perform public.nobio_mutate(jsonb_build_object('action','delete-reply','post',joke,'comment',reply));
  assert public.nobio_text('comment',reply) is null,'deleted reply is still public';
  perform public.fixture_as(9,staff);
  begin
    perform public.nobio_staff(jsonb_build_object('action','decide','kind','comment','id',reply,'decision','restore','note','No'));
    raise exception 'staff restored a reply its author deleted';
  exception when sqlstate 'PT404' then null; end;
end $$;
reset role;
do $$ begin
  assert (select count(*) from nobio_private.moderation_events where staff is not null)=3,'decisions are missing from the audit trail';
end $$;
rollback;
