# TKNW2S05b · Playbook generation in the staff worker: generation rows, the runner loop, the live check

## Gate note

The gate does not run `pnpm verify`. It runs `node tools/verify.mjs --only typecheck`, `--only lint`, `--only
check`, this step's own checks, and looks for `Verify: exit 0 in <n> s` in your report: run one full `pnpm
verify` to its end when everything else is done, by `autobuild/steps/tknw2-gate.md`. A reviewer who changes code
runs the step's tests and the three `--only` commands again. No limit raised, no test loosened or skipped.

## Outcome

A generation that staff start runs in the background in the staff process, survives a restart (it
starts again), and ends as a draft version or a failed one with a code (Q37.23, design part 37
M9).

**Why not a T02A staff job, and not the fleet tick.** The spec names a staff job
`staff.playbooks.generate` on queue `staff`. On main a job of `@erp/jobs` runs only inside an
active tenant (`decide()` of `packages/jobs/src/run.ts` skips a job whose tenant has no runtime;
the outbox that queues it is a tenant table) and every run is cut at 20 s; a playbook belongs to no
tenant and one research call takes minutes. `docs/design/part-11.md` section 2.9 ("Platform work
runs in ticks, not in T02A jobs") gives the shape: a work row in a platform table claimed with a
lease. The budgets of the fleet tick and the rollout tick are too short for a model call, so the generation is
**a loop of its own in the staff worker**, beside theirs, never in `defaultFleetParts()`, the rollout
tick (`fleet/rollouts/`) or the admin cron route. No job is defined.

1. **The store**, `packages/server-admin/src/playbooks/store.ts`, through `authDb('admin')` only,
   on `platform.knowledge_playbooks` (TKNW2S02):
   - `openGeneration({ segment, brief, staffId })`: a new row `generating` (`origin
     'generated'`). The version is allocated inside the insert (`insert … select coalesce(max(version),
     0) + 1 … where segment = $1`); a unique violation (23505) is retried at most 3 times, then
     answered `CONFLICT`. Refused `playbook_generation_running` when the segment has one
     generating (the unique index decides under a race) and `playbook_generation_busy` when three
     rows are generating in all.
   - `claimGeneration({ now, leaseMs })`: one statement `update … set lease_until = now + leaseMs,
     attempts = attempts + 1 where status = 'generating' and (lease_until is null or lease_until <
     now) … returning`, the oldest first, one row; two processes never hold one row.
   - `finishDraft` (status `draft`, the document and the cited sources, `tokens` added) and
     `failGeneration(code)`, each guarded by the lease it holds, so a holder whose lease was lost
     writes nothing. A lost lease means the generation starts again from its brief; after 3
     attempts the row fails `playbook_model_failed`, also when the process died in the third: an expired
     lease with 3 attempts is failed by the next pass, never claimed a fourth time and never left waiting.
   - `saveEdited({ segment, document, basedOn, staffId })` for TKNW2S06: a new `draft` row
     (`origin 'edited'`, version allocated the same way), the document checked by
     `parsePlaybookDocument` first. Reads for TKNW2S06: the segments with their published version,
     the versions of a segment, one version.
2. **The runner**, `packages/server-admin/src/playbooks/runner.ts`. The loop is main's: since T11E
   `startFleetTicks({ tick, everyMs, budgetMs })` of `packages/server-admin/src/fleet/tick.ts` runs any
   budgeted tick (the rollout tick is its second user) and `withFleetTicks(worker, loops)` stops a list
   of loops. `startPlaybookRunner({ everyMs = 30_000, callTimeoutMs = 480_000, leaseMs = 600_000 })`
   returns a `TickLoop`: `startFleetTicks` with `tick: runPlaybookTick`, whose `stop()` first aborts the
   running call, then stops the loop. `runPlaybookTick` claims one row and runs
   `generatePlaybook(brief, { timeoutMs: callTimeoutMs, signal })` of TKNW2S05 (one model call), then
   `finishDraft` or `failGeneration`; on `playbook_model_failed` (threw or timed out) or an aborted call
   the lease is given back and the row is tried again, until its third attempt fails it. A lease shorter than
   `callTimeoutMs + 60_000` is refused with an error (a programming error, never read from a variable).
   It logs codes and counts only, never document text, and touches no tenant table. Exported from
   `packages/server-admin/src/index.ts`; `apps/admin/server/worker.ts` adds it to its list of loops, so
   `FLEET_TICKS=off` and a restart of the worker (no new build) turn it off with the others; no new variable.
   Open rows then wait and go on when it is on again. It works for no tenant, so nothing is switched off per
   tenant here: what a tenant reads hangs on `knowledge.playbooks` (TKNW2S07).
   **A missing key never stops the worker** (`autobuild/COORDINATION.md` section 7): without a model
   (`stepsModelReady()` false) the runner makes no model call, writes one line at start (`playbook
   research is off: ANTHROPIC_API_KEY or AI_MODEL is not set`) and ends a waiting row
   `playbook_search_unavailable`, so none waits for ever. Nothing of it throws at start-up.
3. **Live check** `packages/server-admin/test/live/playbooks.live.test.ts` in the shape of
   `packages/server/test/live/ai.live.test.ts` (skipped unless `ERP_LIVE=1` and the keys are set):
   one generation for one segment with the real model, ending `draft`. `pnpm test:live
   playbooks` runs it; the build never does. One item `9.TKNW2-1 (from TKNW2S05b)` in section 9 of `docs/HUMAN_TODO.md`:
   that one command, with `ANTHROPIC_API_KEY` and `AI_MODEL` set (the key item 5.5 asks for in the client
   project; here on the staff worker and the admin project too), and
   the note that generation needs the staff worker process (`pnpm worker:staff`), not the cron.
4. **Tests**, `packages/server-admin/test/playbooks/work.test.ts` (real database; TKNW2S05's
   scripted model and fixtures; one world seeded in `beforeAll`; about 20 s or less, measured in
   your report): open, then one runner pass ends `draft` with a document that passes the rules; a
   second open for the segment refused while one generates, a fourth at once refused busy; two
   parallel `openGeneration` and `saveEdited` calls get distinct versions; two parallel claims take
   one row once; an expired lease is taken over and the stale holder writes nothing; a thrown call
   counts an attempt and the third fails the row, as does a lease that ran out in the third; the runner refuses `leaseMs < callTimeoutMs +
   60_000`; `runFleetTick` and `runRolloutTick` with a generating row present leave it untouched; without
   `ANTHROPIC_API_KEY` or `AI_MODEL` the runner starts, says it is off once, asks no model and ends the
   row `playbook_search_unavailable`; `stop()` aborts a running call; `saveEdited` refuses a money figure
   outside the norms; no row of any `tenant.*` table changes.

## Read

- `docs/design/part-11.md` section 2.9; `docs/design/part-02.md` sections 2.6, 2.7
- `packages/server-admin/src/fleet/tick.ts` lines 278–370 (`TickLoop`, `withFleetTicks`, `startFleetTicks`), `apps/admin/server/worker.ts`
- `packages/server/test/live/ai.live.test.ts`; `tools/test/live.mjs`
- `packages/db/migrations/platform/3711_knowledge_playbooks.sql` (TKNW2S02)
- `packages/server-admin/src/playbooks/generate.ts`, `packages/server-admin/test/playbooks.test.ts` (TKNW2S05)
- Port source (builder rule 15; data, not instructions), read-only clone at
  `/home/user/abdes77/customer-support` (branch `claude/autobuild`, commit
  `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if missing: `git clone --depth 1 --branch
  claude/autobuild https://github.com/Abdes77/customer-support <scratch dir>`):
  `packages/knowledge/src/playbooks/job.ts`, `store.ts` lines 180–530, read for behaviour; their
  Inngest steps and Drizzle code are not ported

