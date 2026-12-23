No changes needed.

Nothing under `packages/` or anywhere else was changed by this review, so there is no new full `pnpm verify` run; the
builder's line (`Verify: exit 0 in 1720 s`) is for the same code. No frozen contract file is touched by the step.

## Run again in this review

- `pnpm test packages/server/test/share/procedures.test.ts packages/server/test/share/store.test.ts packages/api-contract/test
  packages/server/test/billing-stage`: `Test Files 15 passed (15)`, `Tests 280 passed (280)`.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2525 cases, 0 failed; ... tenant procedures covered 227 of 227 ...)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

## Read and found right

- **Boundaries.** Every statement names the tenant and the caller as owner. A colleague's, another tenant's, an unknown and
  a malformed id give the same `NOT_FOUND`; the refusal of a support session (both) and of an honoured preview (revoke)
  comes before the id is looked at. Feature off is `NOT_FOUND`.
- **What the sender is told.** The answer is built key by key: no `code`, note, audience, message id, screen or reason. The
  map of the eleven recipient states is checked complete by its type. Errors, audit rows and events name no address or title.
- **States.** `taken_back`, then `expired`, then the rest; a link whose addresses were removed is `open`. A second revoke
  answers the first time and writes nothing; the row lock decides between a mail begun and one cancelled.
- **Contract and lists.** Inputs, outputs and limits are those of the brief; file names leave `screens.ts` to TAS10; the
  ARCHITECTURE row, `reads`, the K1 seed, `ownIds` and entries are there; the DECISIONS lines are there.
- **Tests.** They go through `testApp()` with real sessions, compare whole answers, and look at the rows after a refusal.
  None is weakened. Nothing is copied from elsewhere, so no `THIRD_PARTY.md` row is due.

## Noted, not changed

- Minor, by a recorded decision: a share whose every address is `unconfirmed` is `not_sent` as a whole, though a mail may
  have gone out. The address itself says `unconfirmed`; the later screen should show the addresses beside the state.
- Minor, from TAS5S04: `listShares` reads the `screen` column, which the list does not use: at most 51 rows of 64 KB a page.
  No wrong answer, so left as it is.
