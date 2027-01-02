# TOF3S03a · independent review

The reviewer did not see the work. Read: the brief, Q42.305, the diff from `e2232d4e12`, the migrations 0642, 3111, 4201, 5981, 5986 and 4242, then the report.

## Verdict

**Accepted, with the repairs below made in place.** Must-findings: 0. The database part does what the brief asks of it: under read committed the last place goes to one signup, by any order of taking, payment, provisioning, giving back and a change of the limit. What it cannot decide alone is listed for part b.

## Findings

| # | Weight | Problem | Change, or why left |
| --- | --- | --- | --- |
| 1 | should | A signup that had paid was counted as a place only when it had held one before. One that got the offer before the limit existed was not counted until its company was made, although `provision_tenant` will count it. | `offer_places_left` (4242) counts every `paid` signup on a version with a card. Test, red before. |
| 2 | should | A paid signup on a version without a card was counted as a place when it had held one earlier, although its company uses up nothing. While its company was not made, one place too few was free. | The count looks only at versions with a card. Same test. |
| 3 | should | A transaction that is repeatable read or serializable counted what was true before it waited for the family. No caller of today does that. | Such a transaction is answered that no place is free, as the guards of 1510 and 4533 do. Test for both levels, red before. |
| 4 | small | The address that asks was shown an offer whose last place its own paid signup has: shown, then refused. A paid place cannot be taken over. | Only the places of `started` signups of the address are left out. Test, red before. |
| 5 | should (test) | "20 at once, with a card: exactly one holds it" could not fail: it passed with the lock of the family taken out, because the connections were opened one after the other. | The four cases with 20 callers now start while the rows of their signups are locked, and go in the same moment once all 20 wait; the number that waited is asserted. Without the lock the case is red. |
| 6 | small (test) | Nothing tested that the offer is read again after the wait for the lock, nor a signup without a user. | Two tests added. |
| 7 | small (test) | `packages/server/test/signup/sale.test.ts`, changed by the track session after its gate went red: the old case pinned that two people both start on the last place. The new one asks for one start and one refusal, and for a refusal of a third person before any payment. That is right and asks for more than before. Its title says "before any payment page", which it did not assert. | One assertion added: of the two people's signups only one has a payment page. |
| 8 | should (deploy) | An old server beside the new database is worse than the Deploy line of the report says. Whoever starts a second time is shown the trial, because their own place is left out, and then gets a payment page without it. That is every time, not a race. | Left: the database cannot tell two servers apart. The report's conclusion holds and is the rule: `4242` reaches no shared database before the server of part b goes out in the same release. The minutes between the migration and the new server remain. |
| 9 | should (part b) | Two things only the server can do. A payment page made later for the same signup must take the place again first, or it outlives the time the place is held. And between giving a place back and taking it again another person can get it: nothing is sold twice, but the person who started again hears that the offer is gone. | Left: the brief fixed the order of the calls. Part b's reviewer should look at both. One function that gives back and takes in one transaction would close the second. |
| 10 | small | `signup_set_offer` now takes the family and then a key share of the version's row, as `signup_mark_trial` does. Staff's present procedures lock the row first. With one version that is safe, as the head of 4201 says. With several versions the database would end one of the two. | Left: `trials.ts` is not this step's, and staff cannot make a second version yet. The step that gives staff versions must lock the family first, as 4201 demands. |
| 11 | small | No index of its own (a deviation of the report). The count reads the signups of the family through the index of 4241. | Left: accepted. It grows with all signups an offer with a limit ever had, not with the open ones. Worth an index when one offer has many thousands. |
| 12 | small | One person is one user for `signup_offer_mine` and one address for `trial_offer_resolve`. Signups without a user are nobody's. | Left: through the server both are the signed-in user. Test added for a signup without a user. |
| 13 | small (docs) | The row of `docs/THREAT_MODEL.md` said less than a caller learns: also that the signups named hold a place of the offer named. | Row corrected. |

## Answers

