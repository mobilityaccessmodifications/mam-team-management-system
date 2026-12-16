\set ON_ERROR_STOP on

do $$ begin
  assert current_database() ~ '^mam_test_', 'Synthetic database only';
  assert inet_server_addr() is null and current_setting('listen_addresses') = '';
end $$;

begin;
\ir sql-test-auth.sql

create function pg_temp.trade_scope_id(n integer) returns uuid
language sql immutable as $$
  select ('c4440000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

insert into auth.users(id, email, email_confirmed_at)
select pg_temp.trade_scope_id(100 + n), 'trade-scope-' || n || '@example.test', now()
from generate_series(1, 12) n where n <> 9;

insert into public.profiles(id, full_name, app_role, login_name, credentials_valid_after, account_status, disabled_at)
select pg_temp.trade_scope_id(100 + n), 'Synthetic scope ' || n,
  case n when 1 then 'system_admin' when 2 then 'manager' when 10 then 'account' when 11 then 'admin' else 'employee' end,
  'trade-scope-' || n, now() - interval '1 day',
  case when n = 5 then 'disabled' else 'active' end,
  case when n = 5 then now() end
from generate_series(1, 12) n where n <> 9;

insert into public.internal_org_people(id, full_name, company_key, position_title, auth_user_id)
select pg_temp.trade_scope_id(n), 'Synthetic scope ' || n, 'mam', 'Synthetic role', pg_temp.trade_scope_id(100 + n)
from unnest(array[2, 4, 10, 11]) n;

insert into public.internal_org_people(id, full_name, company_key, position_title, auth_user_id, parent_id, is_active)
select pg_temp.trade_scope_id(n), 'Synthetic scope ' || n, 'mam', 'Synthetic role',
  case when n <> 9 then pg_temp.trade_scope_id(100 + n) end, pg_temp.trade_scope_id(2), n <> 6
from unnest(array[3, 5, 6, 7, 8, 9]) n;

insert into private.employee_directory_details(person_id, employment_type, trade_school_enabled)
select pg_temp.trade_scope_id(n),
  case n when 3 then 'part_time' when 7 then 'casual' else 'full_time' end, n not in (8, 11)
from generate_series(2, 11) n;

create or replace function public.get_leave_priority_workspace(p_preview_person_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  raise exception 'Trade-school eligibility called the priority workspace' using errcode = 'ZX001';
end;
$$;

do $$
declare
  target uuid;
  actual uuid[];
  expected uuid[];
  scope record;
begin
  assert has_function_privilege('authenticated', 'public.list_trade_school_leave_entitlements(uuid)', 'EXECUTE');
  assert not has_function_privilege('anon', 'public.list_trade_school_leave_entitlements(uuid)', 'EXECUTE');
  assert not has_function_privilege('service_role', 'public.list_trade_school_leave_entitlements(uuid)', 'EXECUTE');

  for scope in select * from (values
    (3, null::integer, array[3]),
    (2, null, array[2, 3]),
    (10, null, array[10]),
    (11, null, array[2, 3, 4, 10]),
    (1, null, array[2, 3, 4, 10]),
    (1, 2, array[2, 3]),
    (1, 3, array[3]),
    (1, 8, array[]::integer[]),
    (1, 10, array[10]),
    (1, 11, array[2, 3, 4, 10])
  ) cases(actor_id, target_id, expected_ids) loop
    perform pg_temp.set_test_actor(pg_temp.trade_scope_id(100 + scope.actor_id));
    expected := array(select pg_temp.trade_scope_id(n) from unnest(scope.expected_ids) n);
    execute 'set local role authenticated';
    select array(select person_id from public.list_trade_school_leave_entitlements(pg_temp.trade_scope_id(scope.target_id))) into actual;
    execute 'reset role';
    assert actual = expected, format('Wrong trade-school scope for actor %s and preview %s', scope.actor_id, scope.target_id);
  end loop;

  for scope in select * from (values
    (2, 3, null::text), (3, 4, null), (11, 3, null),
    (1, 5, null), (1, 6, null), (1, 9, null), (1, 12, null), (1, 99, null),
    (5, null, null), (12, null, null),
    (3, null, 'anonymous'), (3, null, 'stale'), (1, 3, 'stale'), (3, null, 'missing')
  ) cases(actor_id, target_id, jwt_state) loop
    perform pg_temp.set_test_actor(pg_temp.trade_scope_id(100 + scope.actor_id));
    if scope.jwt_state = 'anonymous' then
      perform set_config('request.jwt.claims', (auth.jwt() || '{"is_anonymous":true}')::text, true);
    elsif scope.jwt_state = 'stale' then
      perform set_config('request.jwt.claims', (auth.jwt() || '{"iat":1}')::text, true);
    elsif scope.jwt_state = 'missing' then
      perform set_config('request.jwt.claim.sub', '', true);
      perform set_config('request.jwt.claims', '{}', true);
    end if;
    target := pg_temp.trade_scope_id(scope.target_id);
    execute 'set local role authenticated';
    begin
      perform public.list_trade_school_leave_entitlements(target);
      raise exception 'Unexpected trade-school access for actor %, preview %, JWT %', scope.actor_id, scope.target_id, scope.jwt_state;
    exception when insufficient_privilege then null;
    end;
    execute 'reset role';
  end loop;
end $$;

rollback;
\echo PASS trade-school eligibility scope, JWT, ACL and priority workspace independence
