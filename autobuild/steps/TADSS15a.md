# TADSS15a · The journal's transitions

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Beside: TADSS04, TADSS05a to TADSS05c, TADSS10a, TADSS11a, TADSS12a, TADSS19b, TADSS22a.
- Requirements: Q41.1150. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1150`

## Outcome

A row of the journal can move only along the transitions of the spec, one worker at a time, each move with its audit row. How a
change gets into the journal and what is in it comes later (TADSS15b).

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md lines 228 to 255 (4.4)
- packages/db/migrations/tenant/4112_ads_changes.sql
- packages/server/src/inbox/send/job.ts lines 420 to 560 (a claim, a release, and a commit in this repository)

## Owns

- packages/server/src/advertising/changes/journal.ts
- packages/server/test/advertising/changes/journal.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `TRANSITIONS`: the table of Q41.1150 as frozen data; `mayMove(from, to): boolean`, `from` null for a new row. Any other:
  `JournalError` with both states.
- `moveChange(tx, { id, from, to, set, by, now })`: one `update … where id = and state = any(from)` that returns the row; no row: it
  answers null (another worker was first), never an error. `set` holds only columns the move may write (a table per target state:
  `waiting` needs `wait_reason` and `next_at`; `sending` sets `attempt + 1` and `sent_at`; `applied` may set `external_id`; `failed`
  needs `error`). `sending` and `unknown` never go to `cancelled`.
- `moveOne(db, actor, input)` is `moveChange` in its own `commitChange`: action `advertising.change.<to>`, object kind `ads_change`,
  audit `{ from, to, accountId, reason, by }`, no `error_message`; event `advertising.change.changed { changeId, to }`.
- `setBack(tx, …)` from `failed`, `refused`, `cancelled` to `ready` only with `by` `plan`, `staff` or `runner` (Q41.1150).
- `cancelOpen(tx, { accountId?, planId? , exceptSafety: true, by })`: `proposed`, `waiting`, `ready` rows that are not `partial` and
  whose `basis->>'kind'` is not `safety`; answers the ids. The caller holds the lock on `ads_settings`.
- `action`, `basis`, `reason` are opaque `Json` here: their types are the kernel's.

## Done when

- `journal.test.ts`: every pair of the ten "from" and nine "to" states, allowed or refused as the table says; every missing or
  forbidden column
- twenty workers move one row at once: one gets it
- a random walk of 2,000 moves (seeded) never breaks a constraint of the table
- the audit row and event hold no platform message (a marked text)
- `node autobuild/steps/tads-checks.mjs free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/journal.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS15a` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- `writeChanges`, keys, `proposeChanges` (TADSS15b); the claim (TADSS15c).

## Review

By an agent that did not see the work, on Opus at high effort. Find a path by which a change whose request may have left can be sent
again or cancelled. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS15a | second look at the transitions of the journal (a change sent twice or lost) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS15a'` |
```
