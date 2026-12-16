\set ON_ERROR_STOP on
begin;
do $$ begin
  assert current_database() like 'mam_test_%' and inet_server_addr() is null and current_setting('listen_addresses') = '';
end $$;
\ir unified-role-fixture.sql
insert into private.employee_directory_details(person_id,employment_type)
select id,case when right(id::text,2)='08' then 'casual' else 'full_time' end
from public.internal_org_people where id::text like 'a1000000%';
select pg_temp.set_test_actor('a1000000-0000-4000-8000-000000000009');
insert into private.employee_annual_leave_balances(person_id,hours,as_of,is_example,updated_by)
values ('a1000000-0000-4000-8000-000000000001',80,current_date-8,false,auth.uid());
insert into private.employee_sick_leave_balances(person_id,hours,as_of,updated_by)
values ('a1000000-0000-4000-8000-000000000001',30,current_date-8,auth.uid());
insert into private.leave_accrual_policies(person_id,effective_from,weekly_hours,weekdays,annual_weeks,personal_weeks,enabled,note,actor_user_id)
values ('a1000000-0000-4000-8000-000000000001',current_date-20,38,array[1,2,3,4,5],4,2,true,'Synthetic',auth.uid());
insert into private.leave_payroll_calendars(person_id,calendar_key) values ('a1000000-0000-4000-8000-000000000001','none');
set local track_functions = 'all';
set local role authenticated;
do $$ declare w jsonb; p jsonb; begin
  w := public.get_leave_priority_workspace();
  select x into strict p from jsonb_array_elements(w->'people') x where x->>'personId'='a1000000-0000-4000-8000-000000000001';
  assert w->>'canManageBalances'='true' and p->>'annualAccrualStatus'='current';
  assert (p->>'annualPayrollHours')::numeric=80 and (p->>'sickPayrollHours')::numeric=30;
  assert p->'accrualPolicy'->>'note'='Synthetic' and p->'requestWorkPolicy'->>'calendarKey'='none';
  assert (p->>'annualAvailableHours')::numeric>80 and (p->>'sickAvailableHours')::numeric>30;
end $$;
reset role;
do $$ declare n bigint; begin
  select coalesce(sum(calls),0) into n from pg_stat_xact_user_functions where funcname='get_portal_role_capabilities';
  assert n=1, format('Expected one capability lookup per admin workspace, got %s',n);
  select coalesce(sum(calls),0) into n from pg_stat_xact_user_functions where funcname='annual_leave_accounting_day';
  assert n>0 and n<=9,format('Repeated annual accounting for the same completed days, got %s calls',n);
end $$;
set local role authenticated;
do $$ declare w jsonb; p jsonb; begin
  w:=public.get_leave_priority_workspace('a1000000-0000-4000-8000-000000000001');
  select x into strict p from jsonb_array_elements(w->'people') x;
  assert p->>'personId'='a1000000-0000-4000-8000-000000000001' and p->>'canViewBalance'='true';
  assert (p->>'annualPayrollHours')::numeric=80 and p->>'canViewSickBalance'='false';
  assert not (p ? 'sickPayrollHours' or p ? 'accrualPolicy' or p ? 'accrualReviewDate') and p->>'sickHours' is null;
  assert w->'payrollImports'='[]'::jsonb and w->>'canManageBalances'='false';
end $$;
reset role;
select pg_temp.set_test_actor('a1000000-0000-4000-8000-000000000001');
set local role authenticated;
do $$ begin
  begin
    perform public.get_leave_priority_workspace('a1000000-0000-4000-8000-000000000002');
    raise exception 'Employee acquired another profile';
  exception when insufficient_privilege then null; end;
end $$;
rollback;
