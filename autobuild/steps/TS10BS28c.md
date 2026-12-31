# TS10BS28c · an export of another rule starts over without removing a finished file

Finding TS10B-F6, from the review of TS10BS28; the chain session gave the repair to this track.

## Outcome

`packages/server-admin/src/lifecycle/export.ts`, `run`: an operation whose cursor holds another `rule` than `EXPORT_RULE` starts over. Today it
first calls `store.remove(exportKeyOf(operation))`, the key of the **finished** file (the unfinished one is `<key>.pending`), and only later writes a
checkpoint, which is what proves that this worker still holds the operation. A worker that stood still after its claim, while another one took over
and finished, deletes a file somebody can download. After this step starting over removes nothing, or removes only after a checkpoint that was accepted.

## Read

- `packages/server-admin/src/lifecycle/export.ts`: `run` from its start to the phase `tables`, the restart of TS10BS28 (`movedAway`), `finish`
- `packages/server-admin/test/export-delete/moved-types.test.ts`: the case "an export that starts over never takes a finished file, its own or another one"
  (how a late worker is played: a checkpoint that throws `lease_lost`)
- the tests of the other rule in `packages/server-admin/test/lifecycle/export.test.ts` and `test/export-delete`; the ops store (`openWriter`, `finish`)

## Owns

- `packages/server-admin/src/lifecycle/export.ts`; a test in `packages/server-admin/test/export-delete`; lines `- TS10BS28c: ...` at the end of the section of
  track TS10B in `docs/DECISIONS.md`; `autobuild/FINDINGS.md`: one line for TS10B-F6 at the end, closed by this step

## Do

1. The test first, and see it red: "an export begun under another rule starts over and never takes a finished file". A late worker with a cursor of another
   rule in a phase after `source`, whose checkpoint is refused, leaves the finished file byte for byte and the operation as it is.
2. The repair, as TS10BS28 did it: start over from the source and save; no removal. Look at what follows: a finished file of the old rule under the same key
   (a worker that died between finishing the file and the end of the operation) has to be replaced by the new one, and an unfinished one begun anew.
   Show both with a test; an existing case that asserts it stays as it is.
3. Say in the report what the red run printed.

No package search: the step is specific to this platform.

## Do not change

- Migrations, contracts, frozen test files, the restart of TS10BS28, any existing assertion; nothing under `apps/`

## Done when

- `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/lifecycle/export.test.ts` passes with the title above
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/ts10b-suites.mjs TS10BS28c` exits 0 (in the
  background with `timeout` 7200000; no code changes after it). No full `pnpm verify`: the session sees to it.

`pg_ctlcluster 16 main start` before any database command; leave no process of yours running.

## For the reviewer

Is there any other place in `packages/server-admin/src/lifecycle` that removes or replaces a file before the write that proves the lease?

## A refused command (chain F, 31 December 2026)

When the permission control refuses a command, do not make the same change by another way, not even when it looks harmless. Leave it out and go
on with what does not need it; when the step cannot be done without it, stop with `STATUS: BLOCKED`. Name the refused command and the reason given in
the report. The session decides.
