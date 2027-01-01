No changes needed.

# Review of TAS1S02c · The stored turn

No file of the step was changed. No frozen contract file and no path of "Do not change" is in the diff.

## What was checked

- **Two calls on one turn** (read at each statement, and by test): every write by a lease goes `lockTurn` (`for update`), then an `update` that names state and lease again and throws when it changes no row. `cancelTurn` and `lockLeft` are the only two without a lease, and both lock first. `owesEnd` and the count of leases are statements of their own after the lock, so they see what the other call committed.
- **The clock**: `now()` is the start of the transaction. After a wait it is too early, which makes a lease look longer held and a turn look younger, so the takes, `lockLeft` and `freeForMs` refuse rather than allow. The one case the other way is the cancel that waited, named in the builder's report (its place is free earlier by the length of that wait). Accepted: small, and no write depends on it.
- **Lock order**: the lock on tenant and user comes before a turn only in `insertTurn` and `takeLease`; nothing takes it after a turn. `takeLease` skips a locked row.
- **Users and tenants**: every statement on a turn names the tenant, and the user except in `isTrue` and `fits`, which are asked about a row already found for its user (`hasRoom` relies on its caller for that). A colleague's id and another tenant's answer like an unknown one; the insert is `on conflict do nothing`.
- **Texts**: audit detail and event hold ids, state, code and numbers. Errors of SQLSTATE class 22 and 23 are replaced; others lose `parameters` and `args`, which postgres 4.2.0 defines as configurable, so the deletion works on real errors too.
- **Budget**: each constant and edge against the brief; the token usage of the model adapter counts the cached input in `input`, as `microUsdOf` and the token limit expect.
- **The nine points of the brief, the text about archives, the test of 4611 and 4613, the deleted draft folder, the DECISIONS lines**: all there.
- **Reuse**: no second implementation found. Moving `storableJson` to `packages/server/src/storable-text.ts` leaves one copy, and the function is unchanged.

## Do the tests see a fault

I broke `store.ts` in 16 places, one at a time: no `for update` in the cancel, in `lockLeft` and in `lockTurn`; no check of the live lease in `lockLeft`; past expiry ignored there and in `takeLease`; the time of a cancel moved by its end; `cutSteps` ignored; a stored overflow lost; the state of a cancelled turn overwritten; `parts` not measured; a cancel that never or always empties; `owesEnd` without its conversation; a release that keeps the lease; one lock for all users of a tenant. Each made at least one test of `turn-store.test.ts` fail. The file was put back and compared byte for byte; only its file time is newer than the builder's log.

## Commands

- `npx vitest run` on `turn-store`, `turn-budget`, `assistant-turns-table`, `tenant-tables` and `server-admin/test/boundary/audit`: 5 files, 185 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, as the brief says; the builder's log ends `VERIFY-END exit 0 in 2079 s`.

## For later steps (no fault here)

- S03c must write `EMPTIED` at the end of a cancelled turn, or `leftTurns` finds it again each time; its `limit` with the oldest first would then hold back newer turns.
