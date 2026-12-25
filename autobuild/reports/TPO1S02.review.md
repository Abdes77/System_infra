# Review of TPO1S02 · Pacing for more vendors (5801)

Two problems found and fixed; the step is otherwise as its brief asks.

Verify: not run, `pnpm db:migrate && pnpm db:migrate`; the step's test command of `autobuild/plan.json` (9 files, 331 tests passed); `pnpm test packages/server/ packages/server-admin/` (1,005 files passed, 30 skipped; 20,782 tests passed, 52 skipped); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0

No full run: I changed neither `packages/egress`, `packages/db` nor `packages/config`, and the builder's log `.tmp/verify-TPO1S02.log` is there and ends with `exit 0`. After the package tests I added only a line to `docs/DECISIONS.md` and ran `check` and `lint` again.

## Found and changed

1. **A misspelled vendor could leave a stop that nobody reads (low to medium).** `noteAnswer` and `noteRate` of `packages/server/src/connectors/send/pacing.ts` did not check the vendor. Before 5801 the table refused such a key and the line `<caller>.pace_note_failed` said so. With the pattern the row was written in silence: a caller of `noteRate`, which the sender's door exports, would believe that it had stopped the vendor. Now `note` checks the vendor first; the outcome is that of before 5801: no row, the log line, no throw. `takeSlot`, `sendThrough` and `sendAsPage` already checked. New case in `packages/server/test/connectors/send/vendors.test.ts`; without the fix it fails.
2. **A key added to `PaceVendorKey` alone would silence its critical alarm (low now, for the next tracks).** The builder named it as an open point: no test compared the type with the list in `ads_wrong_account`. The list in `packages/server-admin/src/fleet/ads-rules.ts` is now a record over `PaceVendorKey`: a missing key is an error of the types (tried with `youtube` taken out: TS2741). Same ten keys, same order. `takeSlot` hands its vendor to `ads_pace_take`, so a new rate needs the type, and the type needs the rule.

One line for both in `docs/DECISIONS.md`.

## The changed clauses

- `packages/db/test/ads-pace.test.ts`, "knows the six platforms and refuses another one", now "takes the six platforms and the four keys of posting" and "refuses %j, which is no key, and writes nothing": right. The table takes `pinterest` on purpose, and `takeSlot` refuses it before the database (`vendors.test.ts`). Malformed keys fail with the same `23514`, more of them than the brief names. "refuses a code outside the closed list" is unchanged.
- `packages/server-admin/test/fleet/alert-rules.test.ts`: six names became ten, still compared whole and in order. Nothing is loosened.
- Is anything refused before now accepted by the code as well as by the table? By the sender: only `google_business`, as intended, after fix 1. `ads_alarm_note` has one caller, advertising's `noteWrongAccount`, whose platform is of its closed type.

## Checked

- **5801**: wider check `not valid`, validated, old one dropped, per table; order `ads_alarms`, `ads_pace`, `ads_pace_tenants`, `ads_holds`, that of `lifecycle/delete.ts` (lines 220 and 221) and of `ads_pace_take`. A second run gives the same state. `ads_alarms_code_check`, `ads_managers`, 4100, 4101 and the functions are untouched. The mirrors in `schema/platform.ts` fit.
- **Other closed lists**: searched `packages/`, `apps/` and `tools/` for `linkedin` beside the other names. What is left is advertising's own types, `ads_managers` and the rules of posts; none guards the four tables.
- **The rule**: unknown rows are left out before `checkCondition`, one line per evaluation, without a tenant id. The H-P7 case takes no constraint off.
- **Tests**: the pacing cases use the real functions of the database. Drawing the window out to an hour changes only its length, not what is counted. The deletion case sees 5801 wait in `pg_locks`; it copies the two statements of `deleteTenant`, as the builder's report says.
- **Rule 7**: nothing was copied; `THIRD_PARTY.md` needs no row.

## Frozen and forbidden files

Changed frozen contract files (`packages/*/test/contract/**`, `docs/contracts/**`): none.
Paths the builder was not allowed to change (`packages/server/test/advertising`, `packages/server/test/isolation/advertising-transport.test.ts`, `packages/db/test/contract`, `packages/server/test/connectors/send/moved-golden.json`): none changed by the builder, none by me.

The diff also holds `autobuild/FINDINGS.md`, `autobuild/handoff/TPO1/**` and `autobuild/state.json`. I took them for the orchestrator's and did not review them.

## Lines for later steps

Open points: `docs/RUNBOOK.md` describes `ads_wrong_account` for advertising alone (`ads.wrong_account`, `transport/reach.ts`). The step that first writes `posts.wrong_account` should add the posting side; the text of the alert already names it.
Open points: a wrong-account count under a key that is not in `PaceVendorKey` still raises no alert, only the line `fleet: alert.unknown_platform`. Typed code can no longer cause it; a cast can.
For Fable: the builder asked whether posting's own alarm call should check the key first. With fix 2 the type is enough, as long as posting passes its `Vendor` to `ads_alarm_note` without a cast.
For the live check: none
Plan changes needed: none
