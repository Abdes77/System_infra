-- Puts `pg_temp` last in the search_path of the two reference-rate functions of
-- 1400_money_fx_rates.sql and 1401_money_fx_rates_qualified_types.sql, as every other function of
-- `platform_api` has it since 0121_launch_platform_api_search_path.sql (track T01A) and as
-- docs/contracts/tenancy.md §3 fixes it: `set search_path = pg_catalog, platform, pg_temp`. With
-- `pg_temp` named last, the caller's temporary schema is searched after `platform` for relations,
-- and never for functions or operators, so a temporary table, type or function of the caller
-- shadows nothing in the bodies (whose table and type names are qualified since 1401 anyway).
--
-- Written when track T01A merged `main` (the security definer rule of the merge: every new or
-- re-created SECURITY DEFINER function has a search_path ending in pg_temp). The number is the
-- last of part 14's range, so it cannot collide with a part-14 track numbering from 1402 upward;
-- it depends on 1400 and 1401, which is why it is not in part 1's range. The bodies, the owner
-- and the grants are unchanged: `alter function ... set` changes only the setting.

alter function platform_api.fx_rates_put(pg_catalog.text, pg_catalog.jsonb)
  set search_path = pg_catalog, platform, pg_temp;

alter function platform_api.fx_rates_on(pg_catalog.text, pg_catalog.date)
  set search_path = pg_catalog, platform, pg_temp;
