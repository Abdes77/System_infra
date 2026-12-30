# TS10BS16b · an import and an AI reply that meet a moving type repeat nothing and cost nothing

**When:** after the fourth merge of `main` (`bb55015c0`, `autobuild/reports/TS10B.merge4.md`): TS10A and TS10S are in this
branch. If `autobuild/archive/TS10A` or `autobuild/archive/TS10S` is missing, change nothing and report `STATUS: BLOCKED`.
Migrations 3300, 3301 and 3310 never change.

## Outcome

When a type starts to move in the middle of `records.importCsv`, the answer says which rows were written and which
were not, so sending the rest again makes no duplicate. An AI reply to a conversation whose message type is moving
waits without calling the model.

## Gate note (`docs/DECISIONS.md`, "TS10B plan, 29 December 2026")

The gate runs this step's own checks, `node tools/verify.mjs --only typecheck`, `lint` and `check`, and the complete test
suites of every package this step changed, with the isolation suites. No step makes a full `pnpm verify` (5,392 s here on
29 December): TS10BS35 does, once. Last, when all else under "Done when" passes, run

    node autobuild/steps/ts10b-suites.mjs TS10BS16b

in the background with `timeout` 7200000, then wait. It finds the folders itself and leaves a proof under `.tmp/`; the gate
takes that proof while the code is the very same, so change no code after it. A test that fails: fix the cause when it is
yours; run a file you did not touch alone, and when it passes alone, name it in the report and run the command again.
`pg_ctlcluster 16 main start` before any database command; leave no process of yours running. **A reviewer** who changed
something runs this step's tests and the three `--only` commands; the gate then runs the suites on the changed code.

## The work that is there

This step was begun as `TS10BS16a` before the fourth merge of `main`; nothing of it was proven or reviewed.
`autobuild/handoff/TS10B/TS10BS16a-work.patch.gz` holds it. Use it as a source and judge every line; it does **not** apply
as a whole. `gzip -dc <file> | git apply --include='<path>' -` works for `docs/API.md`, the two files of
`packages/api-contract/src`, `reply/job.ts`, `callers.test.ts` and `support.ts` (tried on the merged tree). By hand:

- `procedures/csv.ts`: `main` rewrote the loop (`importRow`, `again`, `onVersion`). See "The import" below.
- `packages/records/src/index.ts`: one line, the export of `isMoving` beside its neighbours of today.
- `docs/DECISIONS.md`: its two lines, corrected, at the end of the section of track TS10B.

What the merge did already: the refused procedure as `RECORD_TYPE_MOVING` on every path, the assistant's too
(`retryRefusal`), with its sentence in the import dialog, the inbox and the meetings; `refuseWhileMoving` in the new
writers of documents. Not to be built again. Nothing of this step's own two behaviours is in the tree.

## Read

- `packages/server/src/procedures/csv.ts` (its head comment and `importCsv`: `importRow`, `again`, the loop over the rows),
  `packages/server/src/procedures/csv-import.ts` (`rowErrors`, which throws what it does not know)
- `packages/server/src/inbox/ai/reply/job.ts` (the head comment, `runReply`, `REPLY_MOVING_WAIT_SECONDS`, `giveUp`,
  `againAfterMove`); `packages/server/src/inbox/records.ts` (`inboxRecords`); `packages/server/src/schedule/book.ts`
  (`finish`: the hold of a caller is given back when the booking type moves)
- `packages/records/src/store/placement.ts` (`isMoving`, for use inside a tenant transaction)
- `packages/server/test/records-moving/{api,jobs}.test.ts`, `support.ts`: "any procedure that writes a record answers
  it, not only records.*" and "a reply is not recorded as failed nor handed over..." (TS10BS02)
- `packages/api-contract/src/contract/records.ts` (`importCsv`), `packages/api-contract/src/errors.ts` (the comment on
  `RECORD_TYPE_MOVING`); `docs/API.md`, the same sentence

## Owns

- `packages/server/src/procedures/csv.ts`, `packages/server/src/inbox/ai/reply/job.ts`;
  `packages/i18n/locales/{en,ar-XB}.json` (one key);
  `packages/records/src/index.ts` (one export, `isMoving`, if it is missing)
