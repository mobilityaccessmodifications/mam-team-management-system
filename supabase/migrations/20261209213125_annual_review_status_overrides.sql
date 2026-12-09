-- Store annual classifications independently of review records and their audit trail.
create table private.annual_review_status_overrides (
  employee_person_id uuid not null references public.internal_org_people(id) on delete cascade,
  cycle text not null check (cycle ~ '^(20[0-9]{2}|2100)$'),
  status text not null check (status in ('Not Eligible', 'Completed', 'Directors Review')),
  primary key (cycle, employee_person_id)
);

alter table private.annual_review_status_overrides enable row level security;
revoke all on private.annual_review_status_overrides from public, anon, authenticated, service_role;

-- This is called only by the workspace RPCs after they have scoped the viewer
-- and projected the reviews and candidates. Admins already have company-wide
-- status visibility in the annual report, including people without a review.
create function private.annual_review_workspace_status_overrides(
  p_person_id uuid, p_role text, p_candidates jsonb, p_reviews jsonb
) returns jsonb
language sql stable set search_path = '' as $$
  select case when count(*) = 0 then '{}'::jsonb else jsonb_build_object('statusOverrides', jsonb_agg(jsonb_build_object(
    'employee', private.performance_review_identity(o.employee_person_id),
    'cycle', o.cycle,
    'status', o.status
  ) order by o.cycle desc, o.employee_person_id)) end
  from private.annual_review_status_overrides o
  join public.internal_org_people p on p.id = o.employee_person_id
  where p.node_kind = 'person' and p.is_active
    and (
      o.employee_person_id = p_person_id
      or p_role in ('admin', 'system_admin')
      or exists (
        select 1 from jsonb_array_elements(p_candidates) candidate
        where candidate->>'id' = o.employee_person_id::text
      )
      or exists (
        select 1 from jsonb_array_elements(p_reviews) review
        where review->'employee'->>'id' = o.employee_person_id::text and review->>'cycle' = o.cycle
      )
    );
$$;

