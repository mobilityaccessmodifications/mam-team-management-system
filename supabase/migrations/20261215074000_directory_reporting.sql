begin;
set local lock_timeout = '3s';
select pg_advisory_xact_lock(hashtextextended('confirmed-test-purge',0));
lock table private.confirmed_test_purge_schema in share row exclusive mode;
-- Preserve a stale purge baseline. Only advance a matching one.
create temporary table reporting_baseline on commit drop as
select schema_hash from private.confirmed_test_purge_schema
where singleton and schema_hash=private.confirmed_test_purge_schema_hash();

-- Keep company grants accessible only through the owner-run access checks.
alter table private.people_company_read_access_grants enable row level security;

-- Manager-scoped edits only write the team. Resolve it after the detail change.
-- Company and activation changes need the final detail row at commit.
create function private.apply_directory_reporting() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  subject_id uuid;
  subject public.internal_org_people%rowtype;
  team text;
  target uuid;
  leaving boolean := false;
begin
  -- Activate only after the company-first defaults have been provisioned.
  if not exists(select 1 from private.employee_team_manager_defaults e
      join private.employee_team_manager_defaults w on w.manager_person_id=e.manager_person_id
      where e.company_key='equipsy' and e.team_name='Equipsy'
      and w.company_key='equipsy' and w.team_name='Warehouse') then return null; end if;
  if tg_table_name='employee_directory_details' then
    subject_id := new.person_id;
    if tg_op='UPDATE' then
      if old.team_name is not distinct from new.team_name then return null; end if;
      leaving := old.team_name='Warehouse';
    end if;
  else
    subject_id := new.id;
    if tg_op='UPDATE' then leaving := old.company_key='equipsy' and new.company_key='mam'; end if;
  end if;
  select * into subject from public.internal_org_people where id=subject_id and is_active and node_kind='person' for update;
  if not found then return null; end if;
  select team_name into team from private.employee_directory_details where person_id=subject_id;
  if subject.company_key='equipsy' then
    team := 'Equipsy';
  elsif subject.company_key='mam' and team='Warehouse' then
    team := 'Warehouse';
  elsif leaving is not true then return null;
  end if;
  select manager_person_id into target from private.employee_team_manager_defaults
  where company_key=subject.company_key and team_name=team for share;
  if target=subject_id then return null; end if;
  -- An unconfigured ordinary destination clears the former automatic manager.
  if not found and leaving and subject.company_key='mam' and team is distinct from 'Warehouse' then
    target := null;
  elsif not exists(select 1 from public.internal_org_people m where m.id=target and m.is_active
      and m.node_kind='person' and m.company_key=subject.company_key) then
    raise exception 'The configured Team Manager is not available.' using errcode='23514';
  end if;
  if subject.parent_id is distinct from target then
    update public.internal_org_people set parent_id=target where id=subject_id;
    insert into private.employee_directory_audit_events(person_id,actor_user_id,event_type,changed_fields)
    values(subject_id,auth.uid(),'updated',array['manager_id']);
  end if;
  return null;
end $$;
revoke all on function private.apply_directory_reporting() from public,anon,authenticated,service_role;
create trigger directory_reporting_team after insert or update of team_name on private.employee_directory_details
for each row execute function private.apply_directory_reporting();
create constraint trigger directory_reporting_company after update of company_key,is_active on public.internal_org_people
deferrable initially deferred for each row when (new.is_active and (old.company_key is distinct from new.company_key or not old.is_active))
execute function private.apply_directory_reporting();
update private.confirmed_test_purge_schema set schema_hash=private.confirmed_test_purge_schema_hash()
where singleton and schema_hash in (select schema_hash from reporting_baseline);
commit;
