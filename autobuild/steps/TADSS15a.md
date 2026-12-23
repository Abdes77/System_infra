# TADSS15a · The journal's transitions

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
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

- `TRANSITIONS`: the table of Q41.1150 as frozen data, and four more (a DECISIONS line): `sending → waiting` and `unknown → waiting`
  for the reasons `account` and `edit_rate`, only when nothing of the last step is in doubt; `failed → ready` and `refused → ready`
  for a safety change, by `safety`, because a pause is tried without an end; `mayMove(from, to): boolean`, `from` null for a new
  row. Any other: `JournalError` with both states.
- `moveChange(tx, { id, from, to, attempt?, set, by, now })`: one `update … where id = and state = any(from)` that returns the row;
  no row: it answers null (another worker was first), never an error. **Out of `sending` and `unknown` the expected `attempt` is
  required and must match**: a worker that slept through a newer claim gets null and records nothing. `stillMine(tx, id, attempt)`
  asks the same before each step (TADSS10c). `set` holds only columns the move may write (a table per target state: `waiting` needs
  `wait_reason` and `next_at`; `sending` sets `attempt + 1` and `sent_at`; `applied` may set `external_id`; `failed` needs `error`).
  A `partial` row goes to `refused`, `failed` or `cancelled` only with `partial: false` in `set`, which only `settlePartial`
  (TADSS15d) gives, after it wrote the effect of the finished steps: else money already raised would stop counting. `sending` and
  `unknown` never go to `cancelled`.
- `moveOne(db, actor, input)` is `moveChange` in its own `commitChange`: action `advertising.change.<to>`, object kind `ads_change`,
  audit `{ from, to, accountId, reason, by }`, no `error_message`; event `advertising.change.changed { changeId, to }`.
- `WAIT_REASONS` and `CANCEL_REASONS` are typed lists **in this one place, one reason a line**, to which later tracks add theirs
  (`pace`, `form`, `last_ad`; `overtaken`, `tests_off`); `plan_moved_on` is a cancel reason from the start (TADSS18b); the database
  checks the form only.
- `setBack(tx, …)` from `failed`, `refused`, `cancelled` to `ready` only with `by` `plan`, `staff` or `runner` (Q41.1150), or
  `safety` for a safety change.
- `noteUnapplied(tx, …)` counts a read-back that found the change not done and ends it at 5; never for a safety change, never for an
  `again`.
- `cancelOpen(tx, { accountId?, planId? , exceptSafety: true, by })`: `proposed`, `waiting`, `ready` rows that are not `partial` and
  whose `basis->>'kind'` is not `safety`; answers the ids. The caller holds the lock on `ads_settings`.
- `action`, `basis`, `reason` are opaque `Json` here: their types are the kernel's.
- **Two counters** (Q41.1519, 2): `attempt` rises at every claim, has no limit and stops a worker that slept; `unapplied` alone has
  the limit of 5 (that is what "at most 5 attempts" in Q41.1154 means). `again`, a paced request and a wait never count.
- `sending` sets `first_sent_at` when it is null; `waiting` and `failed` may set `need`, `need_who`, `need_since`, `holds_account`
  together; every other move clears them.
- `wakeWaiting(tx, { reasons, accountId?, now })`: sets `next_at` = `now` on the waiting rows with these reasons and answers their
  ids: TADSS14 and TADSS22b call it after a complete read.
- `sending` and `unknown` are the only states with `open_step`; every move out of them sets it null. `noteOpenStep(tx, { id,
  attempt, key, at })` writes it, only when the attempt is still ours.
- **`isCapUnderWay(row)`**: a `set_account_cap` whose `steps` or `open_step` holds the key `cap`. Such a row is never cancelled: not
  by `cancelOpen`, a newer cap, a stop, a newer plan version or its age; `moveChange` refuses `cancelled` for it. The platform may
  already hold the new cap, so it is read back and ended first (TADF2).
- **What 4112 holds and what it leaves to you** (report of TADSS03b). A row that keeps a column of its old state is refused: a move
  also clears what the new state may not have (`wait_reason`, `cancel_reason`, `external_id`, `partial`, `open_step`, a need).
  `raising` and `state` have no default. Not checked by the database, so checked here: `next_at` in `waiting`, `error` in `failed`,
  `attempt` at least 1 once sent, and the transition itself. A second row of one key: `on conflict (tenant_id, change_key) do
  nothing`.
- **What a move may never set** (review of TADSS03b: both app roles may update the whole row): `moveChange` refuses `change_key`,
  `account_id`, `action`, `basis` and `raising` in `set`. The table also accepts `sending` with `attempt` 0, `waiting` without
  `next_at`, `failed` without `error` and `proposed` with a `sent_at`: the code refuses each.

## Done when

- a move that sets `change_key`, `account_id`, `action`, `basis` or `raising` is refused, and so is each of the four states above
- `journal.test.ts`: every pair of the ten "from" and nine "to" states, allowed or refused as the table says; every missing or
  forbidden column
- twenty workers move one row at once: one gets it; A claims, the row is claimed again by B, A's late record answers null
- a safety change through 50 attempts; a change with 12 `again` still ends `applied`; the fifth `unapplied` ends one that is no
  safety change
- a partial row is not refused, failed or cancelled without `partial: false`; a cap with the key `cap` in `steps` or in `open_step`
  is never cancelled, one without it is; `open_step` is null after every move out of `sending` and `unknown`
- a random walk of 2,000 moves (seeded) never breaks a constraint of the table
- the audit row and event hold no platform message (a marked text)
- `node autobuild/steps/tads-checks.mjs free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/journal.test.ts` passes, and so do the other
  commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS15a` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS15a` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- `writeChanges`, keys, `proposeChanges` (TADSS15b); the claim (TADSS15c).

## Review

By an agent that did not see the work, on Opus at high effort. Find a path by which a change whose request may have left can be sent
again or cancelled. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS15a | second look at the transitions of the journal (a change sent twice or lost) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS15a'` |
```
