begin;

create table nobio_private.moderation_events (
  id bigint generated always as identity primary key,
  post uuid not null references nobio_private.posts(id),
  hidden boolean not null,
  note text not null check (length(note) between 1 and 500),
  actor name not null default session_user,
  created timestamptz not null default now()
);
create index moderation_post_history on nobio_private.moderation_events(post,created desc);
alter table nobio_private.moderation_events enable row level security;
revoke all on nobio_private.moderation_events from public, anon, authenticated;

-- Intended for the database operator, outside the public API.
create function nobio_private.moderate_joke(joke uuid, hide boolean, explanation text)
returns void language plpgsql set search_path='' as $$
begin
  update nobio_private.posts set hidden=hide where id=joke and body<>''
    and not exists(select 1 from nobio_private.guests g where g.id=posts.owner and g.deleted);
  if not found then raise exception 'Joke unavailable for moderation.'; end if;
  insert into nobio_private.moderation_events(post,hidden,note) values(joke,hide,btrim(explanation));
end $$;

revoke all on function nobio_private.moderate_joke(uuid,boolean,text) from public, anon, authenticated;
commit;
