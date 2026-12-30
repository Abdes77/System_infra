# TS6DS07e · Jobs that meet the window: review

No changes needed.

Reviewed: `git diff e027de304744396097102456899ee54a2f165935 855fd858cc91e536834632b66f2cef08355d804c`, with
`packages/jobs/src/{registry,drain,dead,dispatch,schedules,worker,testing}.ts`, `packages/db/src/{tenant-db,write-path,queue}.ts`,
`packages/server/src/middleware/hosting.ts`, the experiments steps, and the handlers that catch errors or read `lastAttempt`
read around it; design 2.21.

Run by me, on the tree as committed:

- `pnpm test` for `packages/jobs`, `tick.test.ts`, `webhooks-closing.test.ts`, `part-32.test.ts` and `tenant-busy.test.ts`: 235 passed,
  0 failed, 3 skipped. `moving.test.ts`: 16 cases, slowest 0.7 s.
- The same area on the split layout (`ERP_TEST_ENV=split`), because three hand-made queues now name `main`: 16 files, 226 passed;
  then `packages/jobs` and the other test files that call `runJob`: 45 files, 549 passed.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0 each.
- Three faults planted in `run.ts`, one at a time, then undone: no check of the queue's database (2 cases red), no question before the
  handler (2 red), `n` not raised (12 red).
- No full verify, as the brief says for a reviewer who changed nothing. `ps -ef | grep -c "[v]itest"` prints 0.

## What was traced

- **The route a job is judged by.** `decide` reads `tenant_runtime` without a cache, so the 60 s route cache of `@erp/db` cannot make the
  target's queue skip its own event. The pointers on the target are written after the platform's route has changed.
- **Refusals.** All three errors are found at the same depth of `cause` as `hostingRefusal`; the event read, the handler, `ctx.commit`,
  `markEventDone` and `@settle` all end in `waitOf`. `failEvent`, `job.failed` and the reporter are only reached after it.
- **The question.** `commitChange` runs `hosting.enter` first and `validate` before `apply`, so nothing is written. The one registered
  pre-commit check (portal) passes a change that has no portal writer.
- **Loops.** The next key is queued before the running job completes. A refused loop only grows its number and never ends at another's
  key; `againOf` merges two loops afterwards. Queue `bulk` runs one job per tenant at a time.
- **The deviation for a scheduled loop on the old queue** is right: `runSchedules` picks tenants by the database of its queue, so the new
  database starts the loop.
- **Changed old tests.** The three cases of `webhooks-closing.test.ts` follow the decided behaviour and keep the stuck and send-again
  part. In `part-32.test.ts` (isolation) only `databaseId` was added; no assertion changed.
- No frozen contract file is in the diff. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Notes, not changed

- **Low.** `packages/server/src/import-schedules/fire.ts` (line 249) lets only `TenantBusyError` through on a job's last attempt. A
  hosting refusal there, after earlier real failures, writes one report; the commit that follows is normally refused too, so the job
  waits. Only when the window ends between the two is that firing given up. Older code, outside this step.
- **Low.** Finding 2 of the build report holds: a scheduled job without `loop` leaves one waiting job per interval of the window. It
  follows from `n + 1`, which the brief decides. I did not measure how many runs follow a long window.
- **Low.** While a tenant is remembered (60 s after a refusal), a job that only reads waits too, as the brief's rule for `decide` has it.
