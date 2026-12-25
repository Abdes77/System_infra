# Chain F repairs 3: three repairs of sign-in

Branch `claude/chain-f-repairs-3`, from main 2e056ed7, 25 December 2026. Asked for by the keeper (order 514 B).
Findings: `autobuild/reviews/chain-f/C-sign-in.md` on `claude/chain-f-records-2`, section 2, and order 501 points 3 and 4.

| Repair | Red on main | Now |
| --- | --- | --- |
| C-1 with 501(4) | 9 cases: two-entry chains never answer 429 on either instance, a request without an address is never counted | `countedAddress`, one function for both instances; the trial count (`signup-code.ts`, `client-ip.ts`) stays with track TUI08, whose 26 header cases are in our test; settings `TRUSTED_PROXY_HOPS`, `CLIENT_IP_HEADER` (existing) |
| C-2 | 8 cases: six kinds of request that mail nothing answered 429 at the sixth and left the person no code | counted only when it can mail; residual risks in the threat model |
| 501(3) | 5 cases (four of the page, one of the API): the reason of one staff member was stored under another's session | `support.start` names who typed it; `CONFLICT` `other_staff` |

Not in this branch: C-3 (chain E), C-4 (the keeper).
