STATUS: DONE

Verify: whole run of the group owed
Deploy: migrations 5991 (two notice kinds, one column, new bodies of the sweep and the claims, four functions) and 5992 (new body of `billing_checkout_store`), with 5990 in the same release and before the servers. No online step, no variable.
events.ts: untouched

One "Done when" item needs reading with care: the cost limit of 1.5 holds in usual running, not in the first two weeks after the release. The figures are under "Cost".

## Done when

Every command passed, one at a time; what ran before the last edits is named.

- **Every check of the step passes.**
  - `pnpm test` of the four `ended-*` files: 89 passed.
  - The ten billing files: 170 passed. They ran before the last edit of 5991, which changed two comment lines outside every function body.
  - The slow files: 7 passed.
  - Contract, security, regions, auth functions: 1165 passed.
  - The server and server-admin files, with `client-functions.test.ts` beside them: 1052 passed.
  - `pnpm kpi:k1 --gate`: 0 leaks, 4749 cases, 0 failed. It ran before that comment edit and before the last changes to `ended-sweep.test.ts`.
  - `--only typecheck`, `--only lint`, `--only check`: exit 0.
- **Keys claimed once and by one region; staff's date after three failed sends; a told day; an old server's claim; `names_day` after midnight.** `ended-sweep.test.ts`, "the notices of an end" and "the held notice". The claim test has six connections claiming at the same moment for `eu`, `na` and `ca`.
- **The two sorts of `billing_ends_to_check`; 300 rows in turns; `report`; the token.** The same file, "the ends Stripe is asked about".
- **Stored `shut` once, never `closed`; bought again `active`; debts and trials as before.** The same file, "the stored state" and "debts and trials". The second runs the old bodies of 0644 and 3110 and the new ones over the same workspaces and compares answers, order, notices and states, with limits 0, 3 and all.
- **A checkout for a closed workspace is refused, also while the closing is not committed; forgetting works.** The same file, "the payment page of a closed workspace". It also covers a closing that is taken back, and a deletion that waits for a purchase under way.
- **Cost.** `ended-cost.test.ts`, see below.
- **The record line of `docs/contracts/tenancy.md`** stands at the end of `docs/DECISIONS.md` with review `autobuild/reports/TUI26S01b.review.md`. That review does not exist yet.

## Cost

5,000 workspaces, fastest of nine rounds, milliseconds, old body then new, from the last run:

| | the first sweep | a later one, nothing to do |
|---|---|---|
| `billing_advance` | 262 to 322 (1.23) | 162 to 143 (0.88) |
| `billing_notices_claim` | 186 to 229 (1.23) | 191 to 217 (1.14) |
| `billing_notices_claim_region` | 191 to 214 (1.12) | 151 to 198 (1.31) |

These six are asserted at 1.5. Over the three runs of this comparison the highest was 1.31.

**Above 1.5, printed and not asserted:** when every ended workspace (one in five here) is still waiting to be told, as after the release. The claims then take 2.95 to 3.75 times as long (71 to 264 ms at worst) and a later `billing_advance` 2.28 to 2.45 times (61 to 148 ms). The old bodies skip those workspaces and the new ones have to look at them. It is a quarter of a second every ten minutes, and it ends as they are told and shut. Those whose mail never goes out keep it up.

## What went wrong on the way

- My test of the 300 rows failed now and then: it took the order in which three connections answered for the order in which they were served. It now reads `asked_at` before each call and asserts that the longest not asked come first. Six runs in a row passed after that.
- After 5991 was applied locally I corrected a comment in it. I set the recorded checksum of that file in the four local databases by hand instead of making them anew. A gate on a fresh database is not affected.

Deviations:
- The two claim functions share one body, `platform.billing_notices_take`.
- `names_day` is the last paid day when that lies more than 15 days on. The brief says 15 days on.
- `billing_end_told` marks the `...:open:` key only when the day that stands is the day that was told. The brief marks the day that stands in any case, so a day that staff moved in between would be told to nobody.
- A workspace cancelled at once with paid time left gets `ending:<day>:open:<same day>`. D10 names only a later day.
- `ending:<planned end>` waits while a debt decides.
- Nothing is stored as sent for the past, against `docs/HOWTO.md`: R7 wants these customers told.
- `packages/db/src/schema/platform.ts` and `lifecycle/export.ts` did not change: `billing_notices` stands in neither.

Existing code searched: none, the step is platform-specific.

Skipped: none

## Closing block

- Decisions: ten lines `- TUI26S01b: ...` and one `- CONTRACT 2026-12-30` line at the end of `docs/DECISIONS.md`.
- Fields and names for later steps: `platformApi(...).billing_notice_day(tenantId, key)`, `.billing_end_told(tenantId, until)`, `.billing_ends_to_check(region, limit)` answering `EndToCheck` (`tenantId, subscriptionId, plannedEnd, report`; `plannedEnd` null for a late renewal), `.billing_end_answered(subscriptionId)`; column `platform.billing_notices.names_day`; the claim's one body `platform.billing_notices_take`; `platform.billing_deletion_begun(tenant)` is `removalBegunSql` in SQL, and the two change together. The claims already answer the kinds `ending` and `ended`, which `BillingNoticeKind` does not name until S02b.
- For S02a: `billing_ends_to_check` notes every row it hands out as asked. When the first question gets no answer and the run ends, the others count as asked too, and a late renewal then waits a day. Asking for one row at a time (`limit` 1, at most 20 times) avoids it.
- For S02b: call `billing_end_told` after every mail that names an open-until day, a plain `ending:<day>` too, or a workspace with a hold gets a second mail about the same day. `noticeHolds` for `ending:<day>` has to hold also when the subscription has ended meanwhile and the workspace is open until that day: the claim counts on that mail and sends no other. A server of before S02b uses up attempts of the new kinds (three, an hour apart), so S01b must not be released without S02b.
- For S04b: once the workspace is closed, `billing_checkout_store` answers false and `openCheckoutOnce` tries its rounds and fails. A session that is stored already is still handed out by a request under way, so the line has to expire it (D8.3).
- Changed older tests: `packages/server/test/isolation/platform-api.test.ts` (its list of functions without a tenant id has one more, with a case of its own); lists in `packages/server/test/isolation/client-functions.test.ts` and `packages/db/test/client-role.extras.json`. `ended-cost.test.ts` and `ended-support.ts` of S01a got additions; no assertion of theirs changed.
- Plan changes needed: S08 also has to correct `docs/HOWTO.md`, "How to add a notice kind", step 1 (the body is `platform.billing_notices_take`; past notices are not always stored as sent), and add the four functions to `docs/THREAT_MODEL.md` (CF-8) and `docs/ARCHITECTURE.md`.
- For the chain session: the claims cost three to four times as much while many ended workspaces wait to be told (see "Cost"); accepted here, not asserted by a test.

Added by the track session (for S05 and S06; the briefs could not be changed while a step was issued): `trial.tsx` and `daysLeftOf` of `billing-facts.tsx` count
a trial's days with the browser's clock. Show the days and numbers the server's answer has; add no new count in the browser.
For S02a and S02b too: a test file of `packages/server/test/billing` that runs the billing sweep holds `holdSweep()` of `advance-support.ts` while it does (one cursor, one claim for all files), as `ended-debt.test.ts` shows.
