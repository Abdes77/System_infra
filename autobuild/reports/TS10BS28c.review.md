# Review of TS10BS28c: an export of another rule starts over without removing a finished file

One problem found and fixed, with a test that failed before the fix. The builder's repair itself is right and stays.

## Found and changed

1. **SHOULD, fixed: the old rule's archive could still end as the new export.** `packages/server-admin/src/lifecycle/export.ts`, phase `finish`.
   - The start over looks for a finished file once, at its start. When none is there it goes on. A late worker of the other rule could
     finish its file after that look, for example while the new worker makes its branch. `finish` then took the old file for its own.
   - It was there before this step too, and on both stores.
   - Now `finish` takes a file under the key only when it has the length of the last checkpoint. Nothing is added to the file after that
     checkpoint, so the export's own finished file always has it. A file of another length is replaced by the new one.
   - The length is compared, not the content: the cursor holds no hash of the whole file. The removal at the start over therefore stays.

## Can the other restart (`movedAway`, TS10BS28) hand out an old finished file?

Not by itself. It happens only in the phase `tables`. A worker finishes a file only after its position `finish` was accepted, and from
there an operation of the same rule only ends; it never goes back to `tables`. A finished file could be under the key only after a start
over from another rule, as in the problem above, and the same fix covers it. This is from reading the code. The fix is tested for the other rule's
restart, not for the two restarts one after the other.

## Tests added

In `packages/server-admin/test/export-delete/other-rule.test.ts`, each on the local store and on the fake S3 store:

- "never hands out a file that its late worker finished after the start over". Red before the fix on both stores:
  `expected [ Array(1) ] to not include 'tenant/of_the_other_rule/00001.jsonl'`.
- "takes its own finished file when it stopped before the end of the operation". Not a red test: no test held this for the rule of this
  release, and the fix narrows exactly this case.

`docs/DECISIONS.md`: one line, "TS10BS28c (review)".

## Checked, nothing to change

- The checkpoint comes before the removal and keeps position and progress. A stop on either side of the removal comes back to the
  same place, and both sides are tested.
- The builder's main test fails without the repair, by the report's red run; it compares the file byte for byte in all five phases.
- An unfinished file of the other rule is begun anew, and its upload is ended at the finish.
- The brief's question, other places in `src/lifecycle` that remove a file before the lease is proven: the cleanup of an export reads
  the operation again and leaves a `done` one; the expiry takes only `done` ones past their days; the deletion removes exports only
  past its line; `abortRetainedFile` leaves a finished file alone. `archive.ts` was left out: it is repaired on another branch.

## Commands, all after the last change of code

- `node autobuild/steps/ts10b-tests.mjs TS10BS28c --min=40 ...` with both titles of the plan: exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0
- `node autobuild/steps/ts10b-suites.mjs TS10BS28c`: green in 954 s, exit 0
- Before the second test was added: `test/export-delete`, `test/lifecycle/export*` and `packages/server/test/export`, 96 passed
- Not run: the full `pnpm verify`. The brief leaves it to the session.

`autobuild/steps/ts10b-tests.mjs`, `autobuild/steps/ts10b-suites.mjs`, frozen contract files and migrations: not changed. No file was
copied from elsewhere. No command was refused.
