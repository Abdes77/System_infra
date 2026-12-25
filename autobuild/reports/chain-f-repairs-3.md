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

## Hand-over, 25 December, 02:12 UTC

Done: all repairs of the table, the two staff forms and the SSO count, pushed; draft pull request #223; main fccd63fb6 is merged in.
Reviewed: independent reading of ae4ac4497 says "may ship" with low findings only, answered in a9b983db8 (three tests, one line of THREAT_MODEL).
Checks: the changed tests, typecheck, lint and `pnpm check` pass. `node tools/checks/frozen.mjs --reviewed` passes; it needs the whole history (`git fetch --unshallow origin main`).
Open, in this order:
1. The reviewer's second part, planted faults on a9b983db8, was started 02:07; its report goes to `autobuild/reports/chain-f-repairs-3.review.md`. If it is lost, start one new independent reviewer on the whole diff.
2. A full verify of the last commit: none has completed yet. GitHub runs it on #223. Its run on d59d5e2db was red in two cases of `test/tenant-domain/deploy-mode.test.ts`: they imitate a deployment whose sign-ins name no client address, and met the new shared count. They, and `test/auth/deploy-mode-session.test.ts`, now sign in as through the host's proxy (`signInAtDeployment`); no expectation changed.
3. Browser specs `support`, `device/wipe`, `signin`, `admin/tenants`; last green (support, device/wipe) before ae4ac4497.
4. `pnpm kpi:k1 --gate`.
5. Report to chain F's chain session; no lane, no merge. C-3 waits for its word.

Next branch, after pull request 138 is in main and on the chain session's word: C-3 (the portal lock-out) and J-3 of `autobuild/reviews/chain-f/J-open-by-default.md` (branch `claude/chain-f-records-2`).
J-3, decided by the board at 02:14 UTC: saved sign-in rules and the saved network list stay in force whatever the plan, only editing them is locked; a deployment without totp and passkey must not turn "required" into "optional" silently. Plan first the case that would lock somebody out: company sign-on whose own feature left the plan. Independent review.
Third task for that branch (chain session, 02:28 UTC), section 3 of `autobuild/reviews/chain-f/C-sign-in.md`: an OpenID connection to an issuer that serves many companies lets in any account of that issuer with an address in the verified domain (`packages/server/src/sso/oidc.ts:70-86`). For Google the token's `hd` claim must be one of the connection's verified domains; for any issuer a missing `email_verified` is not proof unless the issuer is the company's own; the setup page says what is asked. Read the providers' own documentation first; red tests with a stand-in issuer; independent review.
