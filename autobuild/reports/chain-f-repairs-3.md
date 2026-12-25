# Chain F repairs 3: three repairs of sign-in

Branch `claude/chain-f-repairs-3`, from main 2e056ed7, 25 December 2026. Asked for by the keeper (order 514 B).
Findings: `autobuild/reviews/chain-f/C-sign-in.md` on `claude/chain-f-records-2`, section 2, and order 501 points 3 and 4.

| Repair | Red on main | Now |
| --- | --- | --- |
| C-1 with 501(4) | 9 cases: two-entry chains never answer 429 on either instance, a request without an address is never counted | `countedAddress`, one function for both instances; the trial count (`signup-code.ts`, `client-ip.ts`) stays with track TUI08, whose 26 header cases are in our test; settings `TRUSTED_PROXY_HOPS`, `CLIENT_IP_HEADER` (existing) |
| C-2 | 8 cases: six kinds of request that mail nothing answered 429 at the sixth and left the person no code | counted only when it can mail; residual risks in the threat model |
| 501(3) | 5 cases (four of the page, one of the API): the reason of one staff member was stored under another's session | `support.start` names who typed it; `CONFLICT` `other_staff` |
| Tries inside a session (asked for on 25 December) | 2 cases: the 11th wrong password and the 11th wrong code of a person were checked | `limitSessionTries`: ten an hour each per person, a count no stranger can reach |
| Single sign-on's codes (from the readings) | 1 case: one SAML answer posted again and again used up a person's five codes with one mail | `sendLinkCode` counts last, after the answer was spent |
| Two more staff forms (from the readings) | 4 cases: the reason of a resumed tenant and the note of a month | `emailOps.resume` and `credits.setUptime` refuse another's session |

## From the readings

Three readings on 25 December (one independent reading of the whole diff, two against the repairs). Taken: a navigation from another site was counted and
mailed nothing; the clean-up ran after the count; a failed tenant look-up lost the sign-in mail; a link answered after a change of staff member in
another tab was opened; typed text stayed in a closed form; a host that calls itself a test was exempt; seven tests that proved less than their names.

Left, for the chain:
- A mail the provider refuses keeps its count.
- Two staff forms still store a typed text without saying whose it is: `routes/credits/month.tsx` of apps/admin (chain D's TUI08) and `VersionsSection.tsx` of packages/builder (chain F's repairs 1).
- `/stripe/webhook` falls under the general limit of 100 a minute per client address, which now also counts behind an appending proxy.

Not in this branch: C-3 (chain E), C-4 (the keeper).

## Independent review

`chain-f-repairs-3.review.md`: may ship, on two conditions; 45 planted faults, 39 caught by the tests, 2 only by the reviewer's own cases, 4 equal in effect.
- M-1, tests that met each other's shared count: repaired (`signInAtDeployment`; `F-03` no longer asks that a row others may write is absent).
- M-2, a deployment that counts everybody as one said so nowhere: the readiness code `client-address-missing` and a log line a minute. Not seen by any code: a second proxy the hops do not know (runbook, 12.T12F-1).
- L-1: the reviewer's two cases are `packages/server/test/auth/signin-code-order.test.ts`. L-2: said in the head of `typed-by.test.tsx`.
The check `deploy-build` refused the first form of M-2: it brought the sign-in library into the portal's bundle. The client app now hands the fact in.

## Isolation cases that met each other (board order 718)

Withdrawn on 25 December, 07:35 UTC: main held its own repair of both isolation files (`cases.ts`; the schemas that vanish in attack 6). At the merge of main 8a8fd3a7b its versions were taken whole; what follows is how it was found.

vitest leaves a case at its time limit, but the case's code runs on. `signin: 12` had "second step required" set on tenant A when `network: 1` used A: 403. Shown on the old file with a case held for 6 s: `signin: 12`, `network: 1` and `network: 3` red; on the new file only the slow case.
- Every case and the set-up of 11 and 12 are waited for before the next begins; 12 has a workspace of its own, `network: 1` a person of its own; 11 and 12 go over the tenant procedures in groups of 60 (about 0.2 s each, limit 5 s). No limit raised, no check dropped.
- Faults planted in the product: a session without the second factor counts as full (6 cases red), an enrolment-only session passes the procedures (5), passes the last procedure only (1), passes the sign-in routes (1), a session without the second factor passes them (1), one tenant's network list holds for another (4).

## Results, 25 December

| What | On | Result |
| --- | --- | --- |
| Full `pnpm verify` | b449368a9 | exit 0; 110,588 tests passed, 63 skipped, 0 failed; 2,906 s on 4 CPUs |
| `pnpm kpi:k1 --gate` | 095b524f3 | 0 leaks, 3,841 cases, 0 failed; tables 130 of 130, procedures 306 of 306, jobs 69 of 69 |
| `cross-cutting.test.ts` | the last code commit | 39 of 39 |
| Browser specs `support`, `signin`, `admin/signin`, `admin/tenants`, `admin/tenants-list`, `device/wipe` | the last code commit | 26 passed, 4.2 minutes |
| `node tools/checks/frozen.mjs --reviewed` | the last commit | 54 files match |
| Merge of main d4c2ca2bc: typecheck, lint, `pnpm check`; tests of server auth, security, health, sso, tenant-domain, network, isolation, all of server-admin and apps/admin | the merge | ok; 7,294 passed, 8 skipped, 0 failed |

Between the full verify and the merge only `cross-cutting.test.ts` and documents changed. No full verify ran on the merged head: it would have ended after the account's limit. GitHub's run is still to come.

## Proof of chain F's bundle 1 (tree 1754d59c5, 04:30 to 05:23 UTC)

- K1 gate: 0 leaks, 3,945 cases. Browser specs of sign-in, support, tenants, device wipe: 26 passed.
- Full verify: exit 1; 112,840 passed, 2 failed, 2,650 s. (1) `intake-profiles/review.test.ts` called `support.start` without `staffId`: repaired in the bundle (709dca747), passes at 96f13ec54. (2) `isolation/experiments.test.ts`, "attack 6": no leak. It lists all tables and then searches each; another test file dropped its scratch queue in between. Repaired here: a table of a scratch queue that no longer exists is skipped, every other error still fails the case.
- At 96f13ec54 `lifecycle/line.test.ts`, "the key switched off first", failed once in ten runs: nobody was seen waiting at the lock within 4 s. Cause not found; told to the chain session.

Next branch, after pull request 138 is in main and on the chain session's word: C-3, J-3 and the suspicion of section 3 of review C, all three in chain F's records. Their briefs are not in this repository, because it is public; the chain session has their main points.
