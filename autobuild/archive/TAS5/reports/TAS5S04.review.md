# Review of TAS5S04

One problem found and fixed, in a test. The code of the step was not changed.

Verify: exit 0 in 1760 s

`Test Files 1578 passed | 26 skipped (1604)`, `Tests 62341 passed | 48 skipped (62389)`. Nothing under `packages/` changed
after this run began.

## Found

1. **Missing proof of a "Done when" item (low; the code was right).** "With the row of `command_log` removed ... another kind
   is `key_reused`" was tested only with a link without mail against a mailed copy. Those two differ in the way as well, so
   the tests still passed with the kind comparison taken out of `createShare`. Without that comparison, a copy sent with the
   command id of a mailed link would be answered with the link once the log has forgotten the command.
   Changed: a new test in `packages/server/test/share/store.test.ts`, "tells a mailed link from a copy, with the log and
   without it". It fails without the comparison and passes with the code as built.

## Checked

- **Brief:** order in `validate` (lock, claim, replay, row by command id, count), states, expiry, events with ids only, the
  members of each audit row, `openableShare` with `isMember` last, `revokeShare` under `for update`, `noteOpen` reading
  before it writes, ids that are no UUID, the tenant named in every statement.
- **Races:** the same command from two people, with and without its log row, is settled by the key of `command_log` and then
  by the row, never by the unique index.
- **What leaks:** PostgreSQL's row detail is dropped for SQLSTATE classes 22 and 23; refusals name a path and a code.
- **Tests:** ten faults put into `store.ts` one at a time, each put back: owner, kind and way in the replay, a share that is
  gone, the limit, the moment of expiry, the owner in `revokeShare`, `sending` in `alreadySent`, membership, PostgreSQL's
  detail. Nine were caught before the change, the tenth (kind) is caught now.
- **Later steps:** read against the briefs of TAS5S07, S08, S10 and S11; no conflict. After S08 empties the recipients of an old
  share, a repeated `revokeShare` answers `alreadySent` 0; the first time stays (a line in `docs/DECISIONS.md` says it is
  counted anew). TAS5S10 should list `too_large` and `too_long` among its refusals if they can reach it.
- **Rules:** no copied file, so no row in `THIRD_PARTY.md`; no new dependency; no migration; no frozen contract file changed;
  nothing outside "Owns" but the lines in `docs/DECISIONS.md`.

## Commands

- `pnpm test packages/server/test/share/`: `Test Files 2 passed (2)`, `Tests 57 passed (57)` (store 46, addresses 11).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- PostgreSQL was running when the review began and is left running; nothing else was started that still runs.
