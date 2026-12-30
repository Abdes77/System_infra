# TPO1, ninth merge of main (37dc321c4c): independent review

30 December 2026. Reviewed: the merge commit 5e5e183d47 (parents c9f365bbdf, this track, and 37dc321c4c, main with track TADY; common commit
c504fa1d67). The reviewer did not see it being made.

**Verdict: the merge is sound. One test main brought contradicts migration 5801 and would have been red; it is repaired (finding 1, not committed,
not yet run). The steps ahead need one line in a test (finding 2).** By reading and static checks only.

## Findings

| # | Severity | Finding | What was done |
| --- | --- | --- | --- |
| 1 | medium, a red test | `packages/db/test/ads-pace.test.ts`, main's case "counts the alarms of prepaid advertising money under stripe, and only those", ended with "the other tables know the six platforms alone": `ads_pace` must refuse `stripe` with 23514. Since 5801 that table takes every well-formed key, so the call succeeds. The merge has no conflict there and the types fit | The line is gone from the case; its other assertions, on `ads_alarms`, stay. The refusal is proven where the closed list now is: `stripe` is a row of "a key without a rate" in `packages/server/test/connectors/send/vendors.test.ts` (a `TypeError` before the database is asked, no row). The same was done for `pinterest` in TPO1S02. A line in `docs/DECISIONS.md` under this track |
| 2 | medium, a red test in the steps ahead | They add the part `posts` to `defaultFleetParts()` and to the lists in `experiments/tick.test.ts` and `revenue/daily.test.ts`, but not to the full list in `packages/server-admin/test/automations/part.test.ts` ("stands before `health` in the product tick") | Left, it is not in this merge. Put `'posts'` after `'isolation'` there |
| 3 | low, databases of this track only | 4173 drops `ads_alarms_platform_check` without `if exists`. A database that already holds 5801 has no such check, so `pnpm db:migrate` stops at 4173 with "constraint does not exist" | Nothing: 4173 is main's and applied, and only a database made from this track before the merge is in that state. Drop such a database and make it anew |

## 1. The files both sides changed

- 32 files. For every line, its count in the merge is the count of ours plus main's minus the common commit's. The only differences are the hand-made places: the title of
  the contract test, the counts and titles of `tenant-tables.test.ts`, one comment, the types of `ads_alarm_note` and the two checks of `ads_alarms`. No file that only one side changed differs from
  that side.
- Counts: `keep` 76 + 4 (main) + 1 (ours) = 81, without the five counted apart 76. The groups of the staff contract hold `advertisingFunds` and `posts`.
- `platform-api.ts`: `PaceVendorKey | 'stripe'` covers both signatures of `contract.ts`; the null tenant is allowed for `stripe` alone.

## 2. What git does not show

- **4173 and 5801.** Fresh database: 4100, 4173, 5801 in this order; one that has 4173 and gets 5801 goes the same way. 5801 removes the platform list of 4173 under its unchanged
  name and leaves the code check alone. The result is the pattern check and "stripe: six codes, every other key: `wrong_account`", the same as `schema/platform.ts`. Every row of 4173, `stripe`
  and the nil id included, passes the pattern. `ads_alarm_note` stays main's version, with no list of platforms in it. The release before keeps working beside 5801.
- **Fleet rules.** `ads_wrong_account` reads the code `wrong_account` only, `ads_funds_alarm` and `ads_funds_stranger` the platform `stripe` only, and the code check keeps the two apart. So `stripe` rightly is not in the
  declared keys, and makes no line `alert.unknown_platform`. 17 rules in all.
- **Deletion.** `ads_alarms`, `ads_pace_tenants`, then our three tables, after the tenant's row; main's settling comes in earlier phases and touches none of ours. The kinds of 4172 are
  untouched by this track.
- **Export, restore, isolation inputs, staff permissions.** Four tables of main and `post_channels` are each listed once, with main's two columns left out; `keep` for all five; `RESTORE_OUTSIDE` holds our
  three platform tables and the unchanged row of `ads_alarms`; `ads_fee_of` and our functions both have inputs. `support` holds `advertising.read` and `posts.read`; main added no permission.
- **Automations.** Main's two jobs have their exception; this merge brings no job of ours.
- **Connectors' store, pacing, notices.** Main's new code uses none of the connectors, the transport or the pacing. It uses `notify`, `tenantAdmins` and the kinds, which this merge leaves as they were.

## 3. The steps written ahead

Files shared with main's change: `app.ts`, `jobs/index.ts`, `notifications/kinds.ts` with its texts, `package.json`, the lock file and four documents. Both registrations stand and do not depend on each other's order.
`tenantAdmins` keeps its answer for the two arguments main gives it, and `subjectDetail` is not asked for main's three kinds. Only finding 2 needs to follow.

## 4. Frozen files

Changed by this review: none. In the merge against the common commit: `docs/contracts/tenancy.md` and `packages/db/test/contract/platform-api.test.ts`, both this track's own, reviewed earlier. The manifest fits all 54 files.

## Database tests owed

- `packages/db/test/`: `ads-pace` (finding 1), `ads-funds-tables`, `tenant-tables`, `post-platform`, `platform/staff-roles`, and the test that compares the schema with the migrations
- `packages/server/test/`: `connectors/send/vendors` (finding 1), `connectors/send/importers`, `connectors/ads-connectors`, `advertising/funds/tell-staff`, `isolation/platform-api`, `isolation/client-functions`, `isolation/whole`, `isolation/advertising-funds`, `export/export-secrets`, `jobs/accounts`
- `packages/server-admin/test/`: `fleet/ads-rules`, `fleet/funds-rules`, `fleet/alert-rules`, `trials/lock-order`, `export-delete/export-delete`, `export-delete/delete-advertising`, `restore/advertising-money`, `restore/outside`, `gate/gate`, `overrides/no-record-data`
- With the steps ahead: `packages/server-admin/test/automations/part` (finding 2)

Open points: the tests above are owed; the repair of finding 1 has not run.
For Fable: none.
Plan changes needed: the step ahead that adds the fleet part `posts` (TPO1S12b): finding 2.
Verify: not run, reading only, with `git show --remerge-diff`, a script that counts every line of the 32 files on both sides, `biome check` on the two changed test files (exit 0) and `node tools/checks/frozen.mjs` (exit 0). No type check after the repair.
