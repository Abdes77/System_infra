# TVSP2S06d · KINB9 (`packages/server/test/inbox/ai/kpi.test.ts`): what one message costs, repaired, so p95 stays well under 8,000 ms on a slow runner

## Outcome

KINB9 no longer turns main red on a slow GitHub runner, because our part of the time is smaller, not
because less is asked. The target (8,000 ms), the 20 conversations (200 with `INBOX_KPI=1`), the batch of 10, the
5 s debounce and every check stay as they are.

**Readings on GitHub.** Red in run 51348231065: p95 8,217 ms (test phase 2,437 s); its second attempt 7,216 ms (1,940 s);
run 51364862495: 7,665 ms (2,579 s); usual 6,899 to 7,276 ms. Here 6,827 to 6,933 ms when quiet. 5,000 ms of it are
the debounce; about 1.9 s quiet and up to 3.2 s on a slow runner are ours, and only that part can shrink.

**What a sample is.** `inbox.message.stored` written (at the end of `inbox.ingest`) to the end of that conversation's first
`inbox.reply` run (`again`), plus the second run called directly (`turn`), plus 5,000 ms. Read in the code, to be confirmed
by your measurement: the test stages 10 messages, then `runJobsUntilIdle` (`packages/jobs/src/testing.ts`) runs
1. five passes with two ingests each: `interactive` allows two jobs of a tenant at once
   (`QUEUE_SETTINGS` in `packages/db/src/queue.ts`); a worker runs them side by side, the harness one after the other;
2. one empty pass (a fetch per queue and the dead queue), because it dispatches only when nothing is ready;
3. one dispatch of everything the ten ingests wrote (`dispatchOnce`): about five `record.*` events per message with two
   subscribers each (`workflows.trigger`, `formula.recompute`) and the stored events, over 100 `send` calls one by one;
4. five passes with two replies each, one after the other, and one `automation` job in each pass.
So the first message stored waits for the nine others, and the last one replied to for the nine replies before it:
with 20 samples p95 is the second slowest, which carries nearly a whole batch.

**1. Before any change**, take the readings: 5 quiet and 5 under load, and the parts of one batch (each ingest and its
steps 1 to 5, the empty pass, the dispatch and its number of sends, each reply run, `turn`; statements per part), with
temporary timing you take out again. Commands: "Readings" below.

**2. Repair what the parts say, largest first.** Candidates:
- **The harness, preferred.** Run the jobs of one fetch at once, as a worker's loops do, as an option of
  `runJobsUntilIdle` that this test sets. The default stays (about 85 files lean on the order of what ran). The option never runs
  more jobs of a tenant at once than the queue's own limit gives, keeps the order of the fetch in what it returns, and
  gets cases in `packages/jobs/test/` (two jobs overlap, a third of the tenant does not, a failing one leaves the other
  alone). Then the empty pass: skip it where the last pass already showed that nothing is ready; an `@settle` job
  that waits must never meet a second dispatch (the comment in `runJobsUntilIdle` says why).
- **The test file:** work inside the measured span that is not the product's (a cold module or schema cache in the
  first batch, statistics of tables that were empty when analyzed: `analyze` after the setup, as TVSP2S06 did for `lifecycle-sweep`).
- **The product, only when the parts show it, behaviour-identical:** reads repeated within one run of
  `packages/server/src/inbox/ingest.ts` (the same record read by `ensureLead`, `updateLead` and `receivedNotice`; the published
  schema and the binding per run) or `runReply`. A read that decides on a state another run can change stays where it
  is. The sends of `dispatchOnce` stay one by one unless you show the same result after a failure in the middle.
A cost in a guarded path (`packages/db/src`, `packages/records/src`, the queue) goes with its numbers under `For the chain session:`.

**3. Only when no repair of a cause brings enough**, another way of measuring: a `- TVSP2S06d:` line in `docs/DECISIONS.md`
says why, what the old reading counted that no customer waits for, and both readings on the same tree. The option above counts
as one too (it changes what the reading contains), so it needs that line in any case. The independent review judges it.
Never: a higher target, fewer conversations, a smaller batch, a part of the product's own time left out, best of several.

