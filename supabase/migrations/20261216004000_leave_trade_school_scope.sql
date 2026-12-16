begin;

set local search_path = pg_catalog, public;
set local lock_timeout = '3s';
select pg_advisory_xact_lock(hashtextextended('confirmed-test-purge', 0));
lock table private.confirmed_test_purge_schema in share row exclusive mode;

do $migration$
declare
  predecessor_hash text := private.confirmed_test_purge_schema_hash();
  stored_hash text;
  original_owner oid;
  original_acl aclitem[];
begin
  select schema_hash into strict stored_hash from private.confirmed_test_purge_schema where singleton;
  if stored_hash is null or predecessor_hash is null or (select count(*) from private.confirmed_test_purge_schema) <> 1 then
    raise exception 'Unexpected Leave catalog baseline.' using errcode = '55000';
  end if;
  if encode(sha256(convert_to(pg_get_functiondef(to_regprocedure('public.list_trade_school_leave_entitlements(uuid)')), 'UTF8')), 'hex')
    is distinct from '90811f3ed6329ced70b5bf2ff98f18a11f3d65e83dc2104d882afdc3dd0bd3e0' then
    raise exception 'Unexpected trade-school entitlement function definition.' using errcode = '55000';
  end if;

  select proowner, proacl into strict original_owner, original_acl
    from pg_proc where oid = 'public.list_trade_school_leave_entitlements(uuid)'::regprocedure;
  if original_owner <> 'postgres'::regrole or cardinality(original_acl) is distinct from 2
     or not (original_acl @> array['postgres=X/postgres','authenticated=X/postgres']::aclitem[]) then
    raise exception 'Unexpected Leave privileges for trade-school eligibility.' using errcode = '55000';
  end if;

  create or replace function public.list_trade_school_leave_entitlements(p_preview_person_id uuid default null)
  returns table(person_id uuid)
  language plpgsql stable security definer set search_path = ''
  as $function$
  declare
    actor_user_id uuid := auth.uid();
    actor_person_id uuid;
    scope_actor_id uuid;
    scope_person_id uuid;
  begin
    if actor_user_id is null or not private.is_active_portal_account(actor_user_id)
      or coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then
      raise exception 'An active portal account is required.' using errcode = '42501';
    end if;

    actor_person_id := private.current_active_portal_employee_id();
    scope_actor_id := actor_user_id;
    scope_person_id := actor_person_id;

    if p_preview_person_id is not null then
      if not private.is_system_portal_account_admin() then
        raise exception 'Only Super Admin can change profile.' using errcode = '42501';
      end if;

      select person.auth_user_id into scope_actor_id
      from public.internal_org_people person
      where person.id = p_preview_person_id and person.node_kind = 'person' and person.is_active;

      if scope_actor_id is null or not private.is_active_portal_account(scope_actor_id) then
        raise exception 'An active linked employee is required.' using errcode = '42501';
      end if;

      perform public.get_portal_role_capabilities(p_preview_person_id);
      scope_person_id := p_preview_person_id;
    else
      if not private.is_active_portal_account() then
        raise exception 'An active portal account is required to view leave.' using errcode = '42501';
      end if;
      if actor_person_id is null and not private.is_internal_org_hr() then
        raise exception 'An active linked employee account is required to view leave.' using errcode = '42501';
      end if;
    end if;

    if not private.has_current_portal_access() then
      raise exception 'An active portal account is required to view the calendar.' using errcode = '42501';
    end if;
    if actor_person_id is null and not private.can_view_all_approved_leave_calendar() then
      raise exception 'An active linked employee account is required to view the calendar.' using errcode = '42501';
    end if;

    return query
    select person.id
    from public.internal_org_people person
    join private.employee_directory_details detail on detail.person_id = person.id
    where person.node_kind = 'person' and person.is_active and person.auth_user_id is not null
      and detail.trade_school_enabled and detail.employment_type in ('full_time', 'part_time')
      and private.is_active_portal_account(person.auth_user_id)
      and (person.id = scope_person_id or private.can_submit_team_leave(person.id, scope_actor_id))
    order by person.id;
  end;
  $function$;

  if not exists (select 1 from pg_proc where oid = 'public.list_trade_school_leave_entitlements(uuid)'::regprocedure
      and proowner = original_owner and proacl is not distinct from original_acl) then
    raise exception 'Trade-school privileges changed.' using errcode = '55000';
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
