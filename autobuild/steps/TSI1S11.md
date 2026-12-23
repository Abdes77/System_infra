# TSI1S11 · Isolation, by somebody who did not build it

## Outcome

Attacks on the borders this track touches, as tests that stay: tenant A never reads, changes or learns anything of tenant B through versions, units, totals, switches or the results job, and the client app never reaches the staff's side.

## Read

- autobuild/steps/TSI1-common.md; autobuild/steps/TSI1-contract.md
- docs/contracts/tenancy.md sections 1 to 4; packages/server/test/isolation/world.ts, knowledge-playbooks.test.ts and rollouts.test.ts (the form), packages/server/test/isolation/client-functions.test.ts (top), packages/server/test/isolation-jobs/automations.ts and knowledge.ts
- the code under test: packages/server/src/automations/, packages/server/src/knowledge/automation-run.ts, packages/server-admin/src/automations/, packages/server-admin/src/procedures/automations.ts, migrations 4400 to 4402

## Owns

- packages/server/test/isolation/automations.test.ts; additions to packages/server/test/isolation-jobs/automations.ts and packages/server/test/isolation-inputs/**
- A repair of the code above where an attack succeeds, with the attack as its test; name each under `Repaired:` in the report

## Do not change

- packages/automations/**, packages/server/test/automations/knowledge-extract-requests.*, request-text.ts. Migrations: only when an attack proves a hole in one, and then with the reason in the report.

## The attacks (each a case with its own name)

1. As `erp_client`: every verb on the five platform tables; `automation_totals_put` and `automation_state` with B's ids of every kind, with a closed and a deleted tenant; what `automation_content` tells about versions that were never in use.
2. A run of A whose unit is one of B's (`withVersion` with B's page id): A's row only, B's facts and figures unread; `noteRun` and `noteQuiet` with a transaction of B; a job event of A that names B's source or page.
3. `automations.results` in A while B and C hold due units with the same key, unit and number; a `results` function that answers with a unit of B: nothing is written there.
4. Totals: A's numbers never contain B's; two tenants on two databases (`ERP_TEST_ENV=split`).
5. Switches: A's state says nothing of B's switch; a tenant switch changes only that tenant's next run; the switch of a deleted tenant is gone.
6. The staff's side: no route of the client app or of `/api/v1` answers `automations.*`; a support session of the tenant app cannot; a member of a tenant cannot.
7. Log lines, audit entries and events of all these runs hold no page text, no fact and no id of another tenant.

## Done when

- `pnpm exec vitest run packages/server/test/isolation/automations.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/isolation/tables.test.ts` passes, with a case for each attack
- `ERP_TEST_ENV=split pnpm exec vitest run packages/server/test/isolation/automations.test.ts` passes
- the first case of attacks 2, 3 and 5 fails when its guard is taken out (try, undo, write the failure into the report)
- `pnpm kpi:k1 --gate` exits 0 and its detail counts every tenant table and every job; `pnpm kpi:k2 --gate` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

## For the reviewer

Name the attack that is missing, and write it.

## Out of scope

- Performance (S12), the pages.
