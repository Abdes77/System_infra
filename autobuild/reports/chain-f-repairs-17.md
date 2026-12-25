# Chain F repairs 17: portal sign-in lock-out, saved sign-in rules, sign-on suspicion

Repair branch (no spec, no claim). Base: chain F's bundle 1 (5db49481b) with main 0f415bde3 merged in.

## C-3 and T20C-F13

- Red first: `packages/server/test/portal/signin-lockout.test.ts`, 14 of 15 red before the repair (the
  15th holds a limit of the new procedure and could only pass), 15 green after it, run twice.
- Repair: the start counts by network in the count it had; `portalUsers.resetSignIn`; a write held up
  by the tenant's locks is answered as a refusal of the database's cap.
- `packages/server/test/portal`, `procedures/portal-users`, `isolation/portal`: green.
- Open and written down: two networks still use up one person's codes until a member resets them.
