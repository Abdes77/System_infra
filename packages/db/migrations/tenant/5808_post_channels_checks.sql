-- Three checks more on `tenant.post_channels` (track TPO1, review of step TPO1S03), in a file of
-- their own because 5802 is already recorded in databases and a recorded file never changes.
-- - `org_unit_ids`: an empty list is everybody, so a list that is empty only once a null is dropped
--   must not stand; one dimension, and at most 200 ids, as one save of a member's units takes
--   (`ORG_MEMBERSHIP_ITEMS_MAX`, @erp/api-contract). A `case`, because `array_position` raises an
--   error of its own for more than one dimension.
-- - The consent (D14) is who, when and which revision of the text, all three or none; revisions
--   count from 1. It is not tied to `automatic`: an admin allows automatic posting apart from the
--   consent, and LinkedIn and TikTok need none.
-- Safe to run again: each check is dropped first, where it is there.
alter table tenant.post_channels drop constraint if exists post_channels_org_unit_ids_check;
alter table tenant.post_channels add constraint post_channels_org_unit_ids_check
  check (
    case when coalesce(array_ndims(org_unit_ids), 1) = 1
      then array_position(org_unit_ids, null) is null and cardinality(org_unit_ids) <= 200
      else false
    end) not valid;
alter table tenant.post_channels validate constraint post_channels_org_unit_ids_check;

alter table tenant.post_channels drop constraint if exists post_channels_consent_whole;
alter table tenant.post_channels add constraint post_channels_consent_whole
  check (num_nonnulls(consent_by, consent_at, consent_text_rev) in (0, 3)) not valid;
alter table tenant.post_channels validate constraint post_channels_consent_whole;

alter table tenant.post_channels drop constraint if exists post_channels_consent_text_rev_min;
alter table tenant.post_channels add constraint post_channels_consent_text_rev_min
  check (consent_text_rev >= 1) not valid;
alter table tenant.post_channels validate constraint post_channels_consent_text_rev_min;
