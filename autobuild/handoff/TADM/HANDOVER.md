# TADM: hand-over (last change 30 December 2026, 20:40 UTC)

Chain C builds on the copy `claude/final-build-tadm-e-c`. 36 steps are closed, the last TADMS06c; the plan has 75 since TADMS06b holds 23c and 24a, TADMS25a holds 18e and TADMS25b holds 26c. Everything that can be built without TADS is built and closed; the 39 other steps wait for TADS in `main`.


- `main` is merged up to 44b7b2e62c and all merges are reviewed (`autobuild/reports/TADM-merge-main.md`, `.review.md`). The full run of TADMS25b (exit 0 in 5,502 s, 3,858 test files, 175,547 tests) was made on that merge with the code of 25b, 26c and 06c.
- `tools/`: `join-rec.sh <n> <step>` joins with the record of a lane, `close.sh <n> <step>` makes both gates; `rebase-lane.sh <n> <step>` moves a lane's work to the current commit; `lane-save.sh <n> <step>` makes a step's one full run in its lane; `safe.sh` makes the patches here.
  Copy them to `.tmp/`. With the record of that run (`autobuild/reports/<step>.verify.json`) a join needs no second run.
- Join: when `ab.mjs next` has issued the step, apply its patch, copy report, record and lines, then the gate, then the review report back in place and the gate again.
- After a restart of the machine: `pg_ctlcluster 16 main start`, `lane.sh up <n>`. On a new machine: a seed (stop the cluster, copy `/var/lib/postgresql/16` to `16.seed`,
  start it), `lane.sh up <n>`, then in the lane `git apply --3way autobuild/handoff/TADM/<step>.patch` and `git reset -q` (the patches hold the reports too).
- `phases.sh` in one lane at a time: `flock /var/tmp/tadm-lanes/lock/phases ...`; two at once run out of memory.
- Money steps (18d, 20d, 18e, 25a, 25b): one review each on Fable at high, before the join, while the week is under 70 %.
- The gate runs K1: give it the machine alone, `lane.sh full .tmp/close-alone.sh <n> <step>`. When `ads_watch_next` goes over its 5 s, the main checkout's test database has grown (finding F70, mended by TADMS06c): `lane.sh full .tmp/regate.sh <n> <step>` makes it anew first.

## At rest until Tuesday 5 January 2027, 21:00 UTC (chain C's word of 30 December, 20:17 UTC)

The run is paused, nothing runs in the background, the hourly check-in is off. No step is open.

**Proven:** the shared full run covers TADMS25b, 26c and 06c on `main` 44b7b2e62c. After it only documents, reports, briefs and `plan.json` changed. The gates of 25b and 06c passed after it, K1 with those of 06c.
**Not proven:** the browser suites (`test:e2e`), accessibility and slow tests were not run on this head. `main` c7222eda3e is not in the branch.

Next, in this order:

1. Merge the newest `main` between steps. A merge of c7222eda3e was made in lane 4 (commit e6afc95d3d, local only; its checks and its review were stopped at their beginning, so it is neither checked nor reviewed). To make it anew: in a lane `git merge --no-commit --no-ff origin/main`; in `autobuild/kpi.json` keep ours; in `packages/server/test/billing/webhooks.test.ts` take `main`'s comment in the one conflict and leave our two other `created += 60`; `git add` both and `autobuild/FINDINGS.md` only after the script; `tools/takemain.sh -` joins FINDINGS, DECISIONS and the count list.
2. `tools/m6.sh` (scans, typecheck, lint, check in lane 4), an independent review (report `TADM-merge-main-3.review.md`), K1, one full `pnpm verify` on that head, push.
3. One message to the chain session. When TADS is in `main`: merge it (independent review), `node autobuild/ab.mjs resume`, then `next` issues TADMS01.

For the chain session, open points:

- `packages/server-admin/test/cron/parts.test.ts` had a fault in `main`: see whether it still has.
- TADL2's `start` must not register `targetOf` for LinkedIn again (TADMS09).
- Open until TADT2's live check: whether money of a TikTok deposit called `done` can still move days later.
- Until TADMS23b every deposit not refused counts as money at a platform, so a deletion does not settle the prepaid money of a tenant that ever deposited (only the daily closing job does).
- A staff deletion of a tenant without a place cancels its subscriptions before money at a platform is found.
- TADMS33 adds the alert `ads_invoice_mismatch` to `docs/RUNBOOK.md`; TADY's alarm code `invoice_mismatch` has the name of our task: TADM2 decides. TADM2 also: up to 500 urgent mails when a whole month is entered wrong; `accept` only on a line with `tax_unusual`.
- Narrower than built: Q41.1202, Q41.1210. TADMS23c: leaving goes on after 10 days of failed closing.
- The count list still names six tests with an id made anew in each run (`ads-daily-look.test.ts`, `ads-tasks.test.ts`) and lacks about 109 whole files of `main`.
