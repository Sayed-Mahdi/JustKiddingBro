create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;

create schema vault;
create table vault.decrypted_secrets(name text primary key,decrypted_secret text);
insert into vault.decrypted_secrets values('nobio_turnstile_proof',repeat('f',64));
insert into vault.decrypted_secrets values('nobio_geo_proof',repeat('e',64));
insert into vault.decrypted_secrets values('nobio_translation_proof',repeat('d',64));
grant usage on schema auth to anon,authenticated;
