# Chain F repairs 3: three repairs of sign-in

Branch `claude/chain-f-repairs-3`, from main 2e056ed7, 25 December 2026. Asked for by the keeper (order 514 B).
Findings: `autobuild/reviews/chain-f/C-sign-in.md` on `claude/chain-f-records-2`, section 2, and order 501 points 3 and 4.

| Repair | Red on main | Now |
| --- | --- | --- |
| C-1 with 501(4) | 9 cases: two-entry chains never answer 429 on either instance, a request without an address is never counted | `countedAddress`, one function for both instances; the trial count (`signup-code.ts`, `client-ip.ts`) stays with track TUI08, whose 26 header cases are in our test; settings `TRUSTED_PROXY_HOPS`, `CLIENT_IP_HEADER` (existing) |
| C-2 | 8 cases: six kinds of request that mail nothing answered 429 at the sixth and left the person no code | counted only when it can mail; residual risks in the threat model |
| 501(3) | 5 cases (four of the page, one of the API): the reason of one staff member was stored under another's session | `support.start` names who typed it; `CONFLICT` `other_staff` |

| Tries inside a session (asked for on 25 December) | 2 cases: the 11th wrong password and the 11th wrong code of a person were checked | `limitSessionTries`: ten an hour each per person, a count no stranger can reach |

## From the readings

Three readings on 25 December (one independent reading of the whole diff, two against the repairs). Taken: a navigation from another site was counted and
mailed nothing; the clean-up ran after the count; a failed tenant look-up lost the sign-in mail; a link answered after a change of staff member in
another tab was opened; typed text stayed in a closed form; a host that calls itself a test was exempt; seven tests that proved less than their names.

Left, for the chain:
- `packages/server/src/sso/identity.ts` `sendLinkCode` counts before it spends the assertion: one SAML answer posted five times uses up a person's codes with one mail. It needs an identity provider that names the person's address.
- A mail the provider refuses keeps its count.
- Four staff forms store a typed reason or note without saying whose it is: `routes/email/page.tsx`, `routes/credits/month.tsx`, `routes/credits/page.tsx` of apps/admin, and `VersionsSection.tsx` of packages/builder (rollback note).
- `/stripe/webhook` falls under the general limit of 100 a minute per client address, which now also counts behind an appending proxy.

Not in this branch: C-3 (chain E), C-4 (the keeper).
