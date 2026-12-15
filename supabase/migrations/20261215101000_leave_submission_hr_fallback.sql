begin;
set local lock_timeout = '3s';
select pg_advisory_xact_lock(hashtextextended('confirmed-test-purge',0));
lock table private.confirmed_test_purge_schema in share row exclusive mode;
create temporary table leave_submission_catalog_before on commit drop as
select schema_hash from private.confirmed_test_purge_schema
where singleton and schema_hash=private.confirmed_test_purge_schema_hash();

create or replace function public.claim_leave_notification_outbox(p_request_id uuid default null,p_limit integer default 50)
returns table(delivery_id uuid,claim_token uuid,payload jsonb)
language plpgsql security definer set search_path='' as $$
declare r private.leave_notification_outbox%rowtype; v_manager text; v_emails text[]; v_payload jsonb; v_token uuid;
begin
  for r in
    select q.* from private.leave_notification_outbox q
    where q.delivered_at is null and q.next_attempt_at<=clock_timestamp()
      and (q.claimed_until is null or q.claimed_until<clock_timestamp())
      and (p_request_id is null or q.request_id=p_request_id)
      and not exists(select 1 from private.leave_notification_outbox older
        where older.request_id=q.request_id and older.delivered_at is null
          and (older.created_at,older.id)<(q.created_at,q.id))
    order by q.created_at,q.id limit greatest(1,least(coalesce(p_limit,50),50))
    for update of q skip locked
  loop
    v_payload:=r.delivery_payload;
    if v_payload is null then
      select m.manager_email into v_manager from public.resolve_leave_notification_manager(r.request_id) m;
      select e.employee_emails into v_emails from public.resolve_leave_notification_employee_recipients(r.request_id) e;
      v_manager:=lower(nullif(btrim(v_manager),''));
      if not private.valid_leave_email_recipients(v_manager) then v_manager:=null; end if;
      v_emails:=array(select distinct lower(btrim(e.address)) from unnest(coalesce(v_emails,array[]::text[])) e(address)
        where btrim(e.address) ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
          and (r.event<>'leave-submitted' or lower(btrim(e.address))<>'careers@mobilityaccess.com.au') order by 1);
      -- Submission can proceed with the receiver's HR address alone.
      -- Other recipient failures remain retryable before the payload is frozen.
      if (r.event='leave-cancelled' and v_manager is null)
        or (r.event in ('leave-approved','leave-declined','leave-conditionally-approved') and cardinality(v_emails)=0) then
        update private.leave_notification_outbox q set attempts=q.attempts+1,
          last_error='missing_recipient',next_attempt_at=clock_timestamp()+interval '21 minutes' where q.id=r.id;
        -- Surface a failed item to the worker's aggregate/HTTP health signal,
        -- without reserving or freezing an incomplete recipient snapshot.
        return query select r.id,null::uuid,null::jsonb;
        continue;
      end if;
      v_payload:=r.payload || jsonb_build_object('managerEmail',v_manager,
        'employeeEmail',nullif(array_to_string(v_emails,','),''),'employeeEmails',to_jsonb(v_emails));
    end if;
    v_token:=gen_random_uuid();
    update private.leave_notification_outbox q set delivery_payload=v_payload,claim_token=v_token,
      claimed_until=clock_timestamp()+interval '5 minutes',attempts=q.attempts+1 where q.id=r.id;
    return query select r.id,v_token,v_payload;
  end loop;
end;
$$;

update private.confirmed_test_purge_schema set schema_hash=private.confirmed_test_purge_schema_hash()
where singleton and schema_hash in (select schema_hash from leave_submission_catalog_before);
commit;
