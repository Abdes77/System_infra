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

## Hand-over, 25 December, 03:05 UTC

Open, in this order:
1. The reviewer reads the additions after a9b983db8.
2. A full verify of the last commit, here and on GitHub (#223). GitHub's run on a9b983db8: static, tests 1 and 2 passed; tests 3 red in the two cases of `deploy-mode.test.ts`, repaired since.
3. Browser specs `support`, `device/wipe`, `signin`, `admin/tenants`.
4. `pnpm kpi:k1 --gate`. `node tools/checks/frozen.mjs --reviewed` passes; it needs the whole history (`git fetch --unshallow origin main`).
5. Report to chain F's chain session; no lane, no merge.

Next branch, after pull request 138 is in main and on the chain session's word: C-3, J-3 and the suspicion of section 3 of review C, all three in chain F's records. Their briefs are not in this repository, because it is public; the chain session has their main points.
