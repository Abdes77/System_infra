# TS10BS28d · an export proves that it holds the operation before it writes to its unfinished file

From the review of TS10BS28 and the build of TS10BS28c; the chain session gave the repair to this track (31 December 2026).

## Outcome

`packages/server-admin/src/lifecycle/export.ts`: a worker that stood still while another one took the operation over never touches the unfinished file
(`<key>.pending`) the next holder is writing. Today `openWriter` (local store: it cuts the file to the position of the late worker) and the checkpoint of
the writer (S3: it puts the object) come before `save()`, which is what proves the lease. `archive.ts` has the guard: `hold()` saves first when half
the lease or more is over. An export gets the same.

And a worker of a release with another `EXPORT_RULE` can no longer reach the file of this one at all: the file of an export carries the rule in its name.
Today both rules use one key, so an old worker that finishes late writes over a finished export (`bytes` and `sha256` then no longer match, and the file may
hold what the new rule leaves out), and the start over has to remove a file it cannot be sure of.

## Read

- `packages/server-admin/src/lifecycle/export.ts`: `run` (`append`, `commit`, `save`), `finish`; `writer.ts`; `ops-store.ts` (the two stores)
- `packages/server-admin/src/lifecycle/archive.ts`: the comment and the calls of `hold`; `tick.ts` (the claim, `checkpoint`, `LIFECYCLE_LEASE_MS`)
- `packages/server-admin/test/export-delete/other-rule.test.ts` and `moved-types.test.ts` (how a late worker is played)
- `packages/server-admin/src/procedures/lifecycle.ts`: the download of an export (`export_expired`)

## Owns

- `packages/server-admin/src/lifecycle/{export,ops-store}.ts`; `procedures/lifecycle.ts` only for the key it accepts; `tick.ts` only when the runner cannot know the age of its lease without it, and then said in the report;
  one test file in `packages/server-admin/test/export-delete`; lines `- TS10BS28d: ...` in the section of track TS10B in `docs/DECISIONS.md`;
  one line TS10B-F7, closed by this step, in `autobuild/FINDINGS.md`

## Do

1. The tests first, and see the first one red: "a late worker of an export leaves the unfinished file of the next holder as it is" (local store and fake
   S3 store; at the open of the writer, at a later unit and at the finish). Then the guard. No second mechanism beside `hold()`'s: share it when that
   needs no change of `archive.ts`, else the same rule in a few lines.
2. "an export whose file is gone says so and can be made again": a `done` export whose file is not in the store answers `NOT_FOUND` `export_expired`
   at the download, never a link to nothing, and a new export of the tenant can be asked for and ends with a file. Write in the report what the person sees.
3. The rule in the name: `exportKeyOf` gives a key with `EXPORT_RULE` in it, under the same prefix of the tenant, so that the deletion of a workspace finds
   it. A `done` export of the present rule under the old name stays downloadable and is expired as before; an operation of the present rule begun under
   the old name ends right. The start over from another rule then removes nothing before its own file is finished; what the other rule left (finished
   or `.pending`) is taken away afterwards or by the expiry, never later than today. The length check of `finish` stays. Tests, red first where they can be:
   "a late worker of another rule never writes over a finished export" and "an export finished under the old name is still downloaded and expires".
   If this turns out to need a change outside `Owns` other than `ops-store.ts` and `procedures/lifecycle.ts`, stop and report `STATUS: BLOCKED` with the reason.
4. The guard must not cost a write per page: say how many more checkpoints an export of many pages makes (none while the lease is young).

No package search: the step is specific to this platform.

## Do not change

- `archive.ts`, `retained.ts`, migrations, contracts, frozen test files, any existing assertion; nothing under `apps/`. A fault you see in them that is
  still open goes into your final message only, not into a file: this repository is public.

## Done when

- `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/lifecycle/export.test.ts` passes with the four titles
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; last, `node autobuild/steps/ts10b-suites.mjs TS10BS28d` exits 0 (in the
  background with `timeout` 7200000; no code changes after it). No full `pnpm verify`: the session sees to it.

`pg_ctlcluster 16 main start` before any database command; leave no process of yours running.

## For the reviewer

Go through every call that writes, cuts or removes a file of an export: which write of the holder came before it, and how old can it be?

## A refused command (chain F, 31 December 2026)

When the permission control refuses a command, do not make the same change by another way, not even when it looks harmless. Leave it out and go
on with what does not need it; when the step cannot be done without it, stop with `STATUS: BLOCKED`. Name the refused command and the reason given in
the report. The session decides.
