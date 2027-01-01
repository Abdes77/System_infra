# Review of TOF1S05: acceptance of the first half, and the required review of sign-up before the merge

No changes needed.

This is the independent review of the whole first half (TOF1S01a, S02, S03, S03b, S04, S05) that `docs/REQUIREMENTS.md` section 12 asks for: it touches sign-up, invitations and the number of users. The reviewer did not see the work and formed the judgement from the code, not from the earlier reports. Nothing was changed in the working tree; no protected path is touched; **no frozen file changed** (`git diff --name-only origin/main...HEAD` over `packages/*/test/contract`, `docs/contracts` and the two manifests is empty, and `node tools/checks/frozen.mjs --reviewed` says so).

## Size of what was read

- The half against main: `git diff origin/main...HEAD`, 92 files, 11,894 lines added, 199 removed. Product code and tests: 44 files. The rest are the track's plan, briefs, reports and documents.
- The step itself (commit 01c7283083): 9 files, 195 lines added, 14 removed, documents and the report only.
- The merge of main (6123a8bfc0): `git show --remerge-diff`, and both files compared with each parent.

## Files read

Whole: `packages/server/src/procedures/signup.ts` (to the end of `start`), `packages/server/src/billing/sale-price.ts`, `packages/server/src/billing/sale.ts`, `packages/server/src/auth/seats.ts`, `packages/server/src/middleware/allowance.ts`, `packages/server/src/middleware/runtime.ts`, `packages/db/migrations/platform/4200_offer_get.sql`, `tools/seed/start-values.mjs`, `e2e/signup-trial.spec.ts`, `apps/client/src/views/signup/{terms.ts,terms-section.tsx,offer-terms.tsx}`, `autobuild/SPEC.md`, the briefs of TOF1S05 and TOF1S03b, `autobuild/reports/TOF1S05.md`, `autobuild/reports/TOF1-whole-runs.md`.

In part, with what surrounds the change: `packages/server/src/auth/instance.ts` (the invitation hooks, `giveInvited`, `undoJoining`, `inviterCovers`, the member limit), `packages/server/src/procedures/members.ts` (`invite`, the role writes), `packages/server/src/billing/index.ts` (`limitsWithSeats`, `tenantLimits`, `seatsInForce`), `packages/server/src/billing/checkout.ts` (how a price is read), `packages/server/src/auth/adapter-functions.ts` (the transaction and the row that takes a seat), `packages/server/src/auth/members.ts` (`inviteMember`), `packages/server/src/sso/membership.ts`, `packages/server/src/scim/provision.ts`, `packages/server-admin/src/procedures/trials.ts` (the lock of a save), `packages/db/migrations/platform/0642_billing_offers.sql`, `5986_billing_plan_by_offer.sql`, `packages/api-contract/src/contract/signup.ts`, `packages/db/src/{contract,platform-api}.ts`, `apps/client/src/views/signup/signup.tsx`, `tools/seed/platform.mjs`, `tools/stripe-mock/server.mjs`, the English catalog, and the tests `packages/server/test/signup/{terms,start-values}.test.ts`, `packages/server/test/auth/seats-in-force.test.ts`, `packages/db/test/platform/offer-get.test.ts`, `tools/seed/start-values.test.ts`, and every existing test the half changed.

## The questions of the brief