revoke all on function private.annual_review_workspace_status_overrides(uuid, text, jsonb, jsonb)
  from public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.performance_review_workspace_for_delegate(p_person_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare viewer record; candidates jsonb; reviews jsonb;
begin
  select * into strict viewer from private.performance_review_preview_actor(p_person_id);
  if viewer.role<>'manager' then raise exception 'Assigned Manager required.' using errcode='42501'; end if;
  select coalesce(jsonb_agg(private.performance_review_identity(p.id) order by p.company_key,p.full_name,p.id),'[]') into candidates
    from public.internal_org_people p where private.performance_review_candidate(p.id,viewer.person_id);
  select coalesce(jsonb_agg(private.performance_review_delegate_project(r,viewer.person_id,viewer.target_user_id)
    order by r.cycle,r.due_date,r.review_no),'[]') into reviews from private.performance_reviews r
    where private.performance_review_preview_audience(r,viewer.person_id,'manager') is not null;
  return jsonb_build_object('viewerContext',jsonb_build_object('actorUserId',viewer.actor_user_id,'personId',viewer.person_id,
    'role',viewer.role,'displayName',viewer.display_name),'reviews',reviews,'startablePeople',candidates)
    || private.annual_review_workspace_status_overrides(viewer.person_id, viewer.role, candidates, reviews);
end $function$;

CREATE OR REPLACE FUNCTION public.performance_review_workspace_for_preview(p_person_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare viewer record; candidates jsonb; reviews jsonb;
begin
  select * into strict viewer from private.performance_review_preview_actor(p_person_id);
  select coalesce(jsonb_agg(private.performance_review_identity(p.id) order by p.company_key,p.full_name,p.id),'[]') into candidates
    from public.internal_org_people p where (viewer.role='manager' and private.performance_review_candidate(p.id,viewer.person_id))
      or (viewer.role in ('admin','system_admin') and private.performance_review_admin_candidate(p.id,viewer.person_id));
  select coalesce(jsonb_agg(private.performance_review_preview_project(r,viewer.person_id,viewer.role,viewer.target_user_id)
    order by r.cycle,r.due_date,r.review_no),'[]') into reviews from private.performance_reviews r
    where private.performance_review_preview_audience(r,viewer.person_id,viewer.role) is not null;
  return jsonb_build_object('viewerContext',jsonb_build_object('actorUserId',viewer.actor_user_id,'personId',viewer.person_id,
    'role',viewer.role,'displayName',viewer.display_name),'reviews',reviews,'startablePeople',candidates)
    || private.annual_review_workspace_status_overrides(viewer.person_id, viewer.role, candidates, reviews);
end $function$;

CREATE OR REPLACE FUNCTION public.performance_review_workspace()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare actor record; candidates jsonb; reviews jsonb;
begin
  select * into actor from private.performance_review_actor();
  select coalesce(jsonb_agg(private.performance_review_identity(p.id) order by p.company_key,p.full_name,p.id),'[]') into candidates from public.internal_org_people p where (actor.role='manager' and private.performance_review_candidate(p.id,actor.person_id))
      or (actor.role in ('admin','system_admin') and private.performance_review_admin_candidate(p.id,actor.person_id));
  select coalesce(jsonb_agg(private.performance_review_project(r) order by r.cycle,r.due_date,r.review_no),'[]') into reviews from private.performance_reviews r where private.performance_review_audience(r) is not null;
  return jsonb_build_object('viewerContext',jsonb_build_object('actorUserId',actor.actor_user_id,'personId',actor.person_id,'role',actor.role,'displayName',actor.display_name),'reviews',reviews,'startablePeople',candidates)
    || private.annual_review_workspace_status_overrides(actor.person_id, actor.role, candidates, reviews);
end $function$;

CREATE OR REPLACE FUNCTION public.get_annual_review_report(p_cycle text DEFAULT NULL::text, p_include_inactive boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor record;
  v_cycle text;
  v_as_of_date date;
  v_rows jsonb;
  v_summary jsonb;
  v_years jsonb;
begin
  -- Reuse People Hub's active-account role policy; Managers are restricted to their authorised review candidates; HR retains company-wide visibility.
  select * into v_actor from private.performance_review_actor();
  if v_actor.role is null or v_actor.role not in ('admin', 'system_admin', 'manager') then
    raise exception 'Annual review report access denied.' using errcode = '42501';
  end if;

  v_cycle := coalesce(nullif(btrim(p_cycle), ''),
    to_char(current_timestamp at time zone 'Australia/Melbourne', 'YYYY'));
  if v_cycle !~ '^[0-9]{4}$' or v_cycle::integer not between 2000 and 2100 then
    raise exception 'Invalid review year.' using errcode = '22023';
  end if;
  v_as_of_date := least(
    (current_timestamp at time zone 'Australia/Melbourne')::date,
    make_date(v_cycle::integer, 12, 31)
  );

  with source_rows as (
    select
      person.id as employee_id,
      person.full_name as employee_name,
      person.company_key,
      coalesce(details.team_name, '') as department,
      coalesce(person.position_title, '') as job_title,
      person.is_active,
      person.started_date,
      override.status as status_override,
      review.id as review_id,
      review.review_no,
      review.due_date,
      review.self_submitted_at,
      review.manager_completed_at,
      review.finalised_at,
      manager_person.full_name as manager_name,
      trigger_event.at as triggered_at,
      trigger_event.actor_user_id as triggered_by_user_id,
      coalesce(
        nullif(btrim(actor_person.full_name), ''),
        nullif(btrim(actor_profile.full_name), ''),
        nullif(btrim(actor_profile.preferred_name), '')
      ) as triggered_by_name
    from public.internal_org_people person
    left join private.employee_directory_details details on details.person_id = person.id
    left join private.annual_review_status_overrides override
      on override.employee_person_id = person.id and override.cycle = v_cycle
    left join private.performance_reviews review
      on review.employee_person_id = person.id and review.cycle = v_cycle
    left join public.internal_org_people manager_person on manager_person.id = review.assigned_manager_person_id
    left join lateral (
      select event.at, event.actor_user_id
      from private.performance_review_events event
      where event.review_id = review.id and event.kind = 'start'
      order by event.at, event.id
      limit 1
    ) trigger_event on true
    left join public.profiles actor_profile on actor_profile.id = trigger_event.actor_user_id
    left join public.internal_org_people actor_person
      on actor_person.auth_user_id = trigger_event.actor_user_id
     and actor_person.node_kind = 'person'
    where person.node_kind = 'person'
      and (coalesce(p_include_inactive, false) or person.is_active)
      and (v_actor.role in ('admin','system_admin')
        or (v_actor.role = 'manager'
          and private.performance_review_candidate(person.id, v_actor.person_id)))
  ), report_rows as (
    select s.*,
      coalesce(s.status_override, case
        when s.review_id is null and s.started_date is not null
          and s.started_date > (v_as_of_date - interval '1 year')::date then 'Not Eligible'
        when s.review_id is null then 'Not Triggered'
        when s.finalised_at is not null then 'Finalised'
        when s.self_submitted_at is not null and s.manager_completed_at is not null
          then 'Awaiting Finalisation'
        when s.self_submitted_at is not null then 'Awaiting Manager'
        when s.manager_completed_at is not null then 'Awaiting Employee'
        else 'Awaiting Both'
      end) as status,
      case
        when s.status_override = 'Not Eligible' then false
        when s.started_date is null then null
        else s.started_date <= (v_as_of_date - interval '1 year')::date
      end as eligible
    from source_rows s
  )
  select
    coalesce(jsonb_agg(
      jsonb_build_object(
        'employeeId', employee_id,
        'employeeName', employee_name,
        'company', case company_key when 'mam' then 'MAM'
                                    when 'equipsy' then 'Equipsy'
                                    else company_key end,
        'department', department,
        'jobTitle', job_title,
        'employeeActive', is_active,
        'employmentStartDate', started_date,
        'eligible', eligible,
        'reviewYear', v_cycle,
        'reviewId', review_id,
        'reviewNo', review_no,
        'managerName', manager_name,
        'reviewTriggered', review_id is not null,
        'triggeredBy', triggered_by_name,
        'triggeredByUserId', triggered_by_user_id,
        'triggeredAt', triggered_at,
        'triggeredDate', (triggered_at at time zone 'Australia/Melbourne')::date,
        'employeeCompleted', self_submitted_at is not null,
        'employeeCompletedAt', self_submitted_at,
        'employeeCompletionDate', (self_submitted_at at time zone 'Australia/Melbourne')::date,
        'managerCompleted', manager_completed_at is not null,
        'managerCompletedAt', manager_completed_at,
        'managerCompletionDate', (manager_completed_at at time zone 'Australia/Melbourne')::date,
        'finalisedAt', finalised_at,
        'dueDate', due_date,
        'status', status
      )
      order by company_key, department, employee_name, employee_id
    ), '[]'::jsonb),
    jsonb_build_object(
      'totalEmployees', count(*),
      'triggered', count(*) filter (where review_id is not null),
      'notTriggered', count(*) filter (where status = 'Not Triggered'),
      'notEligible', count(*) filter (where status = 'Not Eligible'),
      'employeeCompleted', count(*) filter (where self_submitted_at is not null),
      'managerCompleted', count(*) filter (where manager_completed_at is not null),
      'awaitingBoth', count(*) filter (where status = 'Awaiting Both'),
      'awaitingEmployee', count(*) filter (where status = 'Awaiting Employee'),
      'awaitingManager', count(*) filter (where status = 'Awaiting Manager'),
      'awaitingFinalisation', count(*) filter (where status = 'Awaiting Finalisation'),
      'finalised', count(*) filter (where status = 'Finalised'),
      'completed', count(*) filter (where status = 'Completed'),
      'directorsReview', count(*) filter (where status = 'Directors Review')
    )
  into v_rows, v_summary
  from report_rows;

  select coalesce(jsonb_agg(year order by year), '[]'::jsonb) into v_years
  from (
    select distinct cycle as year from private.performance_reviews
    union select distinct cycle from private.annual_review_status_overrides
    union select to_char(current_timestamp at time zone 'Australia/Melbourne', 'YYYY')
  ) cycles;

  return jsonb_build_object(
    'reviewYear', v_cycle,
    'asOfDate', v_as_of_date,
    'includesInactive', coalesce(p_include_inactive, false),
    'generatedAt', current_timestamp,
    'availableYears', v_years,
    'summary', v_summary,
    'rows', v_rows
  );
end;
$function$;
