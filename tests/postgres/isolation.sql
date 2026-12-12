insert into auth.users(id) values
 ('00000000-0000-4000-8000-000000000001'),
 ('00000000-0000-4000-8000-000000000002'),
 ('00000000-0000-4000-8000-000000000003'),
 ('00000000-0000-4000-8000-000000000004');
begin;
set local role authenticated;
select set_config('request.jwt.claims','{"is_anonymous":false}',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000004',true);
do $$ begin
  begin
    perform public.nobio_mutate('{"action":"session"}');
    raise exception 'unlinked permanent identity bypassed anonymous enrollment';
  exception when insufficient_privilege then null;
  end;
end $$;
select set_config('request.jwt.claims','{"is_anonymous":true}',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select public.nobio_mutate('{"action":"post","body":"Isolated PostgreSQL joke."}');
select set_config('nobio.test_post',public.nobio_snapshot()->'mine'->>0,true);
select set_config('nobio.revoked_key',public.nobio_mutate('{"action":"issue-recovery"}')->>'code',true) is not null;
select public.nobio_mutate('{"action":"revoke-recovery"}');
select set_config('nobio.test_key',public.nobio_mutate('{"action":"issue-recovery"}')->>'code',true) is not null;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
select public.nobio_mutate(jsonb_build_object('action','reaction','post',current_setting('nobio.test_post'),'kind','laugh','active',true));
select public.nobio_mutate(jsonb_build_object('action','bookmark','post',current_setting('nobio.test_post'),'active',true));
select public.nobio_mutate(jsonb_build_object('action','comment','post',current_setting('nobio.test_post'),'body','Isolated reply.'));
do $$ begin
  assert public.nobio_snapshot()->'mine'='[]'::jsonb,'borrowed ownership';
  assert public.nobio_snapshot()->'saved' ? current_setting('nobio.test_post'),'bookmark lost';
  assert not has_schema_privilege('nobio_private','usage'),'private schema exposed';
  begin
    perform public.nobio_mutate(jsonb_build_object('action','delete','post',current_setting('nobio.test_post')));
    raise exception 'cross-account delete succeeded';
  exception when sqlstate 'PT404' then null;
  end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000003',true);
do $$ begin
  begin
    perform public.nobio_restore_key(current_setting('nobio.revoked_key'));
    raise exception 'revoked recovery key succeeded';
  exception when sqlstate 'PT400' then null;
  end;
end $$;
select public.nobio_restore_key(current_setting('nobio.test_key'));
do $$ begin
  assert public.nobio_snapshot()->'mine' ? current_setting('nobio.test_post'),'key transferred no history';
  assert jsonb_array_length(public.nobio_snapshot()->'notifications')=2,'reaction and reply history lost';
  assert public.nobio_snapshot()->'received'->0->>'count'='1','reaction count lost';
  assert public.nobio_snapshot()->'recovery'->>'key'='false','key was not consumed';
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$ begin assert public.nobio_snapshot()->>'session'='false','old auth still owns records'; end $$;
select set_config('request.jwt.claims','{"is_anonymous":false,"amr":[{"method":"otp","timestamp":1}]}',true);
do $$ begin assert not public.nobio_resume_identity(),'stale verification reactivated identity'; end $$;
select set_config('request.jwt.claims',jsonb_build_object('is_anonymous',false,'amr',
  jsonb_build_array(jsonb_build_object('method','otp','timestamp',ceil(extract(epoch from clock_timestamp()))+1)))::text,true);
do $$ begin
  assert public.nobio_resume_identity(),'fresh verified identity failed to resume';
  assert public.nobio_snapshot()->'mine' ? current_setting('nobio.test_post'),'verified identity lost original post';
end $$;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
do $$ begin
  assert public.nobio_snapshot()->'mine'='[]'::jsonb,'unauthenticated private leak';
  assert jsonb_array_length(public.nobio_snapshot()->'posts')=1,'public feed unavailable';
  assert not has_function_privilege('public.nobio_mutate(jsonb)','execute'),'anonymous mutation grant';
end $$;
commit;

begin;
set local role authenticated;
select set_config('request.jwt.claims','{"is_anonymous":true}',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
reset role;
-- Seed a capped writer in the disposable database to avoid minute-boundary races between requests.
insert into nobio_private.quota values (
  'post:'||(select owner from nobio_private.identities where auth_id='00000000-0000-4000-8000-000000000001'),
  floor(extract(epoch from clock_timestamp())/60), 2)
on conflict(scope) do update set minute=excluded.minute,count=excluded.count;
set local role authenticated;
do $$
begin
  begin
    perform public.nobio_mutate('{"action":"post","body":"Unverified burst"}');
    raise exception 'challenge bypassed';
  exception when sqlstate 'PT428' then null;
  end;
end $$;
reset role;
select set_config('nobio.proof_time', floor(extract(epoch from clock_timestamp()))::text,true);
select set_config('nobio.proof_nonce', '0123456789abcdef0123456789abcdef',true);
select set_config('nobio.proof', encode(extensions.hmac(
  '00000000-0000-4000-8000-000000000001:post:'||current_setting('nobio.proof_time')||':'||current_setting('nobio.proof_nonce'),
  repeat('f',64),'sha256'),'hex'),true);
set local role authenticated;
do $$
declare payload jsonb := jsonb_build_object('action','post','body','Verified burst',
  'verificationTime',current_setting('nobio.proof_time'),'verificationNonce',current_setting('nobio.proof_nonce'),
  'verificationProof',current_setting('nobio.proof'));
begin
  assert public.nobio_mutate(payload)->>'ok'='true','verified write did not succeed';
  begin
    perform public.nobio_mutate(payload||'{"body":"Replayed burst"}');
    raise exception 'verification replay succeeded';
  exception when sqlstate 'PT428' then null;
  end;
end $$;
reset role;
select set_config('nobio.test_post', (select id::text from nobio_private.posts where body='Isolated PostgreSQL joke.'),true);
select nobio_private.decide('post',current_setting('nobio.test_post')::uuid,'hide','Isolated moderation fixture');
set local role anon;
do $$ begin
  assert public.nobio_text('post',current_setting('nobio.test_post')::uuid) is null,'moderated joke leaked through public content lookup';
  assert not has_schema_privilege('nobio_private','usage'),'moderation boundary exposed';
end $$;
rollback;

begin;
insert into nobio_private.posts(owner,body,created)
select i.owner,'Pagination fixture '||n,now()-make_interval(secs=>n)
from generate_series(1,14) n cross join nobio_private.identities i
where i.auth_id='00000000-0000-4000-8000-000000000001';
set local role anon;
do $$
declare
  anchor bigint := floor(extract(epoch from clock_timestamp())*1000);
  first_page jsonb := public.nobio_feed_page('Latest',0,anchor);
  second_page jsonb := public.nobio_feed_page('Latest',12,anchor);
begin
  assert jsonb_array_length(first_page->'posts')=12,'first feed page did not use its limit';
  assert first_page->>'next'='12','first feed page has no continuation';
  assert jsonb_array_length(second_page->'posts')=3,'second feed page is incomplete';
  assert second_page->'next'='null'::jsonb,'last feed page has continuation';
  assert not exists(
    select 1 from jsonb_array_elements(first_page->'posts') a
    join jsonb_array_elements(second_page->'posts') b on a->>'id'=b->>'id'
  ),'feed pages overlap';
  assert not (first_page->'posts'->0 ? 'owner'),'public page exposed private owner';
  assert jsonb_array_length(public.nobio_feed_page('Trending',0,anchor)->'posts')=1,'trending page ignored reaction eligibility';
end $$;
rollback;

begin;
delete from nobio_private.quota where scope like 'post:%';
select set_config('request.jwt.claims','{"is_anonymous":true}',true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
select set_config('nobio.geo_time',floor(extract(epoch from clock_timestamp()))::text,true);
do $$
declare operation text;
begin
  foreach operation in array array['post','comment','presence'] loop
    perform set_config('nobio.geo_'||operation,encode(extensions.hmac(
      'country:'||auth.uid()||':'||operation||':DE:'||current_setting('nobio.geo_time'),repeat('e',64),'sha256'),'hex'),true);
  end loop;
end $$;
set local role authenticated;
select set_config('nobio.geo_post_id',public.nobio_snapshot()->'mine'->>0,true);
do $$
declare
  joke jsonb := jsonb_build_object('action','post','body','Country and language are independent.','language','hi',
    'country','DE','countryTime',current_setting('nobio.geo_time'),'countryProof',current_setting('nobio.geo_post'));
  reply jsonb := jsonb_build_object('action','comment','post',current_setting('nobio.geo_post_id'),'body','Country proof fixture.','language','ur',
    'country','DE','countryTime',current_setting('nobio.geo_time'),'countryProof',current_setting('nobio.geo_comment'));
  item uuid;
begin
  begin
    perform public.nobio_mutate(joke-'countryProof');
    raise exception 'unsigned country was accepted';
  exception when sqlstate 'PT400' then null;
  end;
  begin
    perform public.nobio_heartbeat('DE');
    raise exception 'unsigned presence country was accepted';
  exception when sqlstate 'PT400' then null;
  end;
  perform public.nobio_mutate(joke||'{"body":"Private default fixture."}'::jsonb);
  select (p->>'id')::uuid into item from jsonb_array_elements(public.nobio_snapshot()->'posts') p where p->>'body'='Private default fixture.';
  assert public.nobio_text('post',item)->>'country' is null,'default consent leaked country';
  perform public.nobio_mutate('{"action":"country-privacy","field":"disclose","enabled":true}');
  perform public.nobio_mutate(joke);
  select (p->>'id')::uuid into item from jsonb_array_elements(public.nobio_snapshot()->'posts') p where p->>'body'='Country and language are independent.';
  assert public.nobio_text('post',item)->>'country'='DE','verified consent did not disclose country';
  assert public.nobio_text('post',item)->>'language'='hi','country changed the post language';
  perform public.nobio_mutate(reply);
  assert public.nobio_snapshot((reply->>'post')::uuid)->'posts' @> '[{"comments":[{"country":"DE","language":"ur","body":"Country proof fixture."}]}]'::jsonb,
    'verified country was not added to comment';
  perform public.nobio_mutate('{"action":"country-privacy","field":"aggregate","enabled":true}');
  assert public.nobio_heartbeat('DE',current_setting('nobio.geo_time'),current_setting('nobio.geo_presence'));
  perform public.nobio_mutate('{"action":"country-privacy","field":"disclose","enabled":false}');
  assert public.nobio_text('post',item)->>'country' is null,'country remained on historical joke';
  assert not (public.nobio_snapshot((reply->>'post')::uuid)->'posts' @> '[{"comments":[{"country":"DE","language":"ur","body":"Country proof fixture."}]}]'::jsonb),
    'country remained on historical comment';
  assert public.nobio_snapshot((reply->>'post')::uuid)->'posts' @> '[{"comments":[{"country":null,"language":"ur","body":"Country proof fixture."}]}]'::jsonb,
    'country withdrawal changed the comment language';
  assert public.nobio_country_privacy() = '{"disclose":false,"aggregate":true}'::jsonb,'consents were not independent';
  perform public.nobio_mutate('{"action":"country-privacy","field":"aggregate","enabled":false}');
end $$;
reset role;
do $$ begin
  assert not exists(select 1 from nobio_private.presence where country='DE'),'aggregate opt-out kept country';
  assert public.nobio_world()->'regions'='[]'::jsonb,'sparse activity exposed a region';
end $$;
rollback;

begin;
-- This helper signs only isolated fixture requests and is rolled back below.
create function public.fixture_batch(op text,lease text,target text,items jsonb,per_month bigint default 1000000)
returns jsonb language sql security definer set search_path='' as $$
  with r as (select jsonb_build_object('target',target,'lease',lease,'engine','fixture','items',items,
      'perMinute',1000000,'perDay',1000000,'perMonth',per_month)::text as body,
    floor(extract(epoch from clock_timestamp()))::bigint as stamp)
  select public.nobio_translation_batch(op,body,stamp,encode(extensions.hmac(
    op||':'||stamp||':'||encode(sha256(convert_to(body,'UTF8')),'hex'),repeat('d',64),'sha256'),'hex')) from r
$$;
select set_config('nobio.item',(select id::text from nobio_private.posts where not hidden and language is null limit 1),true);
select set_config('nobio.reply',(select id::text from nobio_private.comments where body<>'' limit 1),true);
set local role anon;
do $$
declare
  post jsonb := jsonb_build_object('kind','post','id',current_setting('nobio.item'));
  reply jsonb := jsonb_build_object('kind','comment','id',current_setting('nobio.reply'));
  first text := repeat('a',32);
  rival text := repeat('b',32);
  claimed jsonb;
begin
  begin
    perform public.nobio_translation_batch('claim','{}',floor(extract(epoch from clock_timestamp()))::bigint,repeat('0',64));
    raise exception 'unsigned translation access succeeded';
  exception when insufficient_privilege then null;
  end;
  assert public.fixture_batch('claim',first,'de',jsonb_build_array(post),3)->0->>'state'='busy','monthly character budget ignored';
  claimed := public.fixture_batch('claim',first,'de',jsonb_build_array(post,reply));
  assert jsonb_array_length(claimed)=2 and claimed->0->>'state'='claimed' and claimed->1->>'state'='claimed','batch did not claim both items';
  assert public.fixture_batch('claim',rival,'de',jsonb_build_array(post))->0->>'state'='pending','duplicate work was not suppressed';
  perform public.fixture_batch('finish',rival,'de',jsonb_build_array(post||'{"value":"Stolen","source":"en"}'));
  assert public.fixture_batch('claim',rival,'de',jsonb_build_array(post))->0->>'state'='pending','wrong lease completed a translation';
  perform public.fixture_batch('finish',first,'de',jsonb_build_array(post||'{"value":"Fixture result","source":"en"}',reply||'{"error":true,"refund":true}'));
  assert public.fixture_batch('claim',rival,'de',jsonb_build_array(post))->0->>'value'='Fixture result','finished text was not cached';
  assert public.fixture_batch('claim',rival,'de',jsonb_build_array(reply))->0->>'state'='failed','provider failure was retried without backoff';
  assert public.fixture_batch('claim',rival,'en',jsonb_build_array(post))->0->>'state'='same','detected language did not prevent a same-language call';
  assert (select p->'translation'->>'value' from jsonb_array_elements(public.nobio_snapshot(null,'de')->'posts') p
    where p->>'id'=current_setting('nobio.item'))='Fixture result','snapshot omitted the cached translation';
  assert exists(select 1 from jsonb_array_elements(public.nobio_feed_page('Latest',0,
    ceil(extract(epoch from clock_timestamp())*1000)::bigint,'de')->'posts') p where p->'translation'->>'value'='Fixture result'),
    'feed page omitted the cached translation';
  assert not exists(select 1 from jsonb_array_elements(public.nobio_snapshot(null,'fr')->'posts') p where p ? 'translation'),'wrong language attached';
end $$;
reset role;
do $$ begin
  assert (select chars from nobio_private.translation_usage where period like 'month:%')
    =(select char_length(body) from nobio_private.posts where id=current_setting('nobio.item')::uuid),'character usage does not match provider work';
end $$;
update nobio_private.posts set hidden=true where id=current_setting('nobio.item')::uuid;
do $$ begin
  assert public.fixture_batch('claim',repeat('c',32),'de',jsonb_build_array(jsonb_build_object('kind','post','id',current_setting('nobio.item'))))
    ->0->>'state'='missing','hidden content escaped through the translation cache';
end $$;
update nobio_private.posts set hidden=false,body='Edited fixture.' where id=current_setting('nobio.item')::uuid;
do $$ begin
  assert not exists(select 1 from nobio_private.translations where kind='post' and item=current_setting('nobio.item')::uuid),'edited joke kept its old translation';
end $$;
rollback;
