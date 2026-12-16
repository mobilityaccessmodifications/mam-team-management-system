begin;

set local search_path = pg_catalog, public;
set local lock_timeout = '3s';
select pg_advisory_xact_lock(hashtextextended('confirmed-test-purge', 0));
lock table private.confirmed_test_purge_schema in share row exclusive mode;

do $migration$
declare
  target record;
  routine oid;
  original text;
  updated text;
  original_owner oid;
  original_acl aclitem[];
  predecessor_hash text;
  stored_hash text;
  status_before constant text := $status$case request.status
%1$swhen 'approved' then 'Approved'
%1$swhen 'rejected' then 'Declined'
%1$swhen 'cancelled' then 'Cancelled'
%1$selse 'Pending'
%2$send$status$;
  status_after constant text := $status$case
%1$swhen request.status = 'submitted' and exists (
%1$s  select 1 from private.leave_balance_approvals approval
%1$s  where approval.request_id = request.id
%1$s) then 'Approved – pending leave balance'
%1$swhen request.status = 'approved' then 'Approved'
%1$swhen request.status = 'rejected' then 'Declined'
%1$swhen request.status = 'cancelled' then 'Cancelled'
%1$selse 'Pending'
%2$send$status$;
  reviewer_check constant text := 'private.can_review_leave_request(request.id)';
begin
  perform pg_advisory_xact_lock(hashtextextended('mam:leave-register-waiting:20261215', 0));
  predecessor_hash := private.confirmed_test_purge_schema_hash();
  select schema_hash into strict stored_hash from private.confirmed_test_purge_schema where singleton;
  if stored_hash is null or predecessor_hash is null or (select count(*) from private.confirmed_test_purge_schema) <> 1 then
    raise exception 'Unexpected Leave catalog baseline.' using errcode = '55000';
  end if;

  if to_regclass('private.leave_balance_approvals') is null
    or encode(sha256(convert_to(pg_get_functiondef(to_regprocedure('private.can_review_leave_request(uuid)')), 'UTF8')), 'hex')
      is distinct from 'ebd1a763b3784cb438783f164edfb68e97d797e2b3f9f6bd611f5538d268d473'
    or encode(sha256(convert_to(pg_get_functiondef(to_regprocedure('private.is_operational_portal_admin()')), 'UTF8')), 'hex')
      is distinct from '5ec6857459aed38fce5bbfc8bfe1963cd5db8ac2d28f55ad1e1e8862bfc2d8d6' then
    raise exception 'Leave register prerequisites differ from the reviewed definition.' using errcode = '55000';
  end if;

  for target in select * from (values
    ('public.list_leave_workspace_requests()', 'e4473c3b03ac8f860facf632535eec17dd8087562b7ceea5e77696365e5f1bce', 6, true),
    ('public.get_leave_workspace_for_preview(uuid)', 'ad245a978b582de8d3cd1663cab36eb72a278b28248ec23f2b8fc8e3733ed0c8', 12, false)
  ) as targets(signature, definition_hash, indentation, use_admin_fast_path) loop
    routine := to_regprocedure(target.signature);
    select pg_get_functiondef(p.oid), p.proowner, p.proacl
    into original, original_owner, original_acl
    from pg_proc p where p.oid = routine;

    if encode(sha256(convert_to(original, 'UTF8')), 'hex') is distinct from target.definition_hash then
      raise exception 'Unexpected leave register definition for %.', target.signature using errcode = '55000';
    end if;

    if original_owner <> 'postgres'::regrole or cardinality(original_acl) is distinct from 2
       or not (original_acl @> array['postgres=X/postgres','authenticated=X/postgres']::aclitem[]) then
      raise exception 'Unexpected Leave privileges for %.', target.signature using errcode = '55000';
    end if;

    updated := replace(original,
      format(status_before, repeat(' ', target.indentation), repeat(' ', target.indentation - 2)),
      format(status_after, repeat(' ', target.indentation), repeat(' ', target.indentation - 2)));
    if updated = original then
      raise exception 'Leave register status projection is missing in %.', target.signature using errcode = '55000';
    end if;

    if target.use_admin_fast_path then
      updated := replace(updated, reviewer_check,
        'case when v_actor_is_system_admin then true else ' || reviewer_check || ' end');
    end if;

    execute updated;

    if not exists (
      select 1 from pg_proc p where p.oid = routine
        and p.proowner = original_owner and p.proacl is not distinct from original_acl
    ) then
      raise exception 'Leave register privileges changed for %.', target.signature using errcode = '55000';
    end if;
  end loop;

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
