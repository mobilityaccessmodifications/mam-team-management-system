\set ON_ERROR_STOP on
begin;
set local statement_timeout = '10s';
do $$ begin
  assert current_database() like 'mam_test_%' and inet_server_addr() is null and current_setting('listen_addresses') = '';
end $$;
\ir sql-test-auth.sql

insert into auth.users(id, email, email_confirmed_at) values
  ('91e00000-0000-4000-8000-000000000001', 'register-owner@example.test', now()),
  ('91e00000-0000-4000-8000-000000000002', 'register-peer@example.test', now()),
  ('91e00000-0000-4000-8000-000000000003', 'register-admin@example.test', now());

insert into public.profiles(id, full_name, app_role, login_name, credentials_valid_after) values
  ('91e00000-0000-4000-8000-000000000001', 'Synthetic Register Owner', 'employee', 'register-owner', now() - interval '1 day'),
  ('91e00000-0000-4000-8000-000000000002', 'Synthetic Register Peer', 'employee', 'register-peer', now() - interval '1 day'),
  ('91e00000-0000-4000-8000-000000000003', 'Synthetic Register Admin', 'system_admin', 'register-admin', now() - interval '1 day');

insert into public.internal_org_people(id, full_name, company_key, position_title, auth_user_id)
select id, full_name, 'mam', 'Synthetic role', id
from public.profiles
where id in ('91e00000-0000-4000-8000-000000000001', '91e00000-0000-4000-8000-000000000002', '91e00000-0000-4000-8000-000000000003');

insert into private.employee_directory_details(person_id, employment_type, work_email, first_name, last_name, team_name)
values ('91e00000-0000-4000-8000-000000000001', 'full_time', 'register-owner@example.test', 'Synthetic', 'Owner', 'Operation & Accounts');

insert into private.leave_accrual_policies(person_id, effective_from, weekly_hours, weekdays, annual_weeks, personal_weeks, enabled, note)
values ('91e00000-0000-4000-8000-000000000001', current_date - 7, 38, array[1, 2, 3, 4, 5], 4, 2, true, 'Synthetic working week');

-- The employee has enough projected leave in eight weeks but cannot cover a day today.
insert into private.employee_annual_leave_balances(person_id, hours, as_of, is_example, updated_by)
values ('91e00000-0000-4000-8000-000000000001', 1, current_date - 1, false, '91e00000-0000-4000-8000-000000000003');
insert into private.leave_payroll_calendars(person_id, calendar_key)
values ('91e00000-0000-4000-8000-000000000001', 'none');

select pg_temp.set_test_actor('91e00000-0000-4000-8000-000000000001');

insert into public.leave_requests(id, employee_person_id, user_id, leave_type, request_type_label,
  start_date, end_date, business_days, hours, status, submitted_at, employment_type_snapshot, pay_treatment, approval_required, reason)
select fixture.id, '91e00000-0000-4000-8000-000000000001', '91e00000-0000-4000-8000-000000000001',
  'annual', 'Annual leave', fixture.day, fixture.day, 1, 7.6, fixture.status, now(), 'full_time', 'paid_entitlement', true, 'Synthetic leave note'
from (values
  ('91e00000-0000-4000-8000-000000000011'::uuid, cast(date_trunc('week', current_date) as date) + 56, 'submitted'),
  ('91e00000-0000-4000-8000-000000000012'::uuid, cast(date_trunc('week', current_date) as date) + 57, 'submitted'),
  ('91e00000-0000-4000-8000-000000000013'::uuid, cast(date_trunc('week', current_date) as date) + 58, 'cancelled')
) fixture(id, day, status);

insert into private.leave_balance_approvals(request_id, approved_by) values
  ('91e00000-0000-4000-8000-000000000011', '91e00000-0000-4000-8000-000000000003'),
  ('91e00000-0000-4000-8000-000000000013', '91e00000-0000-4000-8000-000000000003');

do $$
declare
  signature text;