- `packages/server/test/records-moving/callers.test.ts` (new), `support.ts`
- the two comments in `packages/api-contract/src` and the sentence in `docs/API.md` named under "Read";
  `docs/DECISIONS.md`: lines `- TS10BSnn: ...` at the end of the section of track TS10B

## Do not change

- Frozen test files; `rowErrors` and the job `records.import`, which writes each row under a command id and is safe
  already
- Existing cases of `records-moving/`; the wait of 60 seconds and what `giveUp` does; `schedule/book.ts`

## Interfaces

No package search: platform-specific.

**The import.** `importCsv` writes up to 200 rows one by one, each in its own change and without a command id. A
`RecordTypeMovingError` at row 80 answers 503 with `Retry-After` today; a client that sends the file again as told
writes the first 79 rows twice. Now:

- When at least one row of this call was **written** before the error, the loop ends there and the call answers its
  ordinary 200 result: `created` and `updated` as they are, `failed` with every row that was not written from the
  refused one on (blank rows not counted), and for each of them, up to `IMPORT_MAX_ERRORS`, an error `{ row, field:
  null, message: 'record_type_moving' }`. `message` is a free reason code in the contract, so no schema changes. The error can come out of
  `importRow` at its first try and out of `again`, which writes a row once more after a publish: both ends are the same.
  `importRow` counts a row as failed before `rowErrors` hands an unknown error on, so look for the move before that count,
  or the refused row counts twice. As for `schema_changed` beside it, the reason is named even when the rows before filled
  the list (`found.length` cut to one place less). `schema_changed` itself stays as it is.
- The import dialog has a sentence for every reason of a row since the merge: add `records.list.csv.issue.record_type_moving`
  to `packages/i18n/locales/en.json` ("Not saved yet: these records are being reorganised. Import these rows again in a few
  minutes.") and run `pnpm i18n:test-language`. It is a text of an existing block; no other change of a screen.
- When nothing was written yet, the error goes on as today: 503, and the whole file may be sent again. A dry run
  writes nothing and never meets the error.

**The reply.** `runReply` learns of the move only when it writes the answer, after the model call, so each try costs
one call of the tenant's daily limit. Before the claim (step 3 of the head comment) it asks, in one `ctx.db.read`,
whether the type of the inbox messages or that of the conversations is moving (`isMoving`); if so it answers `{ again:
{ afterSeconds: REPLY_MOVING_WAIT_SECONDS } }`: no lease, no presence, no model call, nothing written. Where the ids
of the two types cost another read, use the bindings the job has or loads anyway, moved up, not a second load. The
rule after the commit stays for a type that starts to move during the call. An answer that needs no model (a stop
word) stays as it is. The types only a tool of the turn writes (a booking) are not asked about: most turns book
nothing, and a move back would hold up every reply for minutes. Such a refusal goes on ending in `againAfterMove`:
60 seconds, the lease and the hold given back (two cases of `jobs.test.ts`, which the gate asks for by title).

The tests run on `test` with a real placement row in `switching`, written as the migrator with no platform row (as
`packages/records/test/move/refused.test.ts` does it on `moved`), or with the thrown error of `support.ts` where the
move must start in the middle; purge the tenants.

Titles starting as written: "an import stopped half way names the rows it did not write, and sending those again makes
no duplicate"; "an import refused at its first row answers 503 and wrote nothing"; "a reply to a moving type costs no
model call"; "the same reply is given once when the type is back".

## Done when

- `pnpm test packages/server/test/records-moving packages/server/test/csv packages/server/test/inbox` passes, with
  every title above, the old cases unchanged
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `node
  autobuild/steps/ts10b-suites.mjs TS10BS16b` exits 0

## Out of scope

- The job `records.import`.
- Screens (part 59, tracks TUI20 and TUI24): no change under `apps/` or `e2e/`, no new browser test; no limit raised, no
  test or check made weaker or skipped.

## For the reviewer

Count rows by hand for an error at the first, a middle and the last row, with blank and invalid rows before and after
it: created, updated and failed must add up to the rows that are not blank. In the reply, check that no lease is left
behind and that a tenant without an inbox binding still ends quietly.
