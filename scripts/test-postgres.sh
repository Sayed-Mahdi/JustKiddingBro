#!/usr/bin/env bash
set -euo pipefail
cat tests/postgres/auth-fixture.sql supabase/migrations/*.sql tests/postgres/isolation.sql |
  docker run --rm -i --network none --user postgres postgres:17 bash -ceu '
    initdb -D /tmp/nobio-pg -A trust >/dev/null
    pg_ctl -D /tmp/nobio-pg -o "-h \"\" -k /tmp" -w start >/dev/null
    psql -h /tmp -v ON_ERROR_STOP=1
    pg_ctl -D /tmp/nobio-pg -o "-h \"\" -k /tmp" -w restart >/dev/null
    psql -h /tmp -v ON_ERROR_STOP=1 -c "
      begin;
      set local role authenticated;
      set local request.jwt.claim.sub = '\''00000000-0000-4000-8000-000000000001'\'';
      do \$\$ begin
        assert public.nobio_snapshot()->>'\''session'\'' = '\''true'\'', '\''ownership lost after database restart'\'';
        assert jsonb_array_length(public.nobio_snapshot()->'\''mine'\'') = 1, '\''post lost after database restart'\'';
        assert jsonb_array_length(public.nobio_snapshot()->'\''notifications'\'') = 2, '\''history lost after database restart'\'';
      end \$\$;
      rollback;
    "
  '