begin
  foreach signature in array array['public.list_leave_workspace_requests()', 'public.get_leave_workspace_for_preview(uuid)'] loop
    assert has_function_privilege('authenticated', signature, 'EXECUTE'), signature || ' denied authenticated';
    assert not has_function_privilege('anon', signature, 'EXECUTE'), signature || ' exposed to anon';
    assert not has_function_privilege('service_role', signature, 'EXECUTE'), signature || ' exposed to service_role';
  end loop;
end;
$$;

set local role authenticated;
do $$
declare
  workspace jsonb := public.get_leave_priority_workspace();
  waiting_id constant text := '91e00000-0000-4000-8000-000000000011';
begin
  assert (select array_agg(r.status order by r.start_date) = array['Approved – pending leave balance', 'Pending', 'Cancelled']
    from public.list_leave_workspace_requests() r), 'Owner register did not preserve the three distinct statuses';
  assert workspace->'pendingBalanceCalendarIds' = jsonb_build_array(waiting_id), 'Only the waiting request may be marked on the calendar';
  assert (select count(*) = 1 from jsonb_array_elements(workspace->'requests') item where (item->>'pendingBalance')::boolean);
  assert (select (item->>'canAttach')::boolean and (item->>'pendingBalance')::boolean and not (item->>'balanceSufficient')::boolean
    from jsonb_array_elements(workspace->'requests') item where item->>'id' = waiting_id), 'Waiting request lost its attachment permission or balance check';
  assert (select r.can_decide is false and r.employee_name = 'Synthetic Register Owner' and r.employee_note = 'Synthetic leave note'
    from public.list_leave_workspace_requests() r where r.id = '91e00000-0000-4000-8000-000000000011'), 'Owner register changed decision or display fields';
end;
$$;
reset role;

select pg_temp.set_test_actor('91e00000-0000-4000-8000-000000000002');
set local role authenticated;
do $$
begin
  assert not exists (select 1 from public.list_leave_workspace_requests()), 'Peer received private requests';
end;
$$;
reset role;

select pg_temp.set_test_actor('91e00000-0000-4000-8000-000000000003');
set local role authenticated;
do $$
declare
  owner_requests jsonb := public.get_leave_workspace_for_preview('91e00000-0000-4000-8000-000000000001')->'requests';
  peer_requests jsonb := public.get_leave_workspace_for_preview('91e00000-0000-4000-8000-000000000002')->'requests';
  owner_workspace jsonb := public.get_leave_priority_workspace('91e00000-0000-4000-8000-000000000001');
  peer_workspace jsonb := public.get_leave_priority_workspace('91e00000-0000-4000-8000-000000000002');
begin
  assert (select array_agg(r.status order by r.start_date) = array['Approved – pending leave balance', 'Pending', 'Cancelled']
    from public.list_leave_workspace_requests() r), 'Admin register did not preserve the three distinct statuses';
  assert (select r.can_decide is true from public.list_leave_workspace_requests() r
    where r.id = '91e00000-0000-4000-8000-000000000011'), 'Waiting request lost admin decision permission';
  assert jsonb_path_query_array(owner_requests, '$[*].status') = '["Cancelled", "Pending", "Approved – pending leave balance"]',
    'Owner preview did not preserve register statuses in order';
  assert owner_requests->2->'can_decide' = 'false'::jsonb, 'Owner preview inherited admin decision permission';
  assert peer_requests = '[]'::jsonb, 'Peer preview received private requests';
  assert owner_workspace->'pendingBalanceCalendarIds' = '["91e00000-0000-4000-8000-000000000011"]'::jsonb;
  assert (select count(*) = 2 from jsonb_array_elements(owner_workspace->'requests') item where (item->>'canAttach')::boolean);
  assert peer_workspace->'pendingBalanceCalendarIds' = '[]'::jsonb and peer_workspace->'requests' = '[]'::jsonb,
    'Peer preview inherited admin request metadata';
end;
$$;
reset role;

rollback;
