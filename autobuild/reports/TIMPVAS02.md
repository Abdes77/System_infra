STATUS: DONE

# TIMPVAS02 · The connectors `airtable_signin` and `airtable`

The step's own work and its own checks are complete. **The full `pnpm verify` is not green**: it ended with exit code 1, red in four files outside the track, and is still to be repeated (section "Full verify"). The plan's last check, which reads that run, therefore fails today.

## What exists

- `packages/server/src/connectors/types/airtable.ts`: both entries, `airtableOperations({ header })`, `airtableProblem`, `readError`; one line in `types/index.ts`.
- `packages/server/test/intake/sources/airtable-connector.test.ts`: 86 tests in the nine describes.
- Lines in the shared lists: two feature keys, `KEYS` and `KEYS_WITH_OAUTH`, the contract list and its title, labels in `en.json` with `ar-XB.json` made by the house command, `.env.example`.
- Four `- TIMPVAS02:` lines in `docs/DECISIONS.md`.

## Done when

- **The nine describes**: the gate's own command (connector, fake, registry and contract tests): exit 0; 162 tests, 162 passed, none skipped. `registered`, `operations`, `inputs`, `offsets`, `refusals`, `sign-in`, `switches` (with `known gap: with the key of the token alone a connection is made, tested, and read by a workflow`), `secrets`, `only reading`.
- **Both keys off and in no plan**: tested in `registered`. The two shared tests have added lines only (the title of the contract test changes): the gate's line check, exit 0.
- **Type check of the test file** (the gate's `tsc` line): exit 0.
- **The three phases**: typecheck and lint side by side: exit 0, 47.7 s. `check`: exit 0, 79.7 s.
- **The other checks of the plan** (keys and head of the file, DECISIONS, held file, files outside the track): exit 0.
- **The full run**: ran to its end, red; see below.

Also run: the tests that enumerate connectors, features and texts (99 files, 2,756 tests): all passed.

Eighteen faults planted in the connector one at a time, each seen red, the file restored to the same blob: braces allowed in an offset; `~` not allowed; a base id without its end anchor; unknown inputs taken; size 101; the JSON text `null` taken as an empty answer; `returnFieldsByFieldId` left out; an odd offset ending the list; a spent month as `rate_limited`; the second form of a 429 unread; the vendor's body in the detail; a write scope; the client in the body; one key for both entries; the e-mail address given out; ids in an answer not judged; the query put together by hand; a revoke address.

One real fault came out of the first test run and is repaired: `readAnswer` gives `null` both for no body and for the JSON text `null`, so a 200 saying `null` would have been "no rows".

## Full verify, second run (added by the track session, 25 December 2026)

Verify: exit 0

Repeated by the track session on a fresh `erp_test`, with the lines of the gate note, nothing else testing beside it: exit code 0, 3,970 s, 97,002 tests, 96,939 passed, 63 skipped, 0 failed. Before it the independent review was done (one test strengthened, `airtable.ts` unchanged), so this run covers the review's change as well. The text above and the section below were written before this run.

## Full verify

**Red outside the track, and still to be repeated.** One run, with the lines of the gate note: exit code **1** (written to `.tmp/va-verify-TIMPVAS02.exit` as it was), 4,421.7 s, 97,002 tests in the result: 96,935 passed, 4 failed, 63 skipped. `airtable-connector.test.ts` and `kpi.test.ts` passed in it. No file of the gate's hash has changed since.

No second full run was started and I did not drop the database: the coordinator said by message that it starts those lines itself.

| Red file | Test and message | Alone afterwards |
| --- | --- | --- |
| `packages/server/test/isolation/experiments.test.ts` | `TAB1 attack 6: what A writes into its tests is in no platform table, ...`: `PostgresError: relation "pgboss_t_1798162746_13e6583d.bam" does not exist` | passed |
| `packages/server/test/support/staff-access-flow.test.ts` | `the staff export and configuration read stand in the log the admins read and export`: `expected [] to deeply equal ArrayContaining{…}` | passed |
| `packages/server-admin/test/audit-usage/audit-usage.test.ts` | `filters by action, object kind, actor and time`: `expected [] to have a length of 22 but got +0` | passed |
| `packages/server-admin/test/logs/logs.test.ts` | `date filters return the rows of both tables in the bounds, ids of any version`: with `to` 00:14 `expected [ …(3) ] to deeply equal [ …(9) ]` | passed |

The four files once alone: 4 files, 51 tests, all passed, 35.5 s. That run's setup applied 199 migrations to `erp_test`, so it ran on a **fresh** database; I did not empty it and do not know what did. So "green alone" was seen on another database than the red run's.

Does the cause of order 591 (`packages/db/test/id/id.test.ts` sets the year 2103) fit the three that compare ids or times?

- `staff-access-flow` and `logs`: **yes, seen**. The ids printed in their failures carry the time 2103-01-01T00:00.
- `audit-usage`: **fits, not seen**. Its failure prints no ids. It is the same filter with an upper time, which loses every row, and it ran between the other two (01:15:53, after 01:15:43, before 01:16:12).
- `id.test.ts` ran before all three, at 01:10:07. The result does not say which worker ran which file.

`experiments` is **not** that cause. The test lists all tables and then reads them one by one; the table that was gone lies in a scratch queue schema (`pgboss_t_…`). Most likely another test file dropped its own schema in between; I read that from the code and did not reproduce it.

Fake changes: none.

Existing code (rule 14): nothing generic is built here; the operations are small glue on our own connector contract, in the pattern of `pipedrive.ts`. The sign-in is the platform's own flow. Nothing was searched for or copied.

Deviations:

- `import_tables` answers `bad_answer` when the answer holds an `offset`. No page tells of paging there, so a list that goes on would otherwise be cut without a word. The brief does not name it.
- A base whose `name` or `permissionLevel` is no text is `bad_answer`; an unknown level stays as text, as the brief says.
- `createConnection` does not ask for `connectors.oauth`: a connection of `airtable_signin` can be made without it, but not signed in or called. This is today's behaviour of a closed file, for every OAuth connector.
- The describe `sign-in` seeds its own workspace with a role, because the gate's `tsc` line cannot type `test/procedures/support.ts` (it imports an `.mjs`). For the same reason "in no plan" is tested on the text of `tools/seed/platform.mjs`.
- The held `kpi.test.ts` was taken with `git checkout 66ed8d51b -- <path>`, as the brief says; I then took that one path out of the index with `git reset -- <path>`, so that it lies only in the working tree. Alone it passed (1 test). `origin/main` still had blob `1b9039da4` on 2026-12-25.

For later steps: tests that import `test/procedures/support.ts` or `test/permissions/support.ts` fail the gate's `tsc` line; TIMPVAS04a can seed as `sign-in` does here.

Skipped: none. No live check belongs to this step.
