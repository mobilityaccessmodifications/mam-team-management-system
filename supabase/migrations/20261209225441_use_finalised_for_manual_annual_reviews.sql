-- Reuse the existing Finalised status for the 2026 manual classifications.
-- This changes the status override without submitting or altering a review.
alter table private.annual_review_status_overrides
  drop constraint annual_review_status_overrides_status_check;

update private.annual_review_status_overrides
set status = 'Finalised'
where cycle = '2026' and status = 'Completed';

alter table private.annual_review_status_overrides
  add constraint annual_review_status_overrides_status_check
  check (status in ('Not Eligible', 'Finalised', 'Directors Review'));
