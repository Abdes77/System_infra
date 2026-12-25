# TPO1S02 · Pacing for more vendors (5801)

## Outcome

The tables that pace calls take the vendor keys posting needs. A key names an **app**: `meta` and `linkedin` are shared with
advertising; `google_business`, `tiktok_social`, `youtube`, `x` are their own. An alarm of a new key cannot silence advertising's.

## Read

- packages/db/migrations/platform/4100_ads_pace.sql; docs/HOWTO.md, its section on adding a migration
- packages/db/src/schema/platform.ts (search `ADS_PLATFORM_KEYS`), packages/db/src/contract.ts and platform-api.ts (search `AdsPlatformKey`)
- packages/server/src/connectors/send/pacing.ts (after TPO1S01); packages/server-admin/src/fleet/ads-rules.ts, alerts.ts lines 700 to 730; packages/db/test/ads-pace.test.ts lines 165 to 187 and 825 to 845
- autobuild/reports/TPO1.proven.md, H-P7; its test `alarm-unknown.test.ts` in autobuild/reports/TPO1.proven-tests.patch

## Owns

- packages/db/migrations/platform/5801_vendor_keys.sql; its mirrors in packages/db/src/schema/platform.ts, contract.ts, platform-api.ts (types)
- the table of rates in packages/server/src/connectors/send/pacing.ts; packages/server-admin/src/fleet/ads-rules.ts and test/fleet/ads-rules.test.ts; packages/server-admin/test/fleet/alert-rules.test.ts (the rule's list of platforms); `packages/server-admin/src/fleet/locales/en.json`, `ads_wrong_account` only; packages/db/test/ads-pace.test.ts; packages/server/test/connectors/send/vendors.test.ts

## Do not change

- 4100, 4101 and the check of `ads_managers` (4101 keeps its closed list); the bodies of the `ads_*` functions; advertising's own closed type of its platforms.

## What to build

**TADH did not do this**: 4100 still has `ads_pace_platform_check`, `ads_pace_tenants_platform_check`, `ads_holds_platform_check` and
`ads_alarms_platform_check` with six names.

1. 5801 replaces these four by `^[a-z][a-z0-9_]{0,39}$`: add the wider check `not valid`, validate it, drop the old one, safe to run
   again. The old release keeps working beside it (K4). The file is one transaction and keeps its locks to the end, so take the tables in the order `ads_alarms`, `ads_pace`, `ads_pace_tenants`, `ads_holds`:
   the order of the deletion of a company (`lifecycle/delete.ts`: alarms, then `ads_pace_tenants`) and of `ads_pace_take`. Another order can end a deletion with 40P01.
2. **`ads_alarms_code_check` stays closed**: `wrong_account` is enough for posting. The design speaks of "the closed lists"; the code is
   not needed wider, so it is not opened (DECISIONS line).
3. The closed table in code is `VENDOR_RATE` in connectors/send/pacing.ts, and `Vendor` is the type of its keys (five today; `amazon` has no rate). It gets **one** row: `google_business`, 4 a second (300 a minute, design 3.1). `amazon`, `x` and the other new names get theirs from their track: until then
   `takeSlot` for them, and for any other word, is a `TypeError` that writes nothing, so a misspelled key fails before the database. So packages/server/test/connectors/send/hooks.test.ts, which takes `amazon` and `nobody` for unknown, stays as it is. `ADS_APP_RATE` of advertising keeps its five.
   `Vendor` grows, so a check given to `registerPlatformStop` takes a `Vendor`, not an `AdsPlatform`: today only tests register one; `vendors.test.ts` has a case in which it holds `google_business` and lets `meta` go.
4. `ads-rules.ts` declares six names for its parameter, and **a rule that returns an undeclared value writes no alert at all**
   (`checkCondition` throws, the whole rule is dropped). Proven (H-P7): with the check open, one row `google_business` beside one of
   `meta` opened 0 alerts, without it 1. So **this belongs to the same step and commit as 5801**, never to a later one: otherwise one
   posting row silences the wrong-account alarm of every platform. The rule gets the four new keys, and leaves out rows whose key it does
   not know, with one log line, so the others are still raised.
   Its title and body in `en.json` fit a posting channel too: check the row of the advertising account, or of the channel in `post_channels`; log lines `ads.wrong_account` or `posts.wrong_account`. The words `ads-rules.test.ts` looks for stay (`row`, `ads.wrong_account`, the count with "requests").

**Two tests change a clause.** `packages/server-admin/test/fleet/alert-rules.test.ts` expects exactly six names in `platform` of `ads_wrong_account` (`toEqual`, around line 248): it gets the ten in the same order as the rule; the list grows
because point 4 opens it, nothing is loosened (DECISIONS line). `ads-pace.test.ts`, "knows the six platforms and refuses another one", expects `pinterest` to be refused by the
table. That is what 5801 changes on purpose: well formed keys pass there, and the closed list is now held by the code (point 3). Write the
case anew: the six and the four pass `ads_pace_take`, `ads_hold_put`, `ads_alarm_note`; `''`, `*`, `Meta`, `a-b` and 41 letters fail with the same
`CHECK`; `pinterest` is refused by `takeSlot`. The clause and this reason go to DECISIONS and into the review report. The case "refuses a code
outside the closed list" stays word for word.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **35 to 65 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 7,200,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S02.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S02.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S02.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S02: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Look for another place with the closed list: search `packages/` for `'linkedin'` beside `'tiktok'`. Judge the changed clauses of `ads-pace.test.ts` and `alert-rules.test.ts`: is anything refused before now accepted by code as well as by the table?
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 35 to 65 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S02.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- 5801 runs twice, on an empty database and on one with rows of 4100; beside the deletion of a company that has an alarm and pace rows (the deletion holds `ads_alarms`, 5801 waits): both finish, no 40P01
- the new cases of `ads-pace.test.ts` pass, and `takeSlot` with `pinterest`, `amazon` or `x` as vendor is a `TypeError` without a row; `hooks.test.ts` passes unedited; the seal holds `google_business` alone
- H-P7 as a test in `ads-rules.test.ts`, with 5801 run and no constraint taken off: rows of `meta` and `google_business` give two alerts; with a third row of an unknown key both are still raised, with one log line; the text for `google_business` names the channel's row and `posts.wrong_account`
- 50 ordinary calls at once on `meta` fill the second, and a `safety` call of advertising still leaves (its reserve)

## Out of scope

- Connectors (TPO1S05).