**Readings**, each into its own log, 5 or more of each kind, after `node autobuild/checks/clean-db.mjs`:
`pnpm exec vitest run packages/server/test/inbox/ai/kpi.test.ts > .tmp/tvsp2/s06d-<before|after>-<quiet|load>-<n>.log 2>&1`. For `load`
start `node tools/test/under-load.mjs --runs 200 --file tools/test/under-load.test.ts --name 'fails a run whose test failed'` in the
background, wait for its line `run 1/200`, take the five readings, then stop it with SIGTERM (it stops its whole load). This
load is heavier than a slow GitHub runner (about twice the quiet times), so a reading over 8,000 ms under it, before or
after, is a reading: it stands in the report and blocks nothing. Same machine, before and after close together, nothing else running.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources (tenant isolation, sign-in,
permissions, migrations, the apps, the K1/K2 measurements) are guarded for builders and reviewers alike
(`autobuild/checks/guards.mjs`). A cause found in a guarded path is not repaired in this track: write it under
`For the chain session:` in your report, with its numbers. No package script but `test` and `verify` may change
(`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the numbers would justify goes under
`For the chain session:` as well.

## Read

- `packages/server/test/inbox/ai/kpi.test.ts`; `packages/jobs/src/testing.ts`, `dispatch.ts`, `run.ts`; `packages/server/src/inbox/ingest.ts`
  (`ingestOnce` and below), `packages/server/src/inbox/ai/reply/job.ts` (`runReply`)
- `docs/DECISIONS.md`: `grep -n 'KINB9' docs/DECISIONS.md` (two earlier changes of this test, with their reasons)

## Owns

- `packages/server/test/inbox/ai/kpi.test.ts`, `packages/jobs/src/testing.ts`, `packages/jobs/test/` (new cases; not `worker.test.ts`)
- only behaviour-identical and listed: `packages/server/src/inbox/`, `packages/jobs/src/dispatch.ts`
- `docs/DECISIONS.md`: `- TVSP2S06d: …` lines at the end

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: sensitive product sources (`packages/db/src`,
`packages/records/src`, `packages/server/src/middleware` among them), `packages/server/test/isolation/`, TVSP2S06's layout, frozen contracts, the
count tool and its baseline, `package.json`, `.github/`, `autobuild/checks/`. You may not use git to commit, stash, switch or merge.
For the closing merge: main has changed `packages/jobs/src/testing.ts` (every fetch takes the tenants given, 240ddac41),
`ingest.ts` and `reply/job.ts` since; keep edits there small and look at main's version first (`git show origin/main:<file>`).

## Interfaces

- Consumes the layout of TVSP2S06. Provides a KINB9 with room, and perhaps a faster harness, for TVSP2S07.

## Done when

- `node autobuild/checks/s06d-report.mjs` passes. Lines: `Cost per message: …` (the parts, ms and statements, before and after);
  `KINB9 quiet: p95 median <ms> ms -> <ms> ms, max <ms> ms -> <ms> ms` and `KINB9 load: …` the same, as the logs say; beside the 5,000 ms
  both medians a fifth lower or more, and no quiet reading after the repair over 8,000 ms; `Repaired: <file>: <cause> -> <repair>, <s> s -> <s> s` per file (its own run);
  `Harness: …` (the option, or `unchanged`); `Measured otherwise: none` or `Measured otherwise: <what and why>`; `Changed product files:`;
  `Changed sensitive files:`; `For the chain session:`.
- The gate then runs guards, loosening, scripts, layout-frozen, typecheck, lint, check, the changed files, the inbox and
  harness tests against the baseline, KINB9 with 200 conversations, and K1/K2 when they lean on what changed.
- `docs/DECISIONS.md` ends with your `- TVSP2S06d:` lines; you ran `node autobuild/checks/clean-db.mjs` last, and no load process is left.

Review focus (for the reviewer, who did not see the work): does the reading still contain everything a customer waits
for, from the stored message to the queued reply, for all 10 messages of a batch? Does the harness with its option do what a
worker does (limits per tenant and queue, one failure beside a success, order returned), and is it unchanged without it? Does
the product answer, write, lock and retry exactly as before, also when a run is cut off between two steps? Is each `DECISIONS`
reason true to the numbers? Fix correctness only. Do not repeat the readings; their logs are matched by the gate. Run clean-db last.

## Out of scope

- Other KPI tests, the other cases near a limit and GitHub's test phase (chain A's session); the whole verify (TVSP2S07).