| Question | Answer |
| --- | --- |
| Terms other than those shown; is `seen` only compared? | `start` finds the plan, the seats and the offer with the function `terms` uses (`soldTo`), compares `seen` before the first write and reads it nowhere else (`stillHolds`). The signup is created from the input and the offer found, never from `seen`; the payment page is made with the price of that moment, which the payment page itself shows. Where a card or a payment is needed and no price can be said, nothing starts. The page confirms only on terms that belong to the entries on the screen. |
| Does an answer, a time limit or a text tell of a plan or a code? | An unknown, a retired and a non-public plan take the same two reads and give the same answer, before any offer or price is looked at. A code that gives nothing gives what applies without it. Every call is counted before anything is looked up. `terms` and `start` share the two buckets for tries with a code (per user, per client address); `terms` has its own limit per user. Nobody who is not signed in gets an answer. |
| The seed, twice or late | One transaction, under the lock a save of staff takes; a plan that has a plan offer in any status keeps it; without a staff owner nothing at all is written. The values hold no `limits.enforce`, and a test says so for a workspace made from them. Callers of the seed elsewhere pass no option and are not affected. |
| One number of users | `members.invite` and the member limit of the sign-in library both ask `seatsInForce`, which puts the number together as the request path does (`tenantLimits`, `billing_state`, `allowanceIn`), read at that moment. Single sign-on and the directory pass the same member limit where the row is written. The count stays under the one lock (`holdSeats`); only the number is read before it, as before. |
| `e2e/signup-trial.spec.ts` | It fails without the terms (heading, total, plan, days, card, what is left out, both limits, price, tax, what follows) and on any customer, session, subscription or invoice at the stand-in, counted from before the first page. The suite runs with one worker. |
| `offer_get` | Security definer, `search_path = pg_catalog, platform, pg_temp`, every table named with its schema, no dynamic SQL, revoked from public, granted to the two API roles by name. Active offers only. Its answer holds the plan's name, text and two limits, the features left out that the plan has, and the offer's two limits; no code, address, uses, maker or date. The server calls it only with an id that `trial_offer_resolve` gave after the plan was judged; no id a caller sent reaches it. |
| An older page without `seen` | `start` without `seen` takes the path it took before, with the same price read. Tested. |
| The second half | `salePriceOf(planKey)` gives nothing of the payment service away; `days` may be null in `terms` and in `seen`; `after.kind` is an open string; `4200` is taken and the line in `docs/DECISIONS.md` gives TOF1S06 the number `4201`. The migration reads tables of 06xx only and replaces nothing. |

## The merge solved by hand (6123a8bfc0)

Both sides are whole in `packages/server/src/auth/instance.ts` and `packages/server/src/procedures/members.ts`:

- Main's look at the places of a role is in all three spots it had: before the acceptance (in a read of the tenant, nobody joined yet), at the role write of the joining (in that write's transaction, with the lock, for the new member), and at `members.invite`.
- This branch's whole joining is kept: the two audit entries, then `giveInvited`, and on any error the membership is taken back and the invitation opened again, in one transaction of the sign-in store.
- Inside the role write nothing is lost and the order is the one of both parents: the published configuration is asked again, then that the person holds no roles and is this very member, then that the inviter still covers the roles; the library's own role goes back to a known name; the directory's roles follow.
- `members.ts` differs from main's side by `seatsInForce` at the invitation only, and from this branch's side by main's changes only.

Main has moved on since; a trial merge of today's main shows no conflict in either file.

## Documents of this step

The new parts of `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md`, `docs/BUILD_REPORT.md`, `docs/HUMAN_TODO.md` and `docs/DECISIONS.md` were compared with the code: the members of `terms` and `seen`, the texts the seed prints, the staff permissions of `/trials`, the 30 seconds, the row of `docs/THREAT_MODEL.md`. They say what the code does. The line of GitHub's run was looked up at GitHub: run 1740 on e6add237f4 ended with success. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row; no dependency was added.

## What was run

| Command | Result |
| --- | --- |
| `pnpm test` on `packages/server/test/signup/terms.test.ts`, `signup/start-values.test.ts`, `auth/seats-in-force.test.ts`, `packages/db/test/platform/offer-get.test.ts`, `tools/seed/start-values.test.ts`, `tools/seed/platform.test.ts`, `tools/stripe-mock/test/counts.test.ts` | 7 files, 97 tests passed |
| `pnpm test` on the tests of members, invitations and seats in `packages/server/test/procedures` and `test/auth`, all of `packages/server/test/signup/`, `isolation/platform-api.test.ts`, `isolation/client-functions.test.ts` | 27 files, 1,406 tests passed |
| `pnpm test apps/client/test/signup` | 4 files, 216 tests passed |
| `node tools/verify.mjs --only typecheck` | ok |
| `node tools/verify.mjs --only lint` | ok |
| `node tools/verify.mjs --only check` | ok, 141 s |
| `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `node tools/checks/findings.mjs --report` | ok each |
| The search for a named offer in `packages/*/src` and `apps/*/src`, and for the trial's numbers in the product code the half added | nothing found |

The whole `pnpm verify`, K4, K5 and K6 were not run again, as the brief says: the builder's lines are read instead. The whole browser suite is GitHub's run on the pull request. No server was started.

## Not checked

- Anything at the live payment service; only the stand-in was used by the tests.
- The seed command against a hosted database.
- `e2e/signup-trial.spec.ts` was read, not run here.
