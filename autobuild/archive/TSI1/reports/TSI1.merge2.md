STATUS: DONE

Second merge of main (3e7bada16) into claude/final-build-tsi1-a-e-a: 261d8d035 (two parents), repairs in 349aa5d2a. Both pushed.

## Conflicts (22 files) and how they were joined

- **`packages/server/src/knowledge/extract.ts`**: main counts the tokens of a failed ask (`usageBefore`) and an ask that was cut off
  (`ai_turns_unmetered`); this track runs the ask in `withVersion`. Main's `catch` stands inside the run, before the `finally` that writes
  the usage. Order: setting `ai.sends` (main's `extract-gate.ts`, untouched), stage, allowance, version, model, usage, limits, store.
  Main's rules for internal facts came without a conflict; every line was compared with main's.
- **`packages/server-admin/src/lifecycle/delete.ts`**: our deletes of `automation_totals` and `automation_switches` after the tenant's row,
  then main's `keepDeletedSignups`, which must be last because it takes a lock. `lockTenant` comes first, as before.
- **`packages/server-admin/src/fleet/tick.ts`**: parts in the order isolation, rules, experiments, credits, automations, revenue, health, sweep.
- **`packages/db/src/platform-api.ts`, `schema/tenant.ts`, `tenant-tables.ts`, `test/isolation-inputs/platform-api.ts`,
  `packages/server/src/jobs/index.ts`, `packages/config/src/features.ts`, `.dependency-cruiser.cjs`, `api-contract-admin/src/index.ts`**: lists, main's
  entries first, then ours.
- **`packages/server/src/testing.ts`, `test/billing/support.ts`**: `finance.periods` and `automations.*` both start off.
- **Counts, counted anew** (`packages/db/test/tenant-tables.test.ts`): 73 `keep`, 68 without the feed and the payments (main 72 and 67).
- `client-role.extras.json`, `staff-roles.test.ts`, the two `contract.test.ts` (titles and keys): both sides.
- **Documents**: main's text, then this track's lines (`DECISIONS.md`, `FINDINGS.md`, `FABLE_OWED.md`); in row CF-8 of `THREAT_MODEL.md` our words follow
  main's new ones. Build tooling, `kpi.json`, `suites.json`, `BUILD_REPORT.md` are main's, byte for byte.

## Wrong together without a conflict

- `packages/config/src/feature-keys.ts` (new in main, keys apart from their texts) lacked our two keys.
- The parts of the tick: `automations` added in `experiments/tick.test.ts` and `revenue/daily.test.ts`, `revenue` in our `automations/part.test.ts`.
- `packages/server-admin/src/lifecycle/export-columns.ts` (new in main: what a customer's export holds): `tenant.automation_units` was not named, so
  the export left it out. All its columns are named, as for `experiment_units`; `tokens` is a count and is listed as harmless in `export-secrets.test.ts`.
- Check `job-account`: `automations.results` names `account: 'drops'`. **The hand-over wanted `waits`**; main's `test/jobs/accounts.test.ts` allows two waiting
  jobs only. Reason and cost in `docs/DECISIONS.md`; for the schedule both are the same.
- Check `knowledge-door`: `knowledge/automation-run.ts` listed with its reason (reads address, time, touched or not; gives back a count).
- Check `automations-registered`: caller `intake/documents/extract.ts`; schedules `formula.reconcile`, `intake.sweep`, `voice.recordings.sweep`, `payments.daily`.
- New test in `knowledge-extract.test.ts`: a page that `ai.sends` keeps back asks no model, picks no version, leaves no unit, record or total.
- Looked at, nothing to do: the assistant's rules (our procedures are the staff's), migrations 4400 to 4402 (free in main).

## For the reviewer: tenant isolation, sign-in, permissions

1. `packages/server-admin/src/lifecycle/delete.ts`: the order after `lockTenant`.
2. `packages/server/src/knowledge/extract.ts`: gate, allowance, version; the internal facts of main in `storeWebsiteFacts`.
3. `tools/checks/knowledge-door-allow.json`: one more file may name the tables of facts.
4. `packages/server-admin/src/lifecycle/export-columns.ts`: one more table goes to the customer.
5. `packages/server/src/automations/results-job.ts`: `account: 'drops'`.
6. `packages/server/test/isolation-inputs/platform-api.ts`, `world.ts`, `client-functions.test.ts`: main's and our entries; no exemption added.
7. `packages/db/src/tenant-tables.ts`, `client-role.extras.json`, `packages/config/src/feature-keys.ts` (both keys off).
Sign-in: nothing of this track. Staff permissions: `automations.read` and `automations.manage`, unchanged.

Frozen files changed: none (`pnpm contract:record`: nothing to record, so no merge record line). Security line of `BUILD_REPORT.md`: right as it is.

## Commands

| Command | Result |
| --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | exit 0 |
| `tsi1-checks.mjs static` (typecheck, lint, check), on the final code; `fixtures` | exit 0 |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`, after the merge commit | exit 0 |
| tests: automations, server/automations, server/knowledge | exit 0, 1,648 passed, 50 files |
| tests: db, api-contract, api-contract-admin, config | exit 0, 7,080 passed, 287 files |
| tests: server-admin without the next four folders and `live` | **exit 1**, 2,515 passed, 1 failed, 4 skipped, 154 files (below) |
| tests: server-admin restore, lifecycle, rollouts, record-type-moves | exit 0, 752 passed, 60 files |
| tests: whole folder `packages/server/test/isolation` | exit 0, 4,599 passed, 87 files |
| tests: server automations, knowledge, export, api-keys, jobs, background, billing, billing-stage, ai, support, finance/periods; server-admin revenue, automations, playbooks, trials, experiments/tick; packages/jobs; tools/checks | 4,457 passed, 0 failed, 4 skipped, 198 files; **exit 1** for the skip below |
| tests: apps/admin, i18n, tools/seed, tools/kpi automations, server assistant, experiments, limits | exit 0, 2,699 passed, 95 files |

## Red or skipped, and why

- `packages/server-admin/test/trials/lock-order.test.ts`, "a staff change that waits for a pass of the meter ... a saved subscription", failed once (422 for 200),
  passed alone (15 of 15) and in the later run. **In main, not of this track.** Likely cause, by reading: the test sends the extension and the
  payment event at the same moment, and an extension is rightly refused once a subscription is stored; whoever comes first decides. For the keeper.
- Skips, all main's: 4 in `packages/server-admin/test/jobs.test.ts`; 4 in the second mixed run (`schedules.test.ts` and `split.test.ts` of packages/jobs,
  split databases only; `api-keys/latency.test.ts`, a measurement behind a variable). The wrapper answers "failed" for a skip in a file that
  differs from the track's start (`jobs.test.ts`, `schedules.test.ts`).
- Not run: `packages/server-admin/test/live` (needs real keys), the `*.slow.test.ts`, the split run, full `pnpm verify`, K1, K2, the browser suite.
