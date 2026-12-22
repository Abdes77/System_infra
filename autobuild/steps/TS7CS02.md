# TS7CS02 · Join: main with TS6A, TS6B and TS7A, and the later briefs against the merged code

## Outcome

The three needs are in this branch and proven to work here, and every later brief of this track names files, functions, signatures and commands that exist. The later briefs were written while TS6A and TS7A
were nearly done and TS6B had 1 of 16 steps: what they say about TS6B comes from its briefs (`TS6BS01` to `TS6BS16`), which its builders were free to correct.

**You do not merge and you do not repair product code.** The session that runs the build merged `main` while the run was paused, had what the merge broke repaired and ran the full `pnpm verify` green before it started you. When
`node autobuild/steps/ts7c-checks.mjs ready` fails because an archive folder is missing, the merge is not there: write `STATUS: BLOCKED` with that one sentence and change nothing.

**You cannot edit the briefs in place:** the gate takes back every change in `autobuild/plan.json` and `autobuild/steps/`. You write corrected copies as part of your report; the running session puts them in place.

## Read

- autobuild/steps/TS7C-common.md, every brief from TS7CS03 on, TS7C-security-review.prompt.md, **ts7c-checks.mjs** (its names of files, suites, commands and sections), autobuild/plan.json (the `checks` of those steps); autobuild/SPEC.md "Requirements"
- `Deviations:`, `For the chain session` and `Plan changes needed` in autobuild/archive/{TS6A,TS6B,TS7A}/reports/*.md (grep, do not read them whole); the lines `- TS6BS`, `- TS7AS12`, `- TS7AS13` of docs/DECISIONS.md (grep)
- the code each brief names

## Owns

- autobuild/reports/TS7CS02.md and the folder autobuild/reports/TS7CS02-briefs/ (part of your report; rule 11 allows it for this step)

## What to compare, for each later brief: every path, name, signature, option, command, test file and check. Among them:

1. **Targets and migrations** (TS7CS05a, TS7CS05b): `migrationTargets`, `MigrationTarget`, `registryEnv`, `migratorDatabaseIds`, the options `all`, `databaseId`, `parallel` of `migrate()`, what a plain, an `--all` and a `--database` run print, `databaseVersions`, every caller of `migrationTargets`. Does `pnpm db:migrate` still start `packages/db/src/migrate.ts`?
2. **CI, the interim** (TS7CS05b): agreed between the chains is that TS6B lands with job `migrate` running `pnpm standby:migrate --all`, then `pnpm db:versions --gate`, `standby:migrate --all` passing `--all` through while no standby is set and refusing when `STANDBY_URLS` is set and registry rows exist, and one rule in `ci-workflow.mjs` that requires exactly that. **Verify it in the merged workflow, the check, its fixtures and `tools/standby/migrate.mjs`**, and write what is really there into TS7CS05b (and TS7CS05a, where it names the interim). The end state of TS7CS05b does not depend on it.
3. **Hosts** (TS7CS06, TS7CS07): `DATABASE_ROLES`, `DatabaseRole`, `ensureDatabaseRoles`, `CreateInput`, `HostAdapter`, `hostFor`, `NEON_REGIONS`, `neonRequest` or its like, the calls of `tools/neon-mock`, `createDatabase` with its stages, lock and loopback rule, `removeDatabase`, the options of `pnpm db:create`; `addDatabase`, `setCredential`, `openCredential`, `listDatabaseRows` of `registry-write.ts`.
4. **The engine** (TS7CS03, 04, 05a, 08, 09b to 11): what changed after b1de598a5 in `config.mjs`, `switch.mjs`, `cleanup.mjs`, `watch.mjs`, `hosting.mjs`, `targets.json`, `pg-local.mjs`, `rehearse/standby.mjs`; whether the merge with TS6A left one way to read "which databases" (`loadDbEnv` and `configuredDatabaseIds`).
5. **Tenant route** (TS7CS09a): `provenPool`, `isAuthFailure`, `sealedPool`, `poolAfterAuthFailure`, `CREDENTIAL_TTL_MS`, `forgetCredential` of `packages/db/src`; `isDbUnavailable` of `connection-failure.ts`, and whether another merged track (TS6C to TS6E, TS7B) already serves registry databases to the workers or added `servingRegion`.
6. **Tenancy §1.7** as merged: the exact end of the clause, for TS7CS03.
7. **Suites and limits** (TS7CS13): the ids and commands of TS7A's suites, the sums under both caps, the KPI tools, the room in the time budget: refresh the list of suites with slack in TS7CS13 (timeout and last measured seconds).
8. **Documents** (TS7CS14): the section titles named there, the next free `9.TS7C-<n>`.
9. **ts7c-checks.mjs:** `NEEDS`, `REVIEWED`, the job and secret lines of `ci`, the suite ids and paths of `suites`, the section and word lists of `docs`, the floor of 1,300 test files. Every later step protects this file, so a wrong name there would use up its attempts. Correct a name; never remove or soften a rule.
10. **Migration 3105:** `pnpm test tools/standby/test/tables.test.ts` (KSB4) accepts its two tables.

## How to correct

- Copy a brief (or ts7c-checks.mjs) that needs a change to `autobuild/reports/TS7CS02-briefs/<same name>` and correct the copy; for a check, a `protect` list or a dependency, a full corrected copy of plan.json in the same folder.
- Correct names, paths, commands and facts. **Do not change what is required:** no "Done when" item dropped or softened, no requirement, minimum of tests, model or review changed. When a need already built a piece, the brief says "exists: use it" and keeps the proof.
- What cannot be corrected without changing a requirement goes under `Open:` with your proposal, and the brief keeps its text. Each brief stays under 140 lines.

## Done when

- `node autobuild/steps/ts7c-checks.mjs ready` and `node autobuild/steps/ts7c-checks.mjs briefs` print ok. The second puts your copies into a temporary folder, validates the plan there, and looks up every path that a later brief names under "Read", in its tests or in `protect`: each must exist now or stand under "Owns" of an earlier or the same step. It prints those that do neither; correct each (rule 11 forbids running ab.mjs here)
- the gate runs `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --all`, `pnpm db:versions --gate` and the needs' own tests (the list in plan.json) on this tree; stop 1 ran the full verify on it before. **You need not run them**; run one only to settle a doubt, and say so
- the report has the parts `Compared:` (items 1 to 10 with what you found, item 2 with the lines of the merged job), `Open:` and `Plan changes needed:`. The last begins with this text, word for word, because the running session acts on it: "Do not rewrite the briefs. Read `Open:`, then put the reviewed copies in place and replan: `for f in autobuild/reports/TS7CS02-briefs/*; do case $f in */plan.json) cp $f autobuild/;; *) cp $f autobuild/steps/;; esac; done; node autobuild/ab.mjs replan`". Then one line for each step from TS7CS03 on, and one for ts7c-checks.mjs: `- TS7CS04: corrected: <what>` or `- TS7CS04: no change`
- nothing outside `autobuild/reports/TS7CS02*` changed; the line `Verify: not needed, no code changed`

## Out of scope

Product code, the merge, building anything early. A fault you see in the merged code is described under `Open:`.

## For the reviewer

Compare each copy with its original (`diff -u`): nothing required may be gone. Check items 1, 2, 3 and 5 yourself in the code. For ts7c-checks.mjs: is any rule gone or softer? Correct the copies in place; do not touch autobuild/steps.
