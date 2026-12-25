STATUS: DONE

Verify: exit 0 in 4130 s

Staff have four new procedures: `experiments.proposals.list`, `experiments.proposals.decide` (decline), `experiments.ai.get` and `experiments.ai.set`. Two `info` alerts tell them when a platform proposal waits and when the month's amount is used up.

Done when (T = packages/server-admin/test/experiments/propose):
- Gate tests: `node autobuild/steps/tab4-checks.mjs tests --attacks '17' packages/api-contract-admin … apps/admin/test` (the whole command of the brief) printed `tab4-checks: 1241 tests passed, with every story, attack and count asked for`.
- Procedures, refusals, unknown tenant, paging: T/procedures.test.ts, 22 cases. Paging: 120 rows for each home, made in one loop so that some share a millisecond; proposals are declined between the pages, already shown ones and ones still to come; pages of 50, 50 and 20, each row once.
- Attack 17: four cases in T/procedures.test.ts. Support reads and is refused both writes. A role without `experiments.read` gets neither read and leaves nothing in the tenant. For the list of a tenant, the log row is there when the record of the look is written; when the record fails the answer is 500 without anything of the tenant; a proposal made while the record is written is in the answer, so the reading comes after it. A tenant owner's session gets 401 from the staff API and 404 from its own API.
- Audit: `ai.set` and `decide` rows hold ids, numbers and the word `decline`; the last case searches the staff audit and the tenant's log for the mark that stood in every version and reason. Both reads are in `READ_ONLY_PROCEDURES`. With an audit writer that throws, a proposal with a test and one without stay as they were, and so does the settings row.
- Generated input: `ai.set` with `{ rev: 1, on: true, monthMostMicroUsd: 1 }`, made from the contract, is `VALIDATION` and the settings row is the same, also when its `rev` is 1.
- Alerts: T/alerts.test.ts, 3 cases (opens, stays one, resolves, texts in the catalog).
- `pnpm kpi:k2 --gate`: `K2: 100% (23864 of 23864 matrix cases pass, 0 fail …`, exit 0. Run before the full verify; only test files changed after it.
- docs/DECISIONS.md: `… names docs/DECISIONS.md 'two more alert codes than the spec names'` printed `docs/DECISIONS.md has 1 texts`. Four lines were added: the alert codes, paging by id, the pages in TAB4S07c, whole cents and database failures.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Full verify: the first run ended with exit 1 (4,324 s) through two exact lists this step had not extended: experiments/permissions.test.ts (the list of `experiments.*` procedures) and lifecycle/alert-rules.test.ts (the number of rules, 13). Both were extended and the whole run repeated: exit 0, `114768 passed | 63 skipped`.

Rule 14: nothing generic is implemented here, so no package was searched for. Used from the repository: `lookInto`, `opened`, `featuresOf`, `answered`, `actorOf`, the cursor helpers of rollouts.ts, both proposal homes, `readAiSettings`, `saveAiSettings`, `monthUse`, `monthIsUsed`, `defineAlertRule`.

Settled details:
- `decide` answers `{ rev }`. No such proposal is `NOT_FOUND`, another `rev` is `CONFLICT` `changed_since`, a state that cannot be declined is `CONFLICT` `wrong_state`.
- `ai.get` answers `{ on, monthMostMicroUsd, rev, use: { month, costMicroUsd, tenantsMicroUsd, kinds } }`. A tenants' kind is the sum of all tenants. `ai.set` answers the three settings; its audit target is `experiment_ai_settings`.
- Issues of the amount: `range` and `whole_cents`, path `monthMostMicroUsd`.
- A list cursor belongs to the platform's or to a tenant's list; the other one, and `experiments.list`, refuse it.
- A database failure in `decide`, `ai.get` or `ai.set` is a 500 with an error of ours: `answered` alone would have made `CONFLICT` `database_failed` of it.
- A decline of a tenant's proposal writes the tenant's log row (`staff_access.tests_write`), not the record of a look, as `experiments.stop` does; it answers no content.
- Both alert rules run every 300 s. `day` is the UTC day the proposal began to wait. While the AI is off, `experiment_ai_month` is not open, because `monthIsUsed` says no.

For later steps:
- TAB4S04a: the declines are `declinePlatform(context, id, rev)` and `declineTenant(errors, context, tenantId, id, rev)` in packages/server-admin/src/procedures/experiment-proposals.ts. Put your function in the place of `home.move(…)`. In the platform's transaction take no second connection: whether the row exists is asked after it (`movedOr`).
- TAB4S07b: add `start` to `z.enum(['decline'])` of `experiments.proposals.decide`. `said(errors, work)` answers refusals and hides database failures. `byStaff`, `notFound` and `recordTenantMove` are exported and not used yet.
- TAB4S07b: a guard in packages/server-admin/test/tenant-access/logged.test.ts counts the places in experiment-proposals.ts that open a tenant (3) and lists its imports from `experiments/`; both grow with the start.
- TAB4S07c: types `ExperimentProposalRow` and `ExperimentAiSettings` in `@erp/api-contract-admin`; `reason` is plain text.
- Whoever adds a fleet rule: its number stands in fleet/alert-rules.test.ts (`units: 10`) and lifecycle/alert-rules.test.ts (15).

Findings: none

Deviations:
- `FLEET_RULES`: the two rules stand before `ADS_WRONG_ACCOUNT_RULE`, because ads-rules.test.ts asks that one to be the last.
- Exact lists that grew: contract.test.ts, gate/gate.test.ts, no-record-data.test.ts, fleet/alert-rules.test.ts, tenant-access/logged.test.ts, experiments/permissions.test.ts and lifecycle/alert-rules.test.ts.
- fleet/alert-rules.test.ts: the case that runs all rules leaves the alerts of the two new rules out of its list of open keys, because TAB4 files beside it may have a waiting proposal at that moment. Please look at this one in the review.
- tenant-access/logged.test.ts: beside its lists, two cases for the new procedures that open a tenant and one source guard for the new file.
- experiments/permissions.test.ts: the four are also attacked there by every role and session that may not use them.
- packages/api-contract-admin/src/index.ts exports the new schema and types.
- `autobuild/kpi.json` was written by `pnpm kpi:k2`.

Skipped: none.
