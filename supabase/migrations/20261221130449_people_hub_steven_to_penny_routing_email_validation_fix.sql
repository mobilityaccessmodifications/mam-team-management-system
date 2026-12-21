begin;

-- Permanent People Hub routing rule: any future outbound notification that
-- would address Steven Makris is redirected to Penny Makris instead. Resolve
-- both addresses from the active directory so staff email values are never
-- committed to source. Fail closed when the redirect target is ambiguous or
-- missing; never send the original Steven address in that case.
create or replace function private.people_hub_redirect_recipients(
  p_value text,
  p_required boolean default true
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  normalized text;
  addresses text[];
  steven_emails text[];
  penny_emails text[];
  steven_email text;
  penny_email text;
begin
  if p_value is null then
    if p_required then
      raise exception 'People Hub notification recipient required' using errcode = '22023';
    end if;
    return '';
  end if;

  normalized := private.notification_recipient_set(p_value, p_required);
  if normalized = '' then
    return normalized;
  end if;

  select coalesce(array_agg(distinct lower(btrim(d.work_email)) order by lower(btrim(d.work_email))), array[]::text[])
    into steven_emails
  from public.profiles profile
  join public.internal_org_people person on person.auth_user_id = profile.id
    and person.is_active and person.node_kind = 'person'
  join private.employee_directory_details d on d.person_id = person.id
  where (lower(btrim(profile.full_name)) = 'steven makris'
      or lower(btrim(person.full_name)) = 'steven makris')
    and position('@' in lower(btrim(d.work_email))) > 1
    and position('.' in split_part(lower(btrim(d.work_email)), '@', 2)) > 1;

  if cardinality(steven_emails) = 0 then
    return normalized;
  end if;

  select coalesce(array_agg(distinct lower(btrim(d.work_email)) order by lower(btrim(d.work_email))), array[]::text[])
    into penny_emails
  from public.profiles profile
  join public.internal_org_people person on person.auth_user_id = profile.id
    and person.is_active and person.node_kind = 'person'
  join private.employee_directory_details d on d.person_id = person.id
  where (lower(btrim(profile.full_name)) = 'penny makris'
      or lower(btrim(person.full_name)) = 'penny makris')
    and position('@' in lower(btrim(d.work_email))) > 1
    and position('.' in split_part(lower(btrim(d.work_email)), '@', 2)) > 1;

  if cardinality(steven_emails) > 1 or cardinality(penny_emails) <> 1 then
    raise exception 'People Hub Steven-to-Penny routing is not uniquely configured' using errcode = '55000';
  end if;

  steven_email := steven_emails[1];
  penny_email := penny_emails[1];
  addresses := string_to_array(normalized, ',');
  addresses := array_replace(addresses, steven_email, penny_email);

  return (
    select string_agg(item.address, ',' order by item.address collate "C")
    from (
      select distinct lower(btrim(value)) collate "C" as address
      from unnest(addresses) as item(value)
    ) item
  );
end;
$$;

revoke all on function private.people_hub_redirect_recipients(text,boolean)
  from public, anon, authenticated, service_role;

create function public.people_hub_route_recipient(p_recipient text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select private.people_hub_redirect_recipients(p_recipient, true)
$$;

revoke all on function public.people_hub_route_recipient(text)
  from public, anon, authenticated;
grant execute on function public.people_hub_route_recipient(text)
  to service_role;

-- All People Hub mail families use this reservation boundary before provider
-- delivery, including Leave, Check-in, Performance Review and Subscription mail.
create or replace function public.reserve_notification_delivery(
  p_event_key text,
  p_recipient text,
  p_cc text,
  p_legacy_event_key text default null
)
returns jsonb
language sql
volatile
security invoker
set search_path = ''
as $$
  select private.reserve_notification_delivery(
    p_event_key,
    private.people_hub_redirect_recipients(p_recipient, true),
    private.people_hub_redirect_recipients(p_cc, false),
    p_legacy_event_key
  )
$$;

comment on function private.people_hub_redirect_recipients(text,boolean) is
  'Permanent People Hub routing rule: redirect Steven Makris recipients to Penny Makris when both active work addresses are uniquely configured; otherwise fail closed only when Steven is configured.';

revoke all on function public.reserve_notification_delivery(text,text,text,text)
  from public, anon, authenticated;
grant execute on function public.reserve_notification_delivery(text,text,text,text)
  to service_role;

commit;
