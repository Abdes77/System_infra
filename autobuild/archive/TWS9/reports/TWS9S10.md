STATUS: DONE

Every suite of the brief ran on the committed code (product code as in 729bacfda, 24 December 2026 07:54 UTC; HEAD then 432d55034), one at a time, 25 December 2026 01:18 to 02:28 UTC. No code was changed. `pnpm verify` was not run (the gate runs its parts). This report was written again after the step was issued once more; no suite was run again for it. The one commit since the runs, 10a2e2f26, changes the step's brief, the plan and docs/DECISIONS.md only.

## Readings

K1: missed on time, complete run passed. `accept:run` stopped it at 240.1 s of 240 (`fail`, `timedOut`, no failed case); run directly once, `pnpm kpi:k1 --gate` exit 0 in 245.8 s: 0 leaks, 3469 cases, 0 failed, tenant tables 126 of 126, tenant procedures 297 of 297, tenant jobs 69 of 69. Target: 0 leaks over at least 40 cases.
K2: passed, 87.2 s of 100. 100 % (19895 of 19895 matrix cases, 0 fail). Target: 100 % of at least 500 cases.
K3: list p95 53.3 ms, grouped total 686.6 ms (2,000,000 records, split layout, index ready 3 of 3 fields). Target: 300 ms and 1,000 ms. `main` (origin/main 2e056ed73): 86.5 ms and 912.9 ms. The first run was stopped at 600 s while the data set was still being built and recorded no reading; the second run, alone, is the one in suites.json (`pass`, 28.7 s). `node tools/kpi/k3-ready.mjs`: ready, 3003 of 3003 index fields.
K4: passed, 208.6 s. 0 failed of 5112 requests, 0 jobs lost or run twice; migrations applied under load: platform/4530, platform/4578, tenant/4531, 4532, 4533. Target: 0 failed of at least 5,000.
K5: signup 8.37 s, provisioning 1.29 s (worse than `main`); taken once more alone: 6.9 s and 1.26 s (the reading now in kpi.json). Target: 60 s and 5 s. `main`: 7.86 s and 1.38 s.
K6: navigation p95 83 ms, shell 331.55 kB gzip; taken once more alone: 97.5 ms and 331.55 kB (now in kpi.json). Target: 150 ms and 350 kB. `main` (2e056ed73): 85 ms and 320.77 kB. The shell is 10.78 kB above today's `main` in both readings and 0.29 kB above the reading in kpi.json of the `main` that is merged into the track (d156b873f: 331.26 kB, 102.9 ms); within target.
K7: 100 % (70 of 70 fixture cases open, 0 fail). Target: 100 %. `main`: 100 % (69 of 69).
KWS20: passed, 222.5 s. 1000 histories (seed 639931), 193 kills with SIGKILL: paidWithoutEffect 0, effectWithoutPayment 0, foreignAccount 0, refundedBeyond 0, wrongState 0. Target: all 0.
Browser: 191 passed, 0 failed, 0 flaky, 0 skipped, 0 did not run (`test:e2e` pass, 2144.3 s of 2400, at 02:28 UTC).

## Done when

1. docs/acceptance/suites.json, result and time of 25 December:
   `check:selftest` pass 01:18:30; `frozen:reviewed` pass 01:18:31; `e2e-gate:reviewed` pass 01:18:32; `kpi:payments` pass 01:27:44; `kpi:k4` pass 01:35:23; `test:e2e` pass 02:28:38; `kpi:k2` pass 01:24:01; `kpi:k1` fail with `timedOut: true` 01:22:34 and a complete direct run that passed (above); `kpi:k3` pass 01:49:37; `kpi:k5` pass 01:50:20; `kpi:k6` pass 01:52:49; `kpi:k7` pass 01:48:47.
   Commands: the five `pnpm accept:run --only ...` lines of the brief, after `git fetch origin main`, `pnpm db:setup` ("db:setup ok") and `node autobuild/steps/tws9-db.mjs` ("dev, test and split are in step with the files").
2. No server left running: `ps` shows no vite, playwright, chromium, vitest, tsx or accept:run process. PostgreSQL was already running before the step and was left so.
3. The track changed nothing in `e2e/`: `git status --porcelain -- e2e` and `git diff --stat d156b873f HEAD -- e2e` (d156b873f is `git merge-base HEAD origin/main`) both print nothing.
4. The lines of this report: above and below.

Not verified: everything of item 12.TWS9-1 of docs/HUMAN_TODO.md, as there is no Stripe account: Stripe Connect switched on (platform profile, accounts whose fees and losses Stripe handles, the webhook for connected accounts), `pnpm test:live payments` in its two runs (pay, refund, dispute; Stripe's sum against ours in Sweden, Germany and France with Stripe Tax; `charge.amount_refunded` against the listed refunds), the shape of Accounts v2, the code `account_invalid` after access was taken away, the header `idempotent-replayed` on a stored failure, whether the account's page needs a list of configurations, that `stripe_balance.payouts` comes without being asked for, and the two test card numbers. Also the seam `isActiveSiteAddress` of packages/server/src/tenant-payments/seams.ts is not filled while TWS1's lookup is not in: until then no payment can start on a hosted deployment.
Deploy: variables `STRIPE_CONNECT_SECRET_KEY` (client and worker) and `STRIPE_CONNECT_WEBHOOK_SECRET` (client); `SITES_SIGNING_KEY` (the project `site` alone, when TWS1 makes it). None is needed to start and there is no start-up check. Migrations 4530 to 4533 and, through the merged part of track TWS18, 4578.
Deleted files: none. `git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` (origin/main 2e056ed73) printed nothing; the same against the merged `main`, `git diff --name-status --diff-filter=D d156b873f HEAD -- . ':!autobuild/archive'`, also printed nothing.

Deviations: K3 was run a second time after a stop on time during the build of its data set; K5 and K6 once more alone because a figure was worse than on `main`. The TWS9S10 lines in docs/DECISIONS.md are at the end of the file (after the section of the merge of `main`, not inside `## Final build, track TWS9`).

Skipped: the live check of 12.TWS9-1 (`pnpm test:live payments`); its entry is already in docs/HUMAN_TODO.md, nothing was added.

For the track session: `origin/main` is at 2e056ed73, 1137 commits past the merged d156b873f (counted at the start of the runs). These readings are of the tree with d156b873f; CHAIN.md wants `main` merged before the track is finished.