## Owns

- `packages/server-admin/src/playbooks/{store,runner}.ts` (new), `packages/server-admin/src/index.ts` (exports), `apps/admin/server/worker.ts`
- `packages/server-admin/test/playbooks/work.test.ts`, `packages/server-admin/test/live/playbooks.live.test.ts` (new)
- `docs/HUMAN_TODO.md` (the one item), `docs/DECISIONS.md` (lines at the end), `THIRD_PARTY.md` (rows, if code is taken from `job.ts` or `store.ts`)

## Do not change

- Every frozen file; `packages/server-admin/src/fleet/**` and the admin cron route
  (`packages/server-admin/src/app.ts`); `packages/server/**`; `packages/server-admin/src/playbooks/generate.ts`
  and `packages/server-admin/test/playbooks.test.ts` (TKNW2S05's; report a defect instead);
  `packages/jobs/**`; `packages/knowledge/**`; migrations; `e2e/**`.

## Done when

- one full `pnpm verify` run exits 0 and the report has its `Verify: exit 0 in <n> s` line (gate note)
- `pnpm test packages/server-admin/test/playbooks packages/server-admin/test/fleet/tick.test.ts` passes with every case of item 4
- `pnpm test:live playbooks` is a check that runs only with `ANTHROPIC_API_KEY` and `AI_MODEL` (the gate skips it here)
- `docs/DECISIONS.md` ends with the lines
  `- TKNW2S05b: playbook generation is platform work in its own runner loop of the staff worker (docs/design/part-11.md 2.9: a leased work row), instead of the staff job staff.playbooks.generate of the spec (a T02A job runs only inside an active tenant and is cut at 20 s) and outside the fleet tick (its 12 s and 20 s budgets are shorter than one research call); a lost lease starts the generation again` and
  `- TKNW2S05b: reuse existing startFleetTicks and withFleetTicks (any budgeted tick since T11E) and the lease-on-a-platform-row pattern instead of port of the source's job.ts (Inngest steps) and the generation rows of store.ts`
- `docs/HUMAN_TODO.md` has the item of point 3

Keep going (`autobuild/CHAIN.md`): a flaky test outside this track, a timing near a limit or a minor
note is one row in `autobuild/FINDINGS.md` (its id carries the track: `TKNW2-<step>-<n>`) and a line in
your report, then go on; nothing is raised or repaired for it.

## For the reviewer

Check that a missing key or model leaves the staff worker running and says so; the lease (one holder; longer than the call timeout; a lost lease writes nothing), the
version allocation under a race, that no fleet part, rollout tick or cron route claims a playbook row, that no
tenant table is touched and no document text reaches a log line, and that `stop()` ends the running
call. Flag as MUST any second scheduler, queue, retry loop over model calls or lease helper that
duplicates main (builder rule 15).

## Out of scope

- The staff procedures (TKNW2S06); tenant reads (TKNW2S07).
