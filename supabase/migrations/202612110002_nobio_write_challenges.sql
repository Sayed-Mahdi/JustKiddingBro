begin;

create table nobio_private.used_verifications (
  nonce text primary key,
  expires timestamptz not null
);
create index used_verifications_expiry on nobio_private.used_verifications(expires);
alter table nobio_private.used_verifications enable row level security;
revoke all on nobio_private.used_verifications from public, anon, authenticated;

alter function public.nobio_mutate(jsonb) set schema nobio_private;
revoke all on function nobio_private.nobio_mutate(jsonb) from public, anon, authenticated;

create function public.nobio_mutate(payload jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  operation text := payload->>'action';
  who uuid;
  scope_key text;
  soft_limit integer;
  seen integer;
  time_now bigint := floor(extract(epoch from clock_timestamp()));
  minute_now bigint := time_now / 60;
  epoch_text text := payload->>'verificationTime';
  nonce text := payload->>'verificationNonce';
  proof text := payload->>'verificationProof';
  signing_key text;
  message text;
begin
  if operation in ('post','comment','report') then
    who := nobio_private.write_guest();
    scope_key := operation || ':' || who;
    soft_limit := case operation when 'post' then 2 when 'comment' then 4 else 2 end;
    select count into seen from nobio_private.quota where scope=scope_key and minute=minute_now;
    if coalesce(seen,0) >= soft_limit then
      if epoch_text is null or epoch_text !~ '^[0-9]{10}$'
        or nonce is null or nonce !~ '^[0-9a-f]{32}$'
        or proof is null or proof !~ '^[0-9a-f]{64}$' then
        raise exception 'Please verify before continuing.' using errcode='PT428';
      end if;
      if epoch_text::bigint < time_now-30 or epoch_text::bigint > time_now+5 then
        raise exception 'Please verify before continuing.' using errcode='PT428';
      end if;
      select decrypted_secret into signing_key from vault.decrypted_secrets where name='nobio_turnstile_proof';
      message := auth.uid()::text || ':' || operation || ':' || epoch_text || ':' || nonce;
      if signing_key is null or extensions.hmac(message, signing_key, 'sha256') <> decode(proof,'hex') then
        raise exception 'Please verify before continuing.' using errcode='PT428';
      end if;
      insert into nobio_private.used_verifications values(nonce,now()+interval '1 minute') on conflict do nothing;
      if not found then raise exception 'Please verify before continuing.' using errcode='PT428'; end if;
      delete from nobio_private.used_verifications where expires < now();
    end if;
    if operation='report' then perform nobio_private.rate(scope_key,5); end if;
  end if;
  return nobio_private.nobio_mutate(payload);
end $$;

revoke all on function public.nobio_mutate(jsonb) from public, anon, authenticated;
grant execute on function public.nobio_mutate(jsonb) to authenticated;
commit;
