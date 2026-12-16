begin;
set local lock_timeout = '3s';
select pg_advisory_xact_lock(hashtextextended('confirmed-test-purge',0));
lock table private.confirmed_test_purge_schema in share row exclusive mode;
create temporary table warehouse_leave_cc_catalog_before on commit drop as
select schema_hash from private.confirmed_test_purge_schema
where singleton and schema_hash=private.confirmed_test_purge_schema_hash();

create or replace function private.enqueue_leave_notification(
  p_request_id uuid,
  p_event text,
  p_was_approved boolean
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.leave_notification_outbox(request_id, event, payload)
  select request.id, p_event, jsonb_build_object(
    'version', 1,
    'event', p_event,
    'requestId', request.id,
    'wasApproved', p_was_approved,
    'employeeName', coalesce(person.full_name, 'Employee'),
    'company', coalesce(person.company_key, 'mam'),
    'leaveType', request.request_type_label,
    'startDate', request.start_date,
    'endDate', request.end_date,
    'startTime', to_char(request.start_time, 'HH24:MI'),
    'endTime', to_char(request.end_time, 'HH24:MI'),
    'days', request.business_days,
    'hours', request.hours,
    'fullDayHours', case
      when coalesce(request.employment_type_snapshot, detail.employment_type) = 'full_time' then 7.6
      else 7.5
    end,
    'status', case p_event
      when 'leave-approved' then 'Approved'
      when 'leave-declined' then 'Declined'
      when 'leave-cancelled' then 'Cancelled'
      when 'leave-conditionally-approved' then 'Approved – pending leave balance'
      else 'Pending'
    end,
    'employeeNote', request.reason,
    'managerNote', request.manager_note
  ) || case
    -- Snapshot the applicant's team and the eligible work address at submission.
    when p_event='leave-submitted' and person.is_active and person.node_kind='person'
      and person.company_key='mam' and detail.team_name='Warehouse' then coalesce((
        -- Reuse the configured Penny identity and require her leave-review eligibility.
        select jsonb_build_object('reviewCcEmail', lower(btrim(recipient.work_email)))
        from private.performance_review_final_recipients configured
        join public.internal_org_people reviewer
          on reviewer.id=configured.person_id and reviewer.auth_user_id=configured.auth_user_id
          and reviewer.is_active and reviewer.node_kind='person' and reviewer.company_key='mam'
        join private.employee_directory_details recipient on recipient.person_id=reviewer.id
        where configured.slot='penny'
          and exists (
            select 1 from private.resolve_leave_approval_grants(person.id) grant_row
            where grant_row.reviewer_user_id=configured.auth_user_id and grant_row.scope_kind='global'
          )
          and length(btrim(recipient.work_email))<=254
          and btrim(recipient.work_email) ~ '^[^[:space:][:cntrl:]@,;]+@[^[:space:][:cntrl:]@,;]+[.][^[:space:][:cntrl:]@,;]+$'
          and not exists (
            select 1 from private.employee_directory_details other
            where other.person_id<>recipient.person_id
              and lower(btrim(other.work_email))=lower(btrim(recipient.work_email))
          )
      ), '{}'::jsonb)
    else '{}'::jsonb
  end
  from public.leave_requests request
  left join public.internal_org_people person
    on person.id = request.employee_person_id
  left join private.employee_directory_details detail
    on detail.person_id = request.employee_person_id
  where request.id = p_request_id
  on conflict do nothing;
$$;

update private.confirmed_test_purge_schema set schema_hash=private.confirmed_test_purge_schema_hash()
where singleton and schema_hash in (select schema_hash from warehouse_leave_cc_catalog_before);
commit;
