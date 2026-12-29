# Review of TAS5S07r

One problem found and repaired.

## Found and changed

1. **Medium, correctness: a busy database could end a copy for good.** `contentsOf` in `packages/server/src/share/send.ts` took every unknown error on the last attempt as the end of the share. `TenantBusyError` (every database place of the workspace is taken for the moment) is not a failure for `@erp/jobs`: it queues the run again and uses no attempt. On the last attempt the share was nevertheless ended `failed`, `copy_failed`, all addresses `cancelled` and the sender told that nothing was sent. Now the error goes through to the runner and the share stays `queued`, as `import-schedules/fire.ts` does.
   - Test: `ends no copy because the database of the workspace was busy, also on the last attempt` in `packages/server/test/share/send.test.ts` (the share stays queued, nobody is told, the next run mails it once).
   - One line in `docs/DECISIONS.md`.

## Checked, no change

- Take, send, record against the table of the brief: lease and row lock, the guard of record and release, the first claim that never moves, 23 hours and eight tries, `keyTaken` on a take-up only, release only after 429 or 5xx, the last attempt, the order of steps 1 to 6, `again` against the queue's attempts, the one end in `ctx.commit`.
- Rights: new caches for each run, `permissionsVersion` with the attributes, `exportAccess` as the only rule, a link without either check, the last line of the copy.
- Privacy: audit rows and events hold ids, counts, audience and status only; no address, title, note or screen in an error text of this step.
- The deviation in `packages/server/test/email/union.test.ts` is right: the test lists every caller of `sendEmail` and asks for a new entry; no case was loosened. The brief's words "passes unedited" are therefore not met to the letter.
- The deviation that a share whose addresses are all final ends `done` without the check of the rights: nothing would be stopped by it.
- No stub, no `cut` in `src`, no registration of the job, no migration, no new dependency, no copied file, no duplicate of existing code.

## Left as it is

- On the last attempt a `sendEmail` that failed before the provider was asked (`unavailable`, a busy database among the causes) is `unconfirmed`, though that mail is not out. The brief says so ("every other `unconfirmed`"), and the code does not tell the two apart.

Frozen contract files changed: none, neither by the step nor by this review.

## Commands

- `pnpm test` of `share/send.test.ts`, `share/copy.test.ts`, `share/crash.test.ts`: 3 files, 95 tests passed.
- `pnpm test packages/server/test/email packages/server/test/notifications packages/server/test/comments packages/server/test/limits/import-job.test.ts`: 35 files, 470 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify`, after the last change under `packages/`:

Verify: exit 0 in 1919 s
