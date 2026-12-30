STATUS: DONE; the parts after the independent review of 29 December (section "After the review") are not reviewed yet

# TVSP2 · Third merge of main (5067f0a71), undo blocks, balanced shards

29 December 2026. Not run here: a whole `pnpm verify`. GitHub's run of pull request 196 is the measurement.

## Merge (commit f20875b39), 32 conflicts

| Files | Resolution |
| --- | --- |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md` | both sides, main's lines last |
| `ads-wire-linkedin/src/ads.ts`, `ads-wire-meta/src/media.ts` | main's `isUrl`; our two cases with many calls stay and pass |
| `packages/jobs/src/worker.ts` | main's file; it has the seam `scheduleEveryMs` itself |
| `packages/server/src/middleware/rpc.ts` | main's file (request path of sign-in and permissions). Our faster `METAS` is gone |
| `packages/config/src/server/tenant-store.ts` | main's file and our one call of `keepParsed` |
| `db/test/change-feed-read`, `feed-roles`, `server/test/feed/expire-job` | main's: databases of their own instead of waiting for a lock |
| `server-admin/test/plans/billing-policies` | main's way of comparing its own plans |
| `server/test/inbox/ai/kpi` | main's reading of KINB9, with our undo block |
| `db/test/migrate/support.ts` | main's `ownDatabase`, `dbUrl`; our `scratch(target)` for the split run |
| `server/test/procedures/support.ts` | ours: the CRM template is seeded once a worker (`crmVersion`) |
| `db/test/id/id.test.ts` | main's generator of its own, and our undo block |
| `jobs/test/schedules.test.ts` | both; main mocks `@erp/db` there now, so the file starts with fresh modules |
| `apps/client/test/page-data-settings.test.tsx` | main's case per page, with our stopped clock |
| the other 15 test files | main's cases and imports, our undo block |

Beyond the conflicts:
- `vitest.config.ts` joined without a hand; compared with main: `workersFor` (half of the CPUs), the reasons and `ALONE_FILES` are main's, except `implies.test.ts`, which TVSP2S06 took out of that list.
- `tools/db/prune-test-tenants.mjs`: our connection takes `types: JSON_TYPES`, which main's new check `json-types` asks for.
- `tools/contract-frozen.json`: `pnpm contract:record` had nothing to record; no frozen file differs from main.

Tests of ours removed (10), both for code that is gone:
- `packages/jobs/test/testing.test.ts`, the 8 cases of "runJobsUntilIdle, option concurrent" (only our KINB9 used the option);
- `packages/server/test/request-path/procedure-metas.test.ts`, 2 cases (our `METAS`).

## Product code that differs from main

- `packages/config/src/format/document.ts`, `src/server/tenant-store.ts`: `keepParsed`, a published template version is checked once per process. Measured on this merge, sum of the case times without it and with it: `builder-access-rules` 17.4 -> 12.5 s, `builder-field-round-trip` 9.2 -> 6.5 s, `builder-rollback-features` 17.6 -> 13.9 s. One reading each.
- `packages/db/src/testing.ts`, `packages/records/src/testing.ts`: test helpers; nothing outside tests imports them.
- Nothing in sign-in, permissions or tenant isolation.

## Undo blocks

The numbers of this section are those of 2ce908601; "After the review" has the last ones.

467 files start and end with fresh modules now (`node-fresh`), 43 put back what they change (32 in `node` or `node-fresh`, 11 in `browser`): the same two blocks as TVSP2S06, put in by a script that reads the detector of `vitest.config.ts`.

| Project | Before this step | Now |
| --- | --- | --- |
| `node` | 1,141 | 1,165 |
| `node-fresh` | 220 | 690 |
| `node-isolated` | 750 | 252 |
| `browser` | 792 | 803 |
| `browser-isolated` | 317 | 306 |

The list of files: `git show --stat 1e19d166a`.

Left in a process of their own, and why:

- frozen contract (4): `db/test/contract/resolve-tenant.test.ts`, `db/test/contract/write-path.test.ts`, `records/test/contract/storage-layout.test.ts`, `server/test/contract/auth-routes.test.ts`
- writes a global (27): `db/test/migrate/multi.test.ts`, `db/test/registry/touch.test.ts`, `script-sandbox/test/examples.test.ts`, `script-sdk/test/entries.test.ts`, `script-sdk/test/runtime.test.ts`, `script-sdk/test/workerd.test.ts`, `server/test/auth/after-answer.test.ts`, `server/test/finance/hardening.test.ts`, `server/test/webhooks/fanout.test.ts`, `server/test/webhooks/flood.test.ts`, `server/test/workflows/triggers.test.ts`, `tools/bundle/test/blocks-side-effects.test.ts`, `tools/bundle/test/ui-side-effects.test.ts`, `tools/db/global-setup.test.ts`, `tools/db/prune-test-tenants.test.ts`, `tools/seed/crm-seed.test.ts`, `tools/seed/gallery.test.ts`, `tools/seed/inbox-demo.test.ts`, `tools/seed/order.test.ts`, `tools/seed/storage.test.ts`, `tools/seed/urls.test.ts`, `tools/seed/value-for.test.ts`, `tools/standby/test/no-leak.test.ts`, `ads-wire-linkedin/test/imports.test.ts`, `blocks/test/calendar/model.test.ts`, `intake-docs/test/email.test.ts`, `intake-docs/test/fresh.test.ts`
- a case near its 5 s limit (47): `jobs/test/registry-databases.test.ts`, `jobs/test/sleep.test.ts`, `server-admin/test/restore/commit-order.test.ts`, `server-admin/test/restore/confirmed-access.test.ts`, `server-admin/test/restore/import-schedules.test.ts`, `server-admin/test/restore/intake.test.ts`, `server-admin/test/restore/knowledge-order.test.ts`, `server-admin/test/restore/record-version.test.ts`, `server-admin/test/restore/stays-done.test.ts`, `server-admin/test/restore/voice.test.ts`, `server-admin/test/revenue/deletion.test.ts`, `server-admin/test/totals-lifecycle.test.ts`, `server/test/adapters/tax-provider-config.test.ts`, `server/test/advertising/transport/discovery.test.ts`, `server/test/advertising/transport/managed.test.ts`, `server/test/advertising/transport/managers.test.ts`, `server/test/assistant-files/for-model.test.ts`, `server/test/assistant-files/readers.test.ts`, `server/test/assistant/reactions.test.ts`, `server/test/billing/clock-model.test.ts`, `server/test/billing/meter.test.ts`, `server/test/connectors/oauth-changed-token.test.ts`, `server/test/connectors/oauth-waits.test.ts`, `server/test/experiments/tenant-figures-tick.test.ts`, `server/test/finance/documents-flow.test.ts`, `server/test/import-schedules/fire.test.ts`, `server/test/import-schedules/leak.test.ts`, `server/test/import-schedules/match.test.ts`, `server/test/inbox/ai/knowledge.test.ts`, `server/test/intake/collect.test.ts`, `server/test/intake/sources/airtable-harden.test.ts`, `server/test/intake/sources/airtable-signin-harden.test.ts`, `server/test/intake/sources/jobber-harden.test.ts`, `server/test/intake/sources/jobber.test.ts`, `server/test/intake/sources/monday-harden.test.ts`, `server/test/intake/sources/monday-subitems.test.ts`, `server/test/jobs/accounts.test.ts`, `server/test/kept-files/cuts.test.ts`, `server/test/network/harden.test.ts`, `server/test/sites/door/table.test.ts`, `server/test/tenant-payments/hook.test.ts`, `server/test/tenant-payments/look.test.ts`, `server/test/tenant-payments/open.test.ts`, `server/test/tenant-payments/refunds.test.ts`, `server/test/webhooks/once.test.ts`, `tools/kpi/test/totals.test.ts`, `tools/kpi/test/workers.test.ts`
- adds process listeners (8): `jobs/test/report.test.ts`, `jobs/test/worker-lanes.test.ts`, `server-admin/test/report/api-report.test.ts`, `server/test/assistant/screens.test.ts`, `server/test/intake/ai-map.test.ts`, `server/test/tenant-payments/transport.test.ts`, `tools/kpi/test/gate.test.ts`, `tools/test/ads-manager-sign-in.test.ts`
- starts processes near its 5 s limit (2): `server-admin/test/gate/entry.test.ts`, `server/test/request-path/request-path.test.ts`
- reads module state (1): `server/test/auth/adapter-functions.test.ts`
- adds process listeners + changes the working directory + writes a global (1): `tools/test/vitest-projects.test.ts`
- browser: module state (no fresh kind there) (42): `apps/admin/test/template-source.test.ts`, `apps/client/test/data-in-other-user.test.ts`, `apps/client/test/design-swaps.test.ts`, `apps/client/test/sw-navigate.test.ts`, `ads-wire-google/test/attacks.test.ts`, `ads-wire-google/test/lead-hook.test.ts`, `ads-wire-linkedin/test/currencies.test.ts`, `ads/test/calendar.test.ts`, `ads/test/diff-create.test.ts`, `ads/test/hard-limit.test.ts`, `ads/test/kad1/watchdog-faults.test.ts`, `ads/test/later.test.ts`, `ads/test/months.test.ts`, `automations/test/cases/define.run.test.ts`, `automations/test/define.test.ts`, `blocks/test/chat/markup.test.ts`, `blocks/test/panels.test.ts`, `finder/test/fixed.node.test.ts`, `finder/test/fixed.test.ts`, `finder/test/law.node.test.ts`, `finder/test/law.test.ts`, `formula/test/check.test.ts`, `formula/test/corpus-browser.test.ts`, `formula/test/dates-functions.test.ts`, `formula/test/eval.test.ts`, `formula/test/limits.test.ts`, `formula/test/registry.test.ts`, `formula/test/zone-cache.test.ts`, `intake-docs/test/doors.test.ts`, `intake-docs/test/host.test.ts`, `intake-docs/test/imports.test.ts`, `intake-docs/test/limits.test.ts`, `intake-docs/test/parent.test.ts`, `intake-docs/test/pdf-lines.test.ts`, `runtime/test/assistant/files.test.ts`, `runtime/test/feed-tabs.test.ts`, `runtime/test/meetings/not-loaded.test.ts`, `runtime/test/nav/ahead-names.test.ts`, `runtime/test/offline/harden.test.ts`, `runtime/test/offline/replay.test.ts`, `units/test/testing/stand-in.test.ts`, `workflow/test/registry.test.ts`
- `server/test/experiments/tenant-tick.test.ts`: had the block, taken out again: "sends 1,100 index rows…" (2.3 to 2.9 s in three runs) ran out of its 5 s on a slow machine of GitHub (5be5a3d6c). Whether the shared worker had a part in it is not known.
- `server/test/billing/revenue-webhook.test.ts`: had the block, taken out again: a request of its stand-in was still under way when the file had ended, and became an unhandled error in the next file (5be5a3d6c).
- isolation or permission suite (162): never shared.
- uses the page (260): one page per worker.
- `server-admin/test/intake-profiles/locks.test.ts`: has an `envBefore` of its own; it can still be moved.

## Shards

Method and constants: `docs/DECISIONS.md`, "TVSP2 shards". Written to fail first: with Vitest's split the size case fails on main's tree (predicted 660 to 873 s a shard, mean 786 s).

Predicted for this tree, 3,221 files, 5 of them without a duration: **754 s for each of the 8 shards** (difference under 1 s), on a machine of average speed.

What this cannot repair: the same shard took 846 s in one run of main and 624 s in the other. That is the speed of GitHub's machines, not the split; of the 624 to 1,125 s, the split explains about 660 to 873 s.

## Checks

| What | Result |
| --- | --- |
| `typecheck`, `lint` on this tree; `check` on the merge | ok; `check` failed first on `json-types`, repaired, that check alone ran again |
| `tools/db`, `tools/test`, `tools/checks` tests on the merge | 1,015 passed |
| The 467 files with fresh modules, together, two workers | 12,691 passed, 1 failed, 1,343 s; the failure repaired, see below |
| The files that put back what they change: 30 in `node` (one worker, two workers), 11 in `browser` (one worker) | 1,141 passed twice; 930 passed |
| `shards.test.ts`, `shard-split.test.ts`, `vitest-projects.test.ts` | 99 passed |

Two causes found by running the files together:
1. **A worker with fresh modules got slower with every file** (step 06's design, unnoticed with 228 files). The first try was stopped after 41 minutes, unfinished, with 4 GB in one worker; a profile showed 41 % of the time in Node's list of `AsyncLocalStorage` objects and 28 % in garbage collection. `closeConnections` ends both causes now, with two new cases. The same run then took 22 minutes and printed no listener warning.
2. **`api-keys/usage.test.ts`** counted one use over `db.concurrent`: our `crmWorkspace` signed five members in at once, more than main's cap of 4 on a tenant's work at the same time. Two at a time now. The same cause made three files red on GitHub's runs of f20875b39 and 1e19d166a (`voice/recordings`, `voice/recordings-late`, `limits/main-paths`); all three pass here since the repair (34 tests).
3. **`settings-module/registry.test.ts`** was red on GitHub once (1e19d166a): it counts the registered modules, and a file before it in the worker had loaded `isolation-inputs/settings.ts`, which registers one. It starts with fresh modules now. Main has the same gap.

### GitHub's runs

| Commit | Shards | Red |
| --- | --- | --- |
| f20875b39, the merge, Vitest's split | 560 to 942 s a job, mean 767 s | the three files of cause 2 |
| 1e19d166a, blocks and balanced shards | 599 to 841 s a job, mean 684 s | the same three and `settings-module/registry` |
| 5be5a3d6c, with the repair of `crmWorkspace` | 578 to 910 s a job, mean 715 s | `experiments/tenant-tick` (time limit), one unhandled error of `billing/revenue-webhook`; both have a process of their own again |
| 7912b7840, main 7215d8ee0 merged | 595 to 925 s a job, mean 684 s | none: `verify` green (the browser parts were stopped by the next push) |
| 35993d4b8 | not read | `isolation/portal-data`, main's own chance failure, see "After the review" |

One run each, on machines of different speed; main's own two runs had shards of 624 to 1,125 s.

## Counts

New baseline: 3,221 files, 142,667 tests, 86 skipped. It is put together: the names from a run that only collects, the skipped ones from a real run of the 48 files that skip a test (76 passed, 0 failed).

`baseline-refresh.mjs --old 81ff8029e --main <main's list>`: ok. Main 5067f0a71 has 3,216 files and 142,611 tests, collected in a worktree of its own, and every one is in the new baseline by name. The eight logs of GitHub's run of main give the same number for each file, and the same number of skipped tests. Ours on top: 56 tests, in five new files and seven changed ones.

