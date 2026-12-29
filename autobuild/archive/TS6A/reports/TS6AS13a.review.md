# Review of TS6AS13a · Documents of track TS6A

Read: the brief, the step's diff, `git show f7384f2ba -- docs`, and the code the text describes: platform migrations 3000 and 3002, tenant migration 3001, `registry.ts`, `tenant-db.ts`, `migrate.ts`, `env.ts`, `seal.ts`, `isolation-probe.ts`, `tools/db/databases.mjs`, the three APIs' hosting refusals and the CI workflow.

## Problems found and fixed

All are wrong or missing statements in documents; no code or test changed.

1. **Serious. Key rotation would have broken the portal and the job workers.** RUNBOOK "Rotate DATABASE_SECRET_KEYS" named only "both Vercel projects" and GitHub. The portal project and the two job workers also open tenant databases as `erp_client` or `erp_admin`. After `reseal` they could not open the stored credentials. Steps 2 and 4 now name every place. ARCHITECTURE section 18, the two `.env.example` comments and HOWTO step 4 name them too.
2. **Serious. Releases would have skipped a second database.** HOWTO step 3 said to "keep this variable set for every later release", but the CI job `migrate` passes only the platform URL and `main`'s. New code would then serve against a database without its migrations. HOWTO and the RUNBOOK release section now say to add the URL to that job before the database takes tenants.
3. **Medium. Closing `main` could stop signup.** HOWTO told the operator to set `main` to `--accepts-new false` without the condition. Placement uses only databases of the tenant's region, so with no other active, accepting shared database there, signup fails with `NO_DATABASE`. HOWTO says so now, and ARCHITECTURE section 3 names the region condition.
4. **Low. `pnpm isolation:probe --role client` fails with the variables HOWTO lists.** It connects as the client role and needs that role's two URLs. Added.
5. **Low. THREAT_MODEL (this track's own section)** called `hosting.enter` the first statement of every transaction. For a write it is the second. Corrected.

One line was added to `docs/DECISIONS.md`: why the documents name more processes than the brief's "both".

## The orchestrator's probe change

Acceptable. It allows one exact invented word, not a pattern and not a folder, and the reason is recorded. The word is no longer in the test; it remains only in build files that quote the old message. The probe's other rules are unchanged.

## Left as it is

- `docs/HUMAN_TODO.md` TS6A-1 says "both Vercel projects". The brief demands the exact words of the design. Whoever does it should follow HOWTO step 4, which also names the portal and the workers.
- `docs/KPI_LOG.md` rows of KDB1 say the hosting call "rides the first statement". That holds for reads only. The file is not this step's.
- **For TS6B:** the CI job `migrate` itself still knows only `main`.

## Checked and correct

- Columns, defaults, states, triggers, grants, error names, cache times, pool sizes and retry rules in ARCHITECTURE, apart from the points above.
- The `pnpm` scripts named in the new sections exist, and the `db:databases` options match the command.
- BUILD_REPORT: the KPI readings match `autobuild/kpi.json` and `docs/KPI_LOG.md`, all three K3 runs and the 64-round result match `TS6Ak3.md`, the suite rows match `suites.json`, and the named files exist.
- The two HUMAN_TODO lines are those of design section 8. No key or credential value was added.
- The test change is the one word in its two places.
- No frozen contract file changed; nothing was copied from elsewhere.

## Commands run after the fixes

| Command | Result |
| --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node autobuild/steps/ts6a-checks.mjs docs` | ok, exit 0 |
| `node autobuild/steps/ts6a-checks.mjs nosecret` | ok, exit 0 |
| `node tools/checks/report.mjs` | ok, exit 0 |
| `pnpm test packages/server/test/feed/expire-job.test.ts` | 10 of 10 passed |

The full `pnpm verify` was not run: only documents and comments changed.
