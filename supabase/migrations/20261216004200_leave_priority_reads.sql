-- Keep write-side payroll, accrual and approval routines unchanged. This read
-- uses a single statement snapshot and retains no state between actors or calls.
begin;
set local search_path = pg_catalog, public;
set local lock_timeout = '3s';
select pg_advisory_xact_lock(hashtextextended('confirmed-test-purge', 0));
lock table private.confirmed_test_purge_schema in share row exclusive mode;

do $migration$
declare
  target record;
  predecessor_hash text := private.confirmed_test_purge_schema_hash();
  stored_hash text;
  original_owner oid;
  original_acl aclitem[];
  entitlement text;
  projection text;
  day_lookup constant text := 'day_state:=private.annual_leave_accounting_day(p_person,day);';
  cached_lookup constant text := $cache$day_state := day_cache[day - first_day + 1];
    if day_state is null then
      day_state := private.annual_leave_accounting_day(p_person,day);
      day_cache[day - first_day + 1] := day_state;
    end if;$cache$;
begin
  select schema_hash into strict stored_hash from private.confirmed_test_purge_schema where singleton;
  if stored_hash is null or predecessor_hash is null or (select count(*) from private.confirmed_test_purge_schema) <> 1 then
    raise exception 'Unexpected Leave catalog baseline.' using errcode = '55000';
  end if;
  -- The scoped calculation below reuses the installed formula bodies. Stop if
  -- eligibility, attachment access, metadata or payroll rules have drifted.
  for target in select * from (values
    ('public.get_leave_priority_workspace_before_accrual(uuid)', 'df5fcba0237d51a08464e53e92043cae52423823a213965712729269f8ba1317'),
    ('public.get_leave_priority_workspace_before_approved_deductions(uuid)', 'c9e40ed65aec2c45a4e4f606e462918fc1c24397c2a9140d332caa835b921419'),
    ('public.get_leave_priority_workspace_before_request_limit(uuid)', '6466cbd3085ef2bdb4b766d15cc33e709fa37b9ae8663e832169994228a3ca8a'),
    ('public.get_leave_priority_workspace_before_carryforward(uuid)', 'bf4994d3bfe0dd8a6fa6d05389b41d273cf59b03bf0541b0f83c212cbf3e73c1'),
    ('public.get_leave_priority_workspace(uuid)', '387adba7c8121c288ec8014047867a1287e521a3d51413167bb51ef477e1511d'),
    ('private.can_submit_team_leave(uuid,uuid)', 'd4e50e65679a4ebc833bfb8d704744e9cffcef5a83561a87f567b3249034f16f'),
    ('private.can_add_my_leave_request_attachment(uuid)', '5b20008e18bbf32d1cbf8e55419bf20a62590049b6d37d5c8d26ab7761dd288f'),
    ('private.is_operational_portal_admin()', '5ec6857459aed38fce5bbfc8bfe1963cd5db8ac2d28f55ad1e1e8862bfc2d8d6'),
    ('private.calculate_employee_leave_accrual(uuid,date)', 'c798f362037f8e9e074b227d42a78574d924195dfe1f05e64a0a6c02dca5e4ab'),
    ('private.calculate_leave_entitlement(uuid,text,date)', '381e3e425e7a35659f8a12385eae0d3015d82fc8b4bed76406dfa8de1cc3e6c3'),
    ('private.project_annual_leave_balance(uuid,date)', '98385266f9a1a77aaf975d95e2fbea2272cf8940601d9230fe6ce26d0e036ec4'),
    ('private.leave_payroll_balance_sufficient(uuid)', '3ca926e6db700a3cae42341a738413ee5ce4eba03ac3d09bb671e44373af5619'),
    ('private.can_view_team_leave_balance(uuid,uuid)', '67085123fe9f6ab24142a148c41576902a1fc0240313eb9e54e08b93bd29ae56'),
    ('public.get_portal_role_capabilities(uuid)', '2cccbc6af5df8aeeb1455a3335830532b89b3f2b860cddcf4b6c8e18ce3ea2c8'),
    ('private.portal_role_policy(uuid)', 'c701b65baacec247c98919064d2b4c375a824c0b01bde00800546453e11d5abd'),
    ('private.has_current_portal_access()', 'e3214e6e8a64c7cc8274d53e73c7fbbf1218521dcac0996cb1477ae91fd62eb8')
  ) as expected(signature, digest) loop
    if encode(sha256(convert_to(pg_get_functiondef(to_regprocedure(target.signature)), 'UTF8')), 'hex')
        is distinct from target.digest then
      raise exception 'Unexpected Leave dependency %', target.signature using errcode = '55000';
    end if;
  end loop;
  select proowner, proacl into strict original_owner, original_acl
    from pg_proc where oid = 'public.get_leave_priority_workspace(uuid)'::regprocedure;
  if original_owner <> 'postgres'::regrole or cardinality(original_acl) is distinct from 2
     or not (original_acl @> array['postgres=X/postgres','authenticated=X/postgres']::aclitem[]) then
    raise exception 'Unexpected Leave privileges for priority workspace.' using errcode = '55000';
  end if;

  -- Keep the two original PL/pgSQL blocks, including the eligibility and
  -- consumption loops. A date can be used by either loop first. The cache is
  -- local to one person, indexed from the bank cutoff, and never returned.
  select prosrc into strict entitlement from pg_proc
    where oid = 'private.calculate_leave_entitlement(uuid,text,date)'::regprocedure;
  select prosrc into strict projection from pg_proc
    where oid = 'private.project_annual_leave_balance(uuid,date)'::regprocedure;
  if cardinality(string_to_array(entitlement, day_lookup)) <> 3
     or cardinality(string_to_array(projection, day_lookup)) <> 2 then
    raise exception 'Unexpected annual day lookups' using errcode = '55000';
  end if;
  entitlement := replace(entitlement, day_lookup, cached_lookup);
  entitlement := replace(entitlement, 'through_day:=cutoff;', 'through_day:=cutoff; first_day:=cutoff+1;');
  entitlement := replace(entitlement, 'return jsonb_build_object(', 'earned_result:=jsonb_build_object(');
  projection := replace(projection, day_lookup, cached_lookup);
  projection := replace(projection,
    $original$c:=private.calculate_leave_entitlement(p_person,'annual',p_start-1);$original$,
    'c:=earned_result;');
  projection := replace(projection, 'return jsonb_build_object(', 'projected_result:=jsonb_build_object(');
  projection := replace(projection, 'projectedDate'',p_start); end if;',
    'projectedDate'',p_start); exit project_balance; end if;');
  if strpos(entitlement, 'first_day:=cutoff+1;') = 0 or strpos(entitlement, 'earned_result:=') = 0
     or strpos(projection, 'c:=earned_result;') = 0 or strpos(projection, 'exit project_balance;') = 0
     or strpos(projection, 'return ') > 0 or strpos(entitlement, 'return ') > 0 then
    raise exception 'Unexpected annual calculation shape' using errcode = '55000';
  end if;
  execute format($ddl$
    create function private.leave_workspace_annual_snapshot(p_person uuid, p_start date, p_project boolean)
    returns jsonb language plpgsql stable security invoker set search_path = ''
    as $annual$
    declare
      p_kind constant text := 'annual';
      p_through date := p_start - 1;
      day_cache jsonb[];
      first_day date;
      earned_result jsonb;
      projected_result jsonb;
    begin
      %s;
      if p_project then
        <<project_balance>>
        %s;
      end if;
      return jsonb_build_object('entitlement', earned_result, 'projection', projected_result);
    end;
    $annual$;
  $ddl$, entitlement, projection);
  revoke all on function private.leave_workspace_annual_snapshot(uuid,date,boolean)
    from public, anon, authenticated, service_role;

  create or replace function public.get_leave_priority_workspace(p_preview_person_id uuid default null)
  returns jsonb language plpgsql stable security definer set search_path = ''
  as $workspace$
  declare
    actor uuid := auth.uid();
    scope_actor uuid;
    scope_person uuid;
    scope_admin boolean;
    scope_role text;
    scope_accounts boolean;
    attach_admin boolean := false;
    attach_access boolean := false;
    calendar_ids uuid[];
    requests jsonb;
    delegates uuid[];
    raw_people jsonb;
    person jsonb;
    people jsonb := '[]';
    metadata jsonb;
    pid uuid;
    work_date date := (now() at time zone 'Australia/Melbourne')::date;
    annual jsonb;
    personal jsonb;
    visible_annual boolean;
    projections jsonb := '{}';
    a jsonb;
    s jsonb;
    c jsonb;
    pr jsonb;
    pol private.leave_accrual_policies%rowtype;
    review private.leave_accrual_day_reviews%rowtype;
    qty numeric;
    approved numeric;
    consumed numeric;
    actual_qty numeric;
    rr record;
  begin
    if actor is null or not private.is_active_portal_account(actor)
      or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then
      raise exception 'An active portal account is required.' using errcode = '42501';
    end if;
    scope_actor := actor;
    scope_person := private.current_active_portal_employee_id();
    if p_preview_person_id is not null then
      if not private.is_system_portal_account_admin() then raise exception 'Only Super Admin can change profile.' using errcode = '42501'; end if;
      select auth_user_id into scope_actor from public.internal_org_people
      where id = p_preview_person_id and is_active and node_kind = 'person';
      if scope_actor is null or not private.is_active_portal_account(scope_actor) then
        raise exception 'An active linked employee is required.' using errcode = '42501';
      end if;
      scope_person := p_preview_person_id;
      requests := public.get_leave_workspace_for_preview(p_preview_person_id)->'requests';
    else
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb) into requests from public.list_leave_workspace_requests() r;
    end if;

    select policy.can_manage_leave_balances, policy.can_manage_accounts, policy.app_role
      into scope_admin, scope_accounts, scope_role
      from public.get_portal_role_capabilities(p_preview_person_id) policy;
    scope_admin := coalesce(scope_admin, false);
    select array_agg(cal.id) into calendar_ids from public.list_leave_calendar_entries() cal;

    -- Normal attachment access includes linked-account checks. Preview uses
    -- the selected account and never inherits the operator's privileges.
    if p_preview_person_id is null then
      attach_admin := private.is_operational_portal_admin() and exists (
        select 1 from public.profiles profile where profile.id = actor
          and profile.app_role in ('admin','system_admin')
          and profile.login_name is not null and profile.account_status = 'active'
      );
      attach_access := private.has_current_portal_access() and (scope_person is not null or attach_admin);
    end if;

    -- A missing link rules out submission but must not remove an authorised
    -- historical attachment. Preserve the raw delegation separately.
    with permitted as materialized (
      select employee.id, employee.full_name, employee.auth_user_id,
        scope_admin or private.can_view_team_leave_balance(employee.id,scope_actor) as team_balance,
        case when scope_accounts then employee.auth_user_id is distinct from scope_actor
             when scope_role = 'manager' then private.can_submit_team_leave(employee.id,scope_actor)
             else false end as can_delegate
      from public.internal_org_people employee
      where employee.is_active and employee.node_kind = 'person'
    )
    select (
      select coalesce(jsonb_agg(jsonb_build_object(
        'personId', p.id, 'name', p.full_name,
        'requestFullDayHours', case when d.employment_type='full_time' then 7.6 else 7.5 end,
        'canSubmit', p.can_delegate and p.auth_user_id is not null and private.is_active_portal_account(p.auth_user_id),
        -- Delegating managers need category eligibility to offer the correct
        -- request types (not a balance). Do not mask it with financial fields.
        'paidLeave', coalesce(d.employment_type in ('full_time','part_time'),false),
        'canViewBalance', coalesce(p.id = scope_person or p.team_balance, false),
        'hours', case when (p.id = scope_person or p.team_balance) and d.employment_type in ('full_time','part_time') then coalesce(b.hours,80) else null end,
        'asOf', case when p.id = scope_person or p.team_balance then b.as_of else null end,
        'canViewSickBalance', p.team_balance,
        'sickHours', case when p.team_balance then s0.hours else null end,
        'sickAsOf', case when p.team_balance then s0.as_of else null end,
        'isExample', case when p.id = scope_person or p.team_balance then coalesce(b.is_example,true) else false end
      ) order by lower(p.full_name)), '[]'::jsonb)
      from permitted p
      left join private.employee_directory_details d on d.person_id = p.id
      left join private.employee_annual_leave_balances b on b.person_id = p.id
      left join private.employee_sick_leave_balances s0 on s0.person_id = p.id
      where p.id = scope_person or p.team_balance or p.can_delegate
    ), array(select id from permitted where can_delegate)
    into raw_people, delegates;

    for person in select value from jsonb_array_elements(raw_people) loop
      pid := (person->>'personId')::uuid;
      visible_annual := coalesce((person->>'canViewBalance')::boolean,false)
        and coalesce((person->>'paidLeave')::boolean,false);
      if coalesce((person->>'canViewBalance')::boolean,false)
          or coalesce((person->>'canViewSickBalance')::boolean,false) then
        -- The combined status is public within this scope. The individual
        -- amounts below remain subject to their separate permissions.
        annual := private.leave_workspace_annual_snapshot(pid, work_date, visible_annual);
        personal := private.calculate_leave_entitlement(pid,'personal',work_date-1);
        person := person || jsonb_build_object('accrualStatus', case
          when annual->'entitlement'->>'status' = 'needs_review' or personal->>'status' = 'needs_review' then 'needs_review'
          when annual->'entitlement'->>'status' = 'current' or personal->>'status' = 'current' then 'current'
          else 'not_configured' end);
        if scope_admin then
          select * into pol from private.leave_accrual_policies where person_id=pid
            order by effective_from desc, created_at desc, id desc limit 1;
          person := person || jsonb_build_object(
            'accrualReviewDate', least(cast(annual->'entitlement'->>'reviewDate' as date), cast(personal->>'reviewDate' as date)),
            'accrualPolicy', case when pol.id is null then null else jsonb_build_object(
              'weeklyHours',pol.weekly_hours,'annualWeeks',pol.annual_weeks,'personalWeeks',pol.personal_weeks,
              'shiftworker',pol.shiftworker,'enabled',pol.enabled,'note',pol.note) end);
        end if;
        select * into pol from private.leave_accrual_policies where person_id=pid and effective_from<=work_date
          order by effective_from desc, created_at desc, id desc limit 1;
        person := person || jsonb_build_object('requestWorkPolicy', case when pol.id is null then null else jsonb_build_object(
          'weeklyHours',pol.weekly_hours,'weekdays',pol.weekdays,
          'calendarKey',(select calendar_key from private.leave_payroll_calendars where person_id=pid)) end);
      end if;
      if visible_annual then
        a := private.leave_bank_basis(pid,'annual');
        c := annual->'entitlement';
        pr := annual->'projection';
        projections := jsonb_set(projections, array[pid::text], pr);
        person:=person||jsonb_build_object('hours',c->'hours','asOf',c->'asOf','annualPayrollHours',a->'bankHours','annualPayrollDate',a->'reportDate',
         'annualApprovedHours',pr->'approvedHours','annualAvailableHours',pr->'availableHours','annualRetainedHours',pr->'retainedHours',
         'annualBalanceSource',a->'sourceKind','annualSourceKind',a->'sourceKind','annualAccrualStatus',c->'status','annualEligibilityStatus',c->'eligibilityStatus','annualEarnedHours',c->'earned','annualCoveredServiceThrough',a->'coveredThrough');
      end if;
      if coalesce((person->>'canViewSickBalance')::boolean,false) then
       s:=private.leave_bank_basis(pid,'personal');
       c:=personal;
       approved:=private.approved_leave_hours_after(pid,array['Sick leave','Carer''s leave'],(s->>'reportDate')::date);
       consumed:=0;
       if s->>'coveredThrough' is not null then
        for review in select distinct on(service_date) * from private.leave_accrual_day_reviews where person_id=pid and service_date>(s->>'coveredThrough')::date and service_date<=(c->>'usageThroughDate')::date order by service_date,created_at desc,id desc loop
         if review.request_fingerprint<>private.leave_accrual_request_fingerprint(pid,review.service_date) then approved:=null;exit;end if;
         qty:=0;
         for rr in select id from public.leave_requests where employee_person_id=pid and status='approved' and pay_treatment='paid_entitlement' and request_type_label in ('Sick leave','Carer''s leave') and review.service_date between start_date and end_date loop
          actual_qty:=private.leave_payroll_day_hours(rr.id,review.service_date);if actual_qty is null then approved:=null;exit;end if;qty:=qty+actual_qty;
         end loop;
         consumed:=consumed+least(review.personal_taken_hours,qty);
        end loop;
       end if;
       person:=person||jsonb_build_object('sickHours',c->'hours','sickAsOf',c->'asOf','sickPayrollHours',s->'bankHours','sickPayrollDate',s->'reportDate',
        'sickApprovedHours',approved,'sickAvailableHours',case when c->>'status'='current' then (c->>'exactHours')::numeric-approved+consumed else null end,
        'sickRetainedHours',s->'retainedHours','sickBalanceSource',s->'sourceKind','sickAccrualStatus',c->'status');
      end if;
      people:=people||jsonb_build_array(person);
     end loop;

    -- Only the register can contribute request IDs. Preserve the employment
    -- snapshot on past requests, including a later change to casual work.
    with eligible as materialized (
      select r.id, r.employee_person_id, r.user_id, r.status, r.evidence_due_date,
        r.record_origin, r.approval_required, r.request_type_label,
        r.status = 'submitted' and approval.request_id is not null as waiting,
        approval.approved_at, employee.is_active,
        private.leave_request_required_hours(r.id) as required,
        case when coalesce(r.employment_type_snapshot, detail.employment_type) = 'full_time'
          then 7.6 else 7.5 end as day_hours,
        projections -> (r.employee_person_id::text) as projected,
        case when approval.request_id is not null and r.status = 'submitted'
          then private.leave_bank_basis(r.employee_person_id,'annual') end as basis
      from public.leave_requests r
      left join private.leave_balance_approvals approval on approval.request_id = r.id
      left join public.internal_org_people employee on employee.id = r.employee_person_id
      left join private.employee_directory_details detail on detail.person_id = r.employee_person_id
      where r.id in (select (entry->>'id')::uuid from jsonb_array_elements(requests) entry)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', item.id, 'pendingBalance', item.waiting, 'evidenceDueDate', item.evidence_due_date,
      'requiredHours', item.required, 'fullDayHours', item.day_hours,
      'canAttach', case when p_preview_person_id is null then
        attach_access and item.status in ('submitted','approved') and
        (attach_admin or coalesce(item.user_id = actor, false) or item.employee_person_id = any(delegates))
      else (item.user_id = scope_actor or scope_admin or item.employee_person_id = any(delegates))
        and item.status in ('submitted','approved') end,
      'balanceSufficient', case
        when (item.waiting and item.is_active and item.record_origin = 'portal'
          and item.approval_required and item.request_type_label = 'Annual leave') is not true then false
        -- An authorised reviewer can have a historical request without access
        -- to today's balance. Return only the original boolean in that case.
        when item.projected is null then private.leave_payroll_balance_sufficient(item.id)
        else coalesce((
          item.projected->>'status' in ('projected','banked_only') and item.projected->>'accrualStatus'='current'
          and item.required>0 and(item.projected->>'availableHours')::numeric>=item.required
          and case when (item.basis->>'coveredThrough')::date<work_date then private.payroll_request_unconsumed_hours(item.employee_person_id,(item.basis->>'coveredThrough')::date,work_date-1) is not null else true end
          and case when item.projected->>'status'='projected' then greatest((item.basis->>'coveredThrough')::date,(item.projected->>'throughDate')::date)>=(item.approved_at at time zone 'Australia/Melbourne')::date
          else item.basis->>'status'='current' and (item.basis->>'updatedAt')::timestamptz>=item.approved_at and (item.basis->>'coveredThrough')::date>=(item.approved_at at time zone 'Australia/Melbourne')::date end
        ), false) end
    )), '[]'::jsonb) into metadata from eligible item;

    return jsonb_build_object(
      'people', people,
      'payrollImports', case when scope_admin then private.payroll_balance_import_projection() else '[]'::jsonb end,
      'canManageBalances', scope_admin,
      'requests', metadata,
      'pendingBalanceCalendarIds', (
        select coalesce(jsonb_agg(r.id),'[]'::jsonb)
        from public.leave_requests r join private.leave_balance_approvals a on a.request_id = r.id
        where r.status = 'submitted' and (
          (p_preview_person_id is null and r.id = any(calendar_ids)
            and (r.user_id=actor or private.can_review_leave_request(r.id)))
          or r.id in (select (entry->>'id')::uuid from jsonb_array_elements(requests) entry)
        )
      )
    );
  end;
  $workspace$;

  if not exists (select 1 from pg_proc where oid = 'public.get_leave_priority_workspace(uuid)'::regprocedure
      and proowner = original_owner and proacl is not distinct from original_acl)
     or not exists (select 1 from pg_proc where oid = 'private.leave_workspace_annual_snapshot(uuid,date,boolean)'::regprocedure
       and proowner = original_owner and proacl = array['postgres=X/postgres']::aclitem[])
     or exists (select 1 from unnest(array['anon','authenticated','service_role']) role_name
       where has_function_privilege(role_name,'private.leave_workspace_annual_snapshot(uuid,date,boolean)','execute')) then
    raise exception 'Unexpected Leave function permissions' using errcode = '55000';
  end if;
  -- Only advance a matching fingerprint. An existing cleanup hold stays in force.
  if stored_hash = predecessor_hash then
    update private.confirmed_test_purge_schema
      set schema_hash = private.confirmed_test_purge_schema_hash()
      where singleton and schema_hash = stored_hash;
    if not found or (select schema_hash from private.confirmed_test_purge_schema where singleton)
        is distinct from private.confirmed_test_purge_schema_hash() then
      raise exception 'Leave catalog baseline changed.' using errcode = '55000';
    end if;
  elsif (select schema_hash from private.confirmed_test_purge_schema where singleton) is distinct from stored_hash
      or private.confirmed_test_purge_schema_hash() is not distinct from stored_hash then
    raise exception 'Leave release changed the existing cleanup hold.' using errcode = '55000';
  end if;
end;
$migration$;
commit;
