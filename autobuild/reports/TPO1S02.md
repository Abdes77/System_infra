STATUS: DONE

# TPO1S02 · Pacing for more vendors (5801)

Migration 5801 replaces the closed lists of the four pacing tables by the shape of a key. The closed list is now `VENDOR_RATE` in the sender, with `google_business` (4 a second) as its one new row. The rule `ads_wrong_account` knows the four posting keys and leaves out a key it does not know, so one strange row no longer silences the alarm of every platform.

Verify: exit 0

(`pnpm verify`, 3,431 s, log `.tmp/verify-TPO1S02.log`: 2,391 test files passed, 34 skipped; 100,498 tests passed, 63 skipped. The orchestrator started this run, not the builder, on commit `7a98adc43` ("TPO1S02: unverified backup"). The builder read the end of the log, and `git diff 7a98adc43 -- packages docs apps tools` is empty: the verified code is the code of this step.)

## Done when

The step's test command of `autobuild/plan.json`, run again after the verify: 9 files, 330 tests passed.

1. **5801 runs twice, on an empty database and on one with rows of 4100; beside a deletion both finish, no 40P01.**
   - `pnpm test packages/db/test/ads-pace.test.ts`, "migration 5801 on the tables of 4100": on a scratch database whose tables are made anew by the file of 4100 itself. After each of two runs the four new checks are there and validated, the old ones gone, `ads_alarms_code_check` unchanged and every row as before.
   - The deletion: the case sees in `pg_locks` that 5801 waits for `platform.ads_alarms`, then both finish.
   - Control: with the order of the tables reversed (temporary copy of the test, removed) the same case ended with `40P01`.
   - `pnpm db:migrate && pnpm db:migrate`: first `applied platform/5801_vendor_keys.sql to erp_dev`, then `0 file(s) applied`; exit 0.
2. **The new cases pass; `takeSlot` with `pinterest`, `amazon` or `x` is a `TypeError` without a row; `hooks.test.ts` unedited; the seal holds `google_business` alone.**
   - `ads-pace.test.ts`: the six and the four pass all three functions; `''`, `*`, `Meta`, `a-b`, 41 letters and five more malformed keys fail with `23514` and write nothing. "refuses a code outside the closed list" is word for word as before.
   - `packages/server/test/connectors/send/vendors.test.ts`: seven keys without a rate are a `TypeError`, the database is not asked and no row is left. With a seal on `google_business` nothing of it leaves and a `meta` call is answered.
   - `git diff --stat 3a036198a` over `hooks.test.ts`, `packages/db/test/contract` and `packages/server/test/advertising` is empty.
3. **H-P7** in `packages/server-admin/test/fleet/ads-rules.test.ts`, no constraint taken off: `meta` and `google_business` open two alerts; with rows of an unknown key both are still opened, with one log line. The text for `google_business` names "the row of the channel in post_channels" and `posts.wrong_account`.
   - Control: without the filter in the rule (temporary, undone) the case failed with `opened: 0`.
4. **50 ordinary calls at once on `meta`, and a `safety` call of advertising still leaves**: `vendors.test.ts`: 16 of 50 go, four `safety` calls of advertising go, the fifth waits; 20 used.

Also run again after the verify: `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, each exit 0.

Two test clauses changed, as the brief orders, each with its DECISIONS line: the list of platforms in `packages/server-admin/test/fleet/alert-rules.test.ts` (six names become ten, still compared whole) and "knows the six platforms and refuses another one" in `packages/db/test/ads-pace.test.ts`. No file under `test/contract` changed.

## Deviations:

- `pinterest` at `takeSlot` is proven in `packages/server/test/connectors/send/vendors.test.ts`, not in `ads-pace.test.ts`: the package `db` cannot import the server.
- The deletion case runs the two delete statements of `deleteTenant` in one transaction on a scratch database, not `deleteTenant` itself. If their order in `lifecycle/delete.ts` changes, this test does not notice.
- The case of 50 calls uses the real database functions with the window of one second drawn out to an hour, so that a slow machine cannot cross the border of a window in the middle of it.
- The new checks have a new name, `<table>_vendor_check`, so that the wider one stands before the old one is dropped.
- `platform-api.ts` is not edited: its types follow from `contract.ts`, where the new type is `PaceVendorKey`.
- `docs/ARCHITECTURE.md` got one added paragraph: the sentence before it calls the lists of 4100 closed.

Existing code (rule 14): no search; pacing and alarms are specific to this platform.

Skipped: none

Open points: `meta` and `linkedin` are shared, and a row of `ads_alarms` does not say who sent. So an alert of these two names both places to look (advertising account and channel, both log lines) and cannot tell which one it was.
Open points: a wrong-account count under a key the rule does not know raises no alert, only the log line `fleet: alert.unknown_platform` at each evaluation. A later track that adds a key must add it to `PaceVendorKey` and to the rule in the same step; no test compares the two lists.

For Fable: `ads_alarm_note` takes any well-formed key, unlike `takeSlot`, which refuses one without a rate. Is the type `PaceVendorKey` with the log line enough there, or should posting's own alarm call check the key first?

For the live check: none

Plan changes needed: none
