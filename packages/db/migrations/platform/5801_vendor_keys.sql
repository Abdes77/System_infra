-- More vendor keys for pacing, stops and the staff alarm (track TPO1, autobuild/SPEC.md Q58.102):
-- the four closed lists of migration 4100 become one pattern. A key names an app of ours at a vendor:
-- `meta` and `linkedin` are shared by advertising and posting, `google_business`, `tiktok_social`,
-- `youtube` and `x` are apps of their own. Which keys may send is held by the code
-- (`VENDOR_RATE`, packages/server/src/connectors/send/pacing.ts), before the database is asked.
-- - `ads_alarms_code_check` and the platforms of `ads_managers` (4101) stay closed.
-- - Every row and every write of the release before passes the wider check, so it works beside this.
-- - The file is one transaction and keeps its locks to the end. The order of the tables is that of
--   the deletion of a tenant (`ads_alarms`, then `ads_pace_tenants`: packages/server-admin/src/
--   lifecycle/delete.ts) and of `ads_pace_take` (`ads_pace`, then `ads_pace_tenants`). Another order
--   can end a deletion with 40P01.
-- - Safe to run again: the new check is dropped first, where it is there.

alter table platform.ads_alarms drop constraint if exists ads_alarms_vendor_check;
alter table platform.ads_alarms add constraint ads_alarms_vendor_check
  check (platform ~ '^[a-z][a-z0-9_]{0,39}$') not valid;
alter table platform.ads_alarms validate constraint ads_alarms_vendor_check;
alter table platform.ads_alarms drop constraint if exists ads_alarms_platform_check;

alter table platform.ads_pace drop constraint if exists ads_pace_vendor_check;
alter table platform.ads_pace add constraint ads_pace_vendor_check
  check (platform ~ '^[a-z][a-z0-9_]{0,39}$') not valid;
alter table platform.ads_pace validate constraint ads_pace_vendor_check;
alter table platform.ads_pace drop constraint if exists ads_pace_platform_check;

alter table platform.ads_pace_tenants drop constraint if exists ads_pace_tenants_vendor_check;
alter table platform.ads_pace_tenants add constraint ads_pace_tenants_vendor_check
  check (platform ~ '^[a-z][a-z0-9_]{0,39}$') not valid;
alter table platform.ads_pace_tenants validate constraint ads_pace_tenants_vendor_check;
alter table platform.ads_pace_tenants drop constraint if exists ads_pace_tenants_platform_check;

alter table platform.ads_holds drop constraint if exists ads_holds_vendor_check;
alter table platform.ads_holds add constraint ads_holds_vendor_check
  check (platform ~ '^[a-z][a-z0-9_]{0,39}$') not valid;
alter table platform.ads_holds validate constraint ads_holds_vendor_check;
alter table platform.ads_holds drop constraint if exists ads_holds_platform_check;
