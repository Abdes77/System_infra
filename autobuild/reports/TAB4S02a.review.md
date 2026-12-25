# Review of TAB4S02a

No changes needed.

Independent review of a change to tenant isolation. I did not see the work before; I read the brief, the common page, the diff and the builder's report.

Frozen: none. No file under `packages/*/test/contract` or `docs/contracts` changed (`git diff --name-only` over the range; `pnpm check:frozen`: 54 files match).

## Checked

- **Tables against the brief.** Every column, check and unique rule of "Interfaces" is in 4330 and 4331, with `tenant_id` first in the key and in every index of the tenant's table. 4332 and 4333 hold the two changes of the second try and are the same but for the schema; 4330 and 4331 stay as first committed.
- **Tenant isolation.** Read from the catalogs of the databases here that take connections: `tenant.experiment_proposals` has row security, forced, with the policy `tenant_isolation`; both app roles hold select, insert and update only. `erp_client` holds nothing on the three platform tables. `erp_admin` may delete in `platform.experiment_proposals` alone. The database `erp_e2e` does not have the new tables yet; I did not look into why or run a browser suite.
- **Attack 3** (experiment-proposals-tables.test.ts, "who reaches the proposals"): real roles, no mock. It covers reading, changing, moving a row in both directions, inserting for another tenant and deleting, for both app roles, and it asserts that the tenant's own change works.
- **Drizzle.** The repository's test compares only the names of checks. With a throwaway test, now removed, I let PostgreSQL write out the check conditions of the three platform definitions and compared them with the catalog: equal. My tenant case did not run (wrong database name); instead I compared the tenant definition with the platform's as text: they differ only by `tenant_id`, the key and the indexes.
- **Tests.** Each check has bad rows that break only it, and rows that are taken. Two rows written at once: the second is seen waiting, then refused. Everything but the winner is rolled back, and the platform's winner is deleted by its id. `experiments-tables.test.ts` lost no assertion when its helpers moved to `experiment-homes.ts`. The lists in other tests only grew.
- **Restore, export, deletion.** `keep` fits HOWTO "Add a tenant table"; the export-delete case checks all three and that tenant B keeps its rows; no platform table of this step names a tenant, so `RESTORE_OUTSIDE` and `delete.ts` need nothing.
- **Seed row in 4330.** Other platform migrations insert rows too; `tools/standby/seeds.mjs` covers such rows on a standby. By reading, not run.
- **Later steps.** The new version check fits what TAB4S02b, S04b and S05b say they store (`tried_before`, `amount_used` and the like are `refused`).
- **Licences and secrets.** Nothing copied from elsewhere, no secret in the diff.

## Commands I ran

- `tab4-checks.mjs tests --attacks '3' …`: 4317 tests passed, with every story, attack and count asked for
- the six test files nearest to the change, `packages/server/test/isolation/experiments.test.ts` among them: 245 passed
- `pnpm check:migrations`, `pnpm check:frozen`, `names docs/DECISIONS.md …`: pass
- `pnpm db:migrate`, `--target test`, `--target split`: 0 files applied each

Not run: the three phases and the full `pnpm verify`, because I changed no code. The builder's record says exit 0 in 3,499 s.

## Notes, nothing changed

- The range also changes files the builder may not touch: `tab4-checks.mjs`, `tab4-verify.sh`, `TAB4-common.md`, `TAB4-result-texts.md`, `TAB4-result-cases.json`, `TAB4-session.md`. All came with commit 3ac1e3f7b ("TAB4: plan after review rounds 3 and 4 …"), not with the commits named after this step. It raised the time limit of the full verify from 2,700 to 5,400 s; the run is still a whole `pnpm verify`.
- Low, for the coordinator: `autobuild/steps/TAB4-common.md` line 50 still says the full run "is ended after 45" minutes; the limit is now 90.
- Known and accepted in docs/DECISIONS.md: the database lets `erp_admin` delete any platform proposal, not only a `due` one. TAB4S02b's `dropDue` has to keep that rule.
