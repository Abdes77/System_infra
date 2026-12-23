# TS7CS02b · Join of TS6B: the later briefs against its code, and the seams with what is built

**Needs TS6A, TS6B and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready all`). When it fails because `autobuild/archive/TS6B` is missing, the merge is not there: write `STATUS: BLOCKED` with that one sentence and change nothing.

## Outcome

Track TS6B (host adapters, `migrationTargets`, `pnpm db:migrate --all`, `pnpm db:versions`, `pnpm db:create`) is in this branch, the code this track built before it fits it, and every later brief names files, functions, signatures and commands that exist. The later briefs were written from TS6B's briefs (`TS6BS01` to `TS6BS16`), which its builders were free to correct.

**You do not merge.** The session that runs the build merged TS6B's head while the run was paused, had what the merge broke repaired and reviewed, and ran the full `pnpm verify` green before it started you.

**You build only the seams below.** Everything else you find in code is described under `Open:`.

**You cannot edit the briefs in place:** the gate takes back every change in `autobuild/plan.json` and `autobuild/steps/`. You write corrected copies as part of your report; the running session puts them in place.

## Read

- autobuild/steps/TS7C-common.md, every brief from TS7CS05a on, TS7C-security-review.prompt.md, **ts7c-checks.mjs** (its names of files, suites, commands and sections), autobuild/plan.json (the `checks` of those steps); autobuild/SPEC.md "Requirements"
- `Deviations:`, `For the chain session` and `Plan changes needed` in autobuild/archive/TS6B/reports/*.md and in autobuild/reports/TS7CS03.md, TS7CS04.md, TS7CS08.md, TS7CS09a.md, TS7CS09c.md, TS7CS09b.md (grep, not whole); the lines `- TS6BS` of docs/DECISIONS.md (grep)
- autobuild/reports/TS7C-merge-2.md (the review of the merge); the code each brief names

## Owns

- autobuild/reports/TS7CS02b.md and the folder autobuild/reports/TS7CS02b-briefs/ (part of your report; rule 11 allows it for this step)
- the seams: packages/db/src/standby-registry.ts, packages/db/src/registry-write.ts, tools/db/databases.mjs, tools/standby/registry.mjs, with packages/db/test/registry/standby-seal.test.ts and tools/db/databases.test.ts (added cases); docs/DECISIONS.md (new lines at the end)

## The seams

1. `pnpm db:databases reseal` also calls `resealStandbyCredentials`, in one transaction with `resealCredentials`: either both tables are under the new key or none. Until then a key taken out of `DATABASE_SECRET_KEYS` would leave the standbys' credentials closed. Its output counts both; every existing case of databases.test.ts stays.
2. The registry's own credentials are opened in one place: `openCredential` of `registry-write.ts`, used by `openCredentials` and by `registry.mjs`. The standby table keeps its opener with its own additional data.
3. What item 4 below finds of the same kind (one rule built twice): the early code uses TS6B's, when that is a change of a call and not of behaviour. A larger one goes under `Open:`.

## What to compare, for each later brief: every path, name, signature, option, command, test file and check. Among them:

1. **Targets and migrations** (TS7CS05a, TS7CS05b): `migrationTargets`, `MigrationTarget`, `registryEnv`, `migratorDatabaseIds`, the options `all`, `databaseId`, `parallel` of `migrate()`, what a plain, an `--all` and a `--database` run print, `migrateFlagsFromArgs`, `databaseVersions`, every caller of `migrationTargets`. How the merge joined TS6B's flags with TS10A's phase (TS7CS05a, TS7CS05c): what `generated` does with `all` and `databaseId`, whether `--all --generated` is accepted, whether the phase (`applyGeneratedMigrations`, which reads `loadDbEnv`) reaches a registry database, what `standby:migrate` does with it. Does `pnpm db:migrate` still start `packages/db/src/migrate.ts`?
2. **CI, the interim** (TS7CS05b): agreed between the chains, and built by TS6BS08 (its parts "With TS7A" and "standby:migrate") or, when that step ran without TS7A, by the agent of stop 2, is job `migrate` running `pnpm standby:migrate --all`, then `pnpm db:versions --gate`, `standby:migrate --all` passing `--all` through while no standby is set and refusing when `STANDBY_URLS` is set and the registry holds a database the environment does not name, and one rule in `ci-workflow.mjs` that requires exactly that. Main's second workflow, generated-migrations.yml, with its rules and 16 fixtures, came in before: none may be missing. **Verify it in the merged workflow, the check, its fixtures and `tools/standby/migrate.mjs`**, and write what is really there into TS7CS05b (and TS7CS05a, where it names the interim). The end state of TS7CS05b does not depend on it.
3. **Hosts** (TS7CS06, TS7CS07): `DATABASE_ROLES`, `DatabaseRole`, `ensureDatabaseRoles`, `CreateInput`, `HostAdapter`, `hostFor`, `NEON_REGIONS`, `neonRequest` or its like, the calls of `tools/neon-mock`, `createDatabase` with its stages, lock and loopback rule, `removeDatabase`, the options of `pnpm db:create`; `addDatabase`, `setCredential`, `openCredential`, `requireSafeRoles`, `listDatabaseRows` of `registry-write.ts`; `CREATABLE_HOSTS`, `HOST_NOT_BUILT`, `LOOPBACK_HOSTS` and the test seams `roles` and `isLoopback`; the mark `removing` in `provider_ref`; the helpers in packages/db/test/hosts/support.ts; `tools/neon-mock` as T11F made it and TS6BS04 extended it.
4. **What the early group built** (TS7CS03, 04, 08, 09a, 09c, 09b), against TS6B's code: read their `Deviations:` and `git diff --stat` of their commits, then look for: the same thing built twice (a credential opened or sealed, a list of databases, an id rule, a scrubber, a wait); a caller of TS6B that now meets standbys or a `switched` row and does not know them (`requireMigrated` and `requireSafeRoles` after a swap, `removeDatabase`, `databases.update`, the fleet rules, `migratorDatabaseIds`); `isAuthFailure` and the pools of TS7CS09a, if TS6B or T11F touched tenant-db.ts or registry.ts; schema/platform.ts and exports.test.ts after the merge; every message of the early group that names a command of TS6B.
5. **Tracks that came along** (T11F and what else the merge brought): does anything serve registry databases to the workers, the archive or the nightly copy, or add `servingRegion`, that a later brief assumes missing?
6. **Tenancy §1.7** as merged: TS7CS03's sentence stands, with its record line and the merge line (`docs/HOWTO.md`, "How to change a frozen contract", item 3).
7. **Suites and limits** (TS7CS13): the ids and commands of the suites of TS6B and TS7A, the sums under both caps, the KPI tools, the room in the time budget: refresh the list of suites with slack in TS7CS13 (timeout and last measured seconds).
8. **Documents** (TS7CS14): the section titles named there, the next free `9.TS7C-<n>`.
9. **ts7c-checks.mjs:** `NEEDS`, `REVIEWED`, the job and secret lines of `ci`, the suite ids and paths of `suites`, the section and word lists of `docs`, the floor of 1,300 test files. Every later step protects this file, so a wrong name there would use up its attempts. Correct a name; never remove or soften a rule.

## How to correct

- Copy a brief (or ts7c-checks.mjs) that needs a change to `autobuild/reports/TS7CS02b-briefs/<same name>` and correct the copy; for a check, a `protect` list or a dependency, a full corrected copy of plan.json in the same folder.
- Correct names, paths, commands and facts. **Do not change what is required:** no "Done when" item dropped or softened, no requirement, minimum of tests, model or review changed. When a need already built a piece, the brief says "exists: use it" and keeps the proof.
- What cannot be corrected without changing a requirement goes under `Open:` with your proposal, and the brief keeps its text. Each brief stays under 140 lines.

## Done when

- `node autobuild/steps/ts7c-checks.mjs ready all` and `node autobuild/steps/ts7c-checks.mjs briefs` print ok. The second puts your copies into a temporary folder, validates the plan there, and looks up every path that a later brief names under "Read", in its tests or in `protect`: each must exist now or stand under "Owns" of an earlier or the same step. It prints those that do neither; correct each (rule 11 forbids running ab.mjs here)
- `node autobuild/steps/ts7c-checks.mjs tests packages/db/test/registry packages/db/test/hosting packages/db/test/migrate packages/db/test/hosts packages/db/test/platform/database-standbys.test.ts tools/db tools/neon-mock tools/standby tools/rehearse/test/standby.test.ts tools/checks/test/ci-workflow/ci-workflow.test.ts` prints ok: the needs' own tests and those of the early group on the joined code
- a case each for seam 1 (both tables resealed; a standby value that opens with no key stops it with nothing changed) and seam 2
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify` (the seams are code)
- the report has the parts `Compared:` (items 1 to 9 with what you found, item 2 with the lines of the merged job), `Open:` and `Plan changes needed:`. The last begins with this text, word for word, because the running session acts on it: "Do not rewrite the briefs. Read `Open:`, then put the reviewed copies in place and replan: `for f in autobuild/reports/TS7CS02b-briefs/*; do case $f in */plan.json) cp $f autobuild/;; *) cp $f autobuild/steps/;; esac; done; node autobuild/ab.mjs replan`". Then one line for each step from TS7CS05a on, and one for ts7c-checks.mjs: `- TS7CS06: corrected: <what>` or `- TS7CS06: no change`
- docs/DECISIONS.md has a line `- TS7CS02b: ...` for each seam

The gate also runs `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm db:migrate --all` and `pnpm db:versions --gate`; you need not.

## Out of scope

New behaviour beyond the seams, the merge itself, building a later step early.

## For the reviewer

Compare each copy with its original (`diff -u`): nothing required may be gone. Check items 1 to 4 yourself in the code. For ts7c-checks.mjs: is any rule gone or softer? For the seams: is one transaction really one? Correct the copies in place; do not touch autobuild/steps.
