\set ON_ERROR_STOP on
begin;
do $$
declare wh uuid:=gen_random_uuid(); eq uuid:=gen_random_uuid(); staff uuid:=gen_random_uuid(); director uuid:=gen_random_uuid();
begin
  insert into public.internal_org_people(id,full_name,position_title,company_key,parent_id) values
    (director,'Synthetic Director','Director','mam',null),
    (wh,'Synthetic Warehouse','Warehouse Lead','mam',director),
    (eq,'Synthetic Company','Team Leader','equipsy',director),
    (staff,'Synthetic Staff','Assistant','mam',director);
  insert into private.employee_team_manager_defaults(company_key,team_name,manager_person_id) values
    ('mam','Warehouse',wh),('mam','Major',director),('equipsy','Warehouse',eq),('equipsy','Equipsy',eq)
    on conflict(company_key,team_name) do update set manager_person_id=excluded.manager_person_id;
  insert into private.employee_directory_details(person_id,first_name,team_name) values
    (eq,'Synthetic','Equipsy'),(staff,'Synthetic','Warehouse');
  assert (select parent_id=director from public.internal_org_people where id=eq);
  assert (select parent_id=wh from public.internal_org_people where id=staff);
  delete from private.employee_team_manager_defaults where company_key='mam' and team_name='Minor';
  update private.employee_directory_details set team_name='Minor' where person_id=staff;
  assert (select parent_id is null from public.internal_org_people where id=staff);
  update private.employee_directory_details set team_name='Warehouse' where person_id=staff;
  assert (select parent_id=wh from public.internal_org_people where id=staff);
  update private.employee_directory_details set team_name='Major' where person_id=staff;
  assert (select parent_id=director from public.internal_org_people where id=staff);
  update private.employee_directory_details set team_name='Warehouse' where person_id=staff;
  assert (select parent_id=wh from public.internal_org_people where id=staff);
  update public.internal_org_people set company_key='equipsy' where id=staff;
  set constraints all immediate;
  assert (select parent_id=eq from public.internal_org_people where id=staff);
  update private.employee_directory_details set team_name='Minor' where person_id=staff;
  assert (select parent_id=eq from public.internal_org_people where id=staff);
  update public.internal_org_people set is_active=false,parent_id=director where id=staff;
  update public.internal_org_people set is_active=true where id=staff;
  assert (select parent_id=eq from public.internal_org_people where id=staff);
  with starters as (
    insert into public.internal_org_people(id,full_name,position_title,company_key,parent_id)
    select gen_random_uuid(),'Synthetic Staff ' || n,'Assistant',
      case when n<=9 then 'mam' else 'equipsy' end,director from generate_series(1,22) n
    returning id,company_key,full_name
  )
  insert into private.employee_directory_details(person_id,first_name,team_name)
  select id,'Synthetic',case when company_key='mam' or full_name in ('Synthetic Staff 10','Synthetic Staff 11','Synthetic Staff 12')
    then 'Warehouse' else 'Equipsy' end from starters;
  assert (select count(*)=9 from public.internal_org_people where parent_id=wh and is_active);
  assert (select count(*)=14 from public.internal_org_people where parent_id=eq and is_active);
  assert (select count(*)=2 from public.internal_org_people where id in (wh,eq) and parent_id=director);
end $$;
rollback;