The check prints 528 accepted differences, each as "main's own". That label is wrong for 10: the 8 and 2 cases of ours named under "Merge".

## After the review

The review passed with notes. What became of them, and of three more merges of main (7215d8ee0, 3e7bada16 and 6e466b920):

- **Merges.** 7215d8ee0: conflicts in `docs/DECISIONS.md` (both sides) and `sites/door/counters.test.ts` (main's, with an undo block). Nine of main's new or changed files got a block; the 51 test files of that merge passed (1,822 tests). 3e7bada16: no conflict, no test file. 6e466b920: conflict in `docs/DECISIONS.md` only; four new test files got a block; the test files of that merge passed (523 tests). Typecheck, lint and check are green on the last tree.
- **Work that outlives a file.** A finder, not committed, noted every timer, socket, server and process a `node-fresh` file had made and that was still there 0.15 s after its last hook, over all 697 files (exit 0). Repaired, so that nothing is left: `db/test/reporting`, `server-admin/test/lifecycle/line-pool`, `server/test/email/dmarc`, `jobs/test/sleep-others` (timers), `advertising/transport/send-wire` (a socket). In a process of their own again: `assistant/card` and `assistant/grounds` (the isolation world's stand-in server is never closed), `tenant-payments/provider` (Stripe's client goes on with its retries after our time budget), `overrides/no-record-data` (a job queue stays open), `shell/registration` (esbuild's process). Left, because they start nothing: the time limits of requests that have ended (`AbortSignal.timeout`, they do not hold the process), the idle timers of database pools whose connections are closed, and in `procedures/signin` and `auth/signin-session` one idle connection each after a sign-in through a social account.
- **What the finder cannot see:** work that waits on nothing but a promise, and code that ran less than it does on a slower machine.
- **All 692 `node-fresh` files together,** in a shuffled order (seed 41), two workers, beside another run: 15,807 passed, 0 failed, no unhandled error, 2,009 s.
- **Shard cases.** `shards.test.ts` says what it measures now, bounds the number of files, and finds a durations file that is broken. Main's case "are of one size, give or take a file" is gone by name; `docs/DECISIONS.md` has the reason.
- **Security suite.** `F-05…` and `F-11…` are main's again, byte for byte: isolated files need no undo block.
- **`keepParsed`: no caller writes into the document.** With every kept document frozen to its depth, the 106 test files of configuration, builder, publishing, provisioning and template upgrades ran: 2,277 passed. The one failure is `keep-parsed.test.ts`, which writes into a document on purpose. `parseConfigDoc` gave the same object back before `keepParsed` too, so a caller that wrote would have spoiled main's own cache.
- **`isolation/portal-data.test.ts`** looked for another company's amount, `90017`, in the whole answer, and found it in a random role id. Whole ids and whole times are left out of the search now. A new case finds the amount in 14 places; the role that may see it must be found by the same search (its name is enough for that; the exact assertion after the loop holds the amount); planted in the customer's answer, the case fails in both layouts. No other number is looked for in that file. **An isolation test: it needs its independent review.**

| Project | Files now |
| --- | --- |
| `node` | 1,180 |
| `node-fresh` | 696 |
| `node-isolated` | 262 |
| `node-alone` | 5 |

**Predicted shards of the last tree:** 757 s for each of the eight, 406 or 407 files, 37 of 3,253 files without a duration (1 %).

**Last count baseline:** 3,253 files, 143,784 tests, 86 skipped. Main 6e466b920 has 3,248 files and 143,724 tests by name. All are in the baseline but one: the renamed case of `shards.test.ts`. `baseline-refresh.mjs` therefore ends with exit 1 and names that one line; it was not given an exception. Main's list and ours were collected whole on 3e7bada16 and, for the files main changed and the folders whose test names come from the product's lists, again on 6e466b920. The numbers under "Counts" are those of the first merge.

## Times of single cases, main against ours

GitHub's run on 55c8762d1 had one failure in the test phase: `lifecycle/export-pieces.test.ts`, "writes the same file when slices die between the pieces of an entry", 5,036 ms of 5,000. **Sharing is not the cause.** The case took 1.7 to 2.5 s in four runs of main, 1.5 and 1.8 s in our two runs before. In the 40 seconds around it nearly every file on that machine, in both workers, took 1.3 to 2 times its usual time. The case made two whole exports. The uncut one is made once now, before the cases. With the load of a whole `verify` beside it: 20 of 20 passed, at most 2,220 ms, median 1,404 ms.

Compared: main 5067f0a71, 7215d8ee0, 3e7bada16, 6e466b920 with ours 7912b7840, 35993d4b8, 55c8762d1, from the logs of GitHub's jobs. Files that moved to a shared worker take 0.74 to 0.78 of main's time (median). 15 cases with the 5 s limit passed 3 s in one of our runs:

| Case (5 s limit) | Project, main > ours | Main, 4 runs, ms | Ours, 3 runs, ms | What |
| --- | --- | --- | --- | --- |
| `server-admin/test/lifecycle/export-pieces.test.ts`: writes the same file when slices die between the pieces of an entry | node-isolated > node-fresh | 1666 / 2267 / 1920 / 2485 | 1506 / 1750 / 5036 | repaired: half the work |
| `jobs/test/registry-databases.test.ts`: a pass gives up a database that never opens and one that never answers, and serves the oth | node-isolated > node-isolated | 4356 / 4365 / 4360 / 4395 | 4365 / 4370 / 4372 | two waits of 2 s one after the other, fixed by the product; tried side by side, the passes queue; left |
| `jobs/test/sleep.test.ts`: sleep-product-schedules: every schedule that may wait runs once after the opening, then no | node-isolated > node-isolated | 3822 / 4237 / 3687 / 2245 | 3624 / 4350 / 2247 | waits of the job worker, the same on main; left |
| `server/test/intake/collect.test.ts`: are at most 100, and say how many more there were | node-isolated > node-isolated | 4095 / 2900 / 3960 / 1985 | 2093 / 3628 / 1902 | 101 files are the point of the case; not over 4 s in our runs; left |
| `tools/kpi/test/posts.test.ts`: gives the same numbers for the same seed, others for another | node-isolated > node | 1253 / 1548 / 1528 / 1739 | 1367 / 2575 / 4051 | slower through sharing: own process |
| `server/test/experiments/tenant-tick.test.ts`: sends 1,100 index rows in one run, which then ends | node-isolated > node-isolated | 2266 / 2515 / 2426 / 3064 | 2479 / 2476 / 3958 | as on main; left |
| `tools/kpi/test/posts.test.ts`: has posts at Google that the check refuses for the link or the button alone | node-isolated > node | 1167 / 1513 / 1525 / 1688 | 1301 / 2513 / 3724 | slower through sharing: own process |
| `server/test/intake/sources/jobber-connector.test.ts`: an answer that cannot be read is bad_answer, and an empty one says that it is | node-isolated > node-fresh | 1617 / 1693 / 1633 / 2372 | 1765 / 2202 / 3658 | under 4 s; side by side here as fast shared as isolated; left |
| `tools/test/vitest-projects.test.ts`: isolates the files that mock, stub, write process.env or spy, and shares none of them | node-isolated > node-isolated | 2309 / 2353 / 2403 / 3609 | 3224 / 3536 / 2883 | config load, repaired |
| `inbox-widget-client/test/attacks.test.ts`: attack-storage: only the token is ever stored | browser > browser | 1284 / 2212 / 2225 / 3564 | 1283 / 1267 / 3052 | as on main; left |
| `server/test/intake/sources/airtable-connector.test.ts`: airtable_signin: none in an output, a detail, a call record or an audit row | node-isolated > node-fresh | 1873 / 2073 / 2034 / 2527 | 1820 / 1990 / 3290 | under 4 s; side by side here as fast shared as isolated; left |
| `apps/client/test/page-data-chunks.test.tsx`: waits again for the data on a second visit | browser > browser-isolated | 3004 / 3005 / 3072 / 3195 | 2670 / 3223 / 3088 | as on main; left |
| `tools/test/verify-no-browser.test.ts`: no test file that a Vitest project collects starts a browser | node > node-fresh | 2655 / 3137 / 2086 / 2162 | 1869 / 2152 / 3130 | as on main; left |
| `server/test/isolation/payments.test.ts`: TWS9 attack 12: no log, report, audit row, event or answer of all this holds a secret or a | node-isolated > node-isolated | 2703 / 2604 / 2610 / 2812 | 3122 / 2737 / 2734 | as on main; left |
| `script-sandbox/test/cloudflare.test.ts`: waits wallMs + 2,000 ms and no longer | node > node | 3054 / 3054 / 3054 / 3053 | 3053 / 3054 / 3054 | as on main; left |

With a limit of their own (30 s and more), in another project than on main and more than 1.3 times slower:

| Case | Project | Main, ms | Ours, ms | What |
| --- | --- | --- | --- | --- |
| `server/test/voice/sound.test.ts`: many real recordings at once are all taken | node-isolated > node | 902 / 1197 / 1159 / 1225 | 4841 / 5440 / 4816 | slower through sharing: own process |
| `server/test/tenant-payments/closed.test.ts`: is sent after it, once: the caller died with it reserved | node-isolated > node-fresh | - / - / - / 3886 | - / - / 11299 | one reading each; here as fast shared as isolated; left |
| `tools/kpi/test/workers.test.ts`: K2 takes exactly the files it measures | node > node-isolated | 3606 / 3962 / 3759 / 4947 | 9957 / 10761 / 8475 | config load, repaired |
| `server/test/tenant-payments/closed.test.ts`: begins while a refund is sent: one refund, a quiet end, no second try | node-isolated > node-fresh | - / - / - / 3727 | - / - / 6879 | one reading each; here as fast shared as isolated; left |
| `server/test/tenant-payments/closed.test.ts`: is sent after it, once: the caller died with it sent | node-isolated > node-fresh | - / - / - / 3787 | - / - / 6744 | one reading each; here as fast shared as isolated; left |
| `server/test/tenant-payments/closed.test.ts`: from the purge on an event writes nothing, and no job runs | node-isolated > node-fresh | - / - / - / 4683 | - / - / 8172 | one reading each; here as fast shared as isolated; left |
| `server/test/tenant-payments/closed.test.ts`: that failed here although its money left becomes done, and holds its amount agai | node-isolated > node-fresh | - / - / - / 3786 | - / - / 6583 | one reading each; here as fast shared as isolated; left |
| `server/test/ai-eval/cli.test.ts`: runs the reading and gives its row a reading, marked as a stand-in | node-isolated > node-fresh | - / 2031 / 2086 / 2205 | 3014 / 3460 / 3148 | here as fast shared as isolated; left |
| `tools/kpi/test/k1-faults.test.ts`: takes exactly the files `vitest run` takes for the suite with the ordinary confi | node-isolated > node-fresh | 5075 / 6645 / 6489 / 8330 | 11058 / 9454 / 9375 | config load, repaired |
| `server/test/sites/door/counters.test.ts`: from many senders keeps at most 10,000 counts of its own, the longest untouched  | node-isolated > node-fresh | 1872 / 2091 / 2203 / 2738 | 3083 / 4472 / 1368 | here as fast shared as isolated; left |
| `server/test/intake/sources/jobber-connector.test.ts`: no token in an answer, an error or a call record, also when Jobber writes it bac | node-isolated > node-fresh | 2262 / 2376 / 2273 / 3040 | 2536 / 3236 / 3635 | here as fast shared as isolated; left |
| `server-admin/test/restore/after-restore.test.ts`: never reads a version twice with other content, through a chain of restores | node-isolated > node-fresh | 32058 / 28239 / 19763 / 29859 | 24992 / 40812 / 40386 | left |
| `server/test/sites/door/counters.test.ts`: from many addresses keeps at most 10,000 counters in memory | node-isolated > node-fresh | 858 / 990 / 1059 / 1570 | 1375 / 3182 / 730 | here as fast shared as isolated; left |
| `tools/tenant-restore/test/cli.test.ts`: capture needs the fake source; sweep removes nothing young | node-isolated > node-fresh | 1798 / 2279 / 2269 / 3037 | 1715 / 3013 / 3138 | here as fast shared as isolated; left |
| `tools/tenant-restore/test/cli.test.ts`: pnpm tenant:restore ends with the exit code | node-isolated > node-fresh | 4398 / 5735 / 5400 / 6939 | 4620 / 7725 / 7243 | here as fast shared as isolated; left |

"Here as fast shared as isolated" was measured per file, two runs each, with eleven others of the list; not after hundreds of files.

Found on the way: the start of Vitest read every test file again (11 s) whenever another program had loaded `vitest.config.ts` in between; it is 0.6 s now (`docs/DECISIONS.md`). That was the cost in `workers`, `k1-faults` and `vitest-projects`.

Durations are fresh, from main 6e466b920 and ours 7912b7840 and 55c8762d1; predicted now: 717 s for each of the eight shards. `shards.test.ts` no longer fails when the suite grows: it fails for a value that is no number of seconds, and when half of the entries are files that do not exist.

The baseline has the new title of that case. `baseline-refresh` still names main's old one, as before.

## Merge of main 217c2c8ae (pull request 284)

One conflict, `docs/DECISIONS.md`: both sides. 13 of its new test files got an undo block, after a look for work that outlives them; new files that open a server, race or have cases near 5 s stay in a process of their own. The 53 test files of the merge passed but for one case: main's `apps/client/test/shared-list.test.tsx`, "asks once at a visit…" (4 calls for 3), which passed in 7 of 7 runs after that. Typecheck, lint and check are green. Baseline: 3,287 files, 144,907 tests; main's 144,847 are in it by name, but for the renamed shard case. The 34 new files count as the median duration.

## Not proven

- The four newest `node-fresh` files ran with the other changed files only, not in the shuffled run, and not under the finder.

- The speed on GitHub, and every test file that was not run here (list above).
- The durations come from main's layout, where the files with undo blocks had a process of their own.

## Open

1. GitHub's run on the last commit; no whole verify ran here. The review of what came after the first one.
2. The new `node-fresh` files have not all run in one single worker: a run of that kind was stopped for time after its first 28 files, all green.
3. `contractToJson` runs three times each time the server loads (`middleware/rpc.ts`, `api-keys/stage.ts`, `portal/rpc.ts`), 0.13 to 0.2 s each here. Every fresh and every isolated server file pays it. The repair would be in the request path of sign-in, so it was left alone.
4. The seven files under `tools/seed` could share a worker again if `inbox-demo.mjs` did not set `globalThis.Date`.
5. `node-fresh` in `browser` does not exist: 42 browser files with module state stay in a process of their own.
