# Review of TADSS15a: The journal's transitions

Two problems found and fixed: one in the code (medium), one in a test (low).

Changed after the full run: packages/server/src/advertising/changes/journal.ts, packages/server/test/advertising/changes/journal.test.ts

Also changed: one line each at the end of `docs/DECISIONS.md` and `autobuild/FABLE_OWED.md` (the "Fable owed" line of the brief). No
frozen contract file changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Problems

1. **Medium: a change that was still being sent could be made ready again as "not done".** `noteUnapplied` also took a row in
   `sending`, and it always clears `open_step`. A read-back that ran while the worker still held its claim would have put the
   change back to `ready` without its step in doubt, and a second worker could have claimed and sent it beside the first. By
   Q41.1150 `sending → ready` is for `again` only, and `noteUnapplied` is never for an `again`. It now throws `JournalError` for a
   row in `sending`; the row goes to `unknown` first. An older attempt still gets null. New test: "a change that is still being sent is
   not judged by a read-back, until it is in doubt". A line in `docs/DECISIONS.md`.
2. **Low: a test passed only after other tests.** "cancelOpen waits for a claim that is not committed yet ..." ran into its time
   limit when run alone (`-t`): on a cold pool the second transaction did not start while the first was open. `beforeAll` now opens
   three connections. The test also covers a change that moves from `waiting` to `ready` while `cancelOpen` waits: it is cancelled too.

## Looked for: a change whose request may have left, sent again or cancelled

- Every transition out of `sending` and `unknown`: the attempt is required and in the `where` of the update; a step in doubt blocks
  `ready`, `waiting` and `failed` until the caller says it is settled; no way leads to `cancelled` or `refused`.
- `ready` and `waiting` to `cancelled`, `refused`, `proposed`: half done, a cap with the key `cap`, and a row sent before are
  refused. None of the conditions can be null in SQL.
- The second read after an update that found nothing: it answers null or throws, and never writes.
- `cancelOpen` and `wakeWaiting` beside an open transaction that changed some of their rows (throw-away test, removed): every row that
  still qualified was updated, none was missed.
- Set back, `moveOne` (audit and event), the set columns per state against the constraints of 4112: right.
- The builder's seven deviations: right, and each is written down. `sending → unknown` must keep `open_step`, as TADSS17 needs it.

## For later steps

- **TADSS10c, 16, 17: the journal does not know that a finished step makes a change half done.** A row with a finished changing step in
  `steps` but `partial` false can go to `ready` and then be cancelled, and its money stops counting (tried: it is cancelled). It
  cannot be checked here, because `steps` also holds reads. So the transaction that records a changing step which is not the last
  must set `partial` true in the same write, for end days per ad group as for `open_group`.
- **TADSS17:** move a row from `sending` to `unknown` before `noteUnapplied`; out of `sending` it throws.
- **TADSS16:** `error_message` holds at most 1,000 characters (4112). A longer text breaks the recording transaction, so cut it first.

## Commands run

- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/journal.test.ts`: 67 passed, ok. The same file
  with `ERP_TEST_ENV=split` and with `LOGS_TEST_FLAG=v2`: 67 passed each.
- `pnpm vitest run packages/server/test/advertising`: 7 files, 193 tests passed.
- `node autobuild/steps/phases.mjs`: typecheck, lint and check exit 0.
- `tads-checks.mjs free`, `scope`, `attacks --step TADSS15a`, `owed TADSS15a`: ok.
- The full `pnpm verify` was not run (contract section 1: a reviewer does not).