- **Replaced bodies.** `trial_offer_resolve`, `signup_mark_trial` and `tenant_take_offer` differ from 4201 in the one condition of the count, compared line by line by `diff`. `signup_set_offer` differs from 0642 in the lock, the second read, the count, the refusal for the same person and the written time. Grants, `search_path`, volatility, security definer and the owner are the same, read in the catalog.
- **Two people, one place.** Not under read committed: every taker counts under the lock of the family, and a company that is made holds the same lock. A signup that pays is counted from `paid` on and once: as held until its company is made, then in `uses`, in one statement. Two versions share the count. A limit set under what is taken gives a number below zero and nobody new. What remains is what the requirement writes down, and pages that were open before the limit existed.
- **Locks.** No pair waits in opposite order in this tree: the signup's row, then the family, then rows of the family. `provision_tenant`, `billing_clock_save` and staff's three procedures were read against it; see finding 10 for families with several versions. A family without `max_uses`, and a version without a card, take no lock in `signup_set_offer` (read in `pg_locks`). The count is a statement of its own after the wait and sees what was committed; see finding 3 for other isolation levels.
- **Holding without end.** A `started` signup holds for 100 minutes from its last `signup_set_offer`. A `paid` one holds until its company is made, however long. What follows from that for the server is not written here.
- **`signup_offer_mine`, `signup_offer_release`.** With the client role and a signup's id: the ids of the same user's other started signups that hold a place of the named offer, and the end of a started signup's hold. No address, code or count; a paid place is neither named nor given back. A signup without a user is named to nobody and names nobody. The row of the threat model is true after finding 13.
- **Old server, new database.** See finding 8.
- **The new column.** No reader breaks. `signupOf` names its fields; the functions that return the row type follow the table; the export has no list for `platform.signups`, the restore keeps the table as it is, the deletion removes rows by tenant.
- **Can the tests fail.** Yes, after finding 5. 24 conditions of the functions were broken one at a time in the test's own database; each run was red, and green again without the change.

## The frozen file

The changed frozen file is `docs/contracts/tenancy.md` (its full path from the root of the repository). Its hash is in `tools/contract-frozen.json` and in the `CONTRACT` line of `docs/DECISIONS.md`, corrected to `338eb5b1…fed6f`. Changed rows, all in §3: `trial_offer_resolve`, `signup_set_offer`, `signup_mark_trial`, and the new rows `signup_offer_mine` and `signup_offer_release`. They are true of the functions as they are now: the review added to the first that only `started` signups of the address are left out, to the second that every `paid` signup on a version with a card holds a place and that a transaction that is not read committed finds none, and to the fourth that a signup without a user names none. No other word of the file changed.

## Files changed by the review

- `packages/db/migrations/platform/4242_offer_places.sql` (findings 1 to 4; it is on no shared database, so it was changed in place)
- `packages/db/test/platform/offer-places.test.ts` (6 tests added, 4 made to start at once)
- `packages/server/test/signup/sale.test.ts` (one assertion)
- `packages/db/src/contract.ts` (comments), `docs/contracts/tenancy.md`, `tools/contract-frozen.json`, `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`

The local test databases were made anew, because `4242` changed after it had been applied to them.

## What was run

- Red first: the new tests against the `4242` of the step: 4 failed (finding 1, finding 3 at both levels, finding 4), 19 passed. Finding 2 is in the test of finding 1, which stopped at its first half; it was red by hand before the repair, and in the run that takes the condition out again.
- `pnpm test packages/db/test/platform/offer-places.test.ts`: 23 passed, on databases migrated from nothing.
- The same file with each of 24 changes of one condition: 24 red runs.
- `pnpm test packages/db/ packages/server/test/signup/ packages/server/test/billing/ packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/trials/`: 288 files, 7473 tests passed.
- After the last change of layout: `pnpm test packages/db/test/platform/ packages/server/test/signup/ packages/server/test/isolation/platform-api.test.ts packages/server/test/isolation/client-functions.test.ts packages/server-admin/test/trials/`: 47 files, 1713 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- A database with every file but `4242` took `4242` afterwards; a new one migrates from nothing.
- By hand in a database of the review's own: the cases of findings 1 to 4 before and after, and the order of locks against a change of an offer that locks a row first.

## What was not run

- The whole `pnpm verify`, the browser suites, anything at the payment service or its stand-in beyond the tests above.
- KOF5 and everything that needs the payment page: part b.
