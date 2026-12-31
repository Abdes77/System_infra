# TIP8S17: Attacks, and the independent review of rights and isolation

## Outcome

An agent that built nothing of this track attacks it: the isolation suite gets cases 1, 2 and 12 of the design, the rights matrix gets the rows of layers and roles, what is found is repaired. Then a second agent, that saw neither the work nor the attacks being made, reviews rights and isolation of the whole track. This step is also outline step S16.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.803, 805, 807 and "KPIs of this track"
- `docs/design/part-48.md` section 5 (lines 405 to 431), 40 to 80 (D2 to D7)
- first `git diff --stat $(git merge-base origin/main HEAD)...HEAD`, then the diff of these files only: `packages/config/src/{compose,pins,diff}.ts`, `packages/config/src/server/{layers,layer-data}.ts`, both stores, `packages/records/src/presence.ts`, `packages/server/src/industry/`, `withAdminRoles` in its five places, `packages/server-admin/src/config/{layers,publish-layers,upgrade}.ts`, `packages/server-admin/src/fleet/rollouts/`, migrations 4800 to 4802. Tests, fixtures, `packages/i18n/locales` and `apps/admin` only where an attack leads there
- `docs/contracts/permissions.md` 2.2, 2.9, 2.14, 7.3; `docs/contracts/configuration.md` 3.7, 7.14 to 7.16
- `packages/server/test/isolation/{jobs,tables,config-rows,resolved-cache}.test.ts`, `world.ts`; `packages/permissions/test/matrix/{delegation,portal}.test.ts` with their oracles

## Owns

New `packages/server/test/isolation/part-48-layers.test.ts`, `packages/permissions/test/matrix/part-48-layers.test.ts` with `part-48-layers-oracle.ts`; a section "Module layers (track TIP8)" in `docs/THREAT_MODEL.md`; repairs in the code of this track, each with a test that failed before. `pnpm kpi:k1` and `pnpm kpi:k2` write `autobuild/kpi.json` only; **the two rows of the track for K1 and K2 in `docs/KPI_LOG.md` are written by hand here**, step `TIP8S17`, in the form of the newest rows of K1 there.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- **Case 1**: the composed layers of A hold nothing of B's own document and nothing composed for B's pins: 200 random pin lists for two companies, with the shared memory warm by the other, compared with an empty memory; and no reader can change what the memory hands out.
- **Case 2**: `installLayers`, `staffInstallLayers`, upgrades, rollouts, the sections and the later look with A's session, id or `commandId` for B; staff without each right; a `commandId` of B used in A. `FORBIDDEN` or the same answer as for something unknown, and no row written in either.
- **Case 12**: an office manager with `manageMembers` and `customize` whose role hides customers adds a module by every road (install, upgrade with a widened role, activate, a module that brings a `choose` role over customers, repeated and crossed with a change of their own roles): afterwards they read, count, search and export no more of any type that was there before. A role set they do not cover is refused. **The rights core, each with its own attack**: `customize` without `manageMembers` hands out roles, and the grant is lost between version and roles; an admins role that the company widened in its own document, on every road; an install judged against held, unheld and mapped roles, typed tables and a base rule under `when`; rollback, then the module added again, so that old assignments wake up; a new admins role by upgrade and by rollout, with a stop between; a publish that turns a held role into a manager. **And from the second review**: A's admins' role taken off, then B installed, also with a stop between; an old assignment before an upgrade and before a rollout, not only before an install; a manager made by the publish of somebody who does not hold A's admins' role, for a colleague and for themselves; the directory with a person at the limit of roles, and with a changed admins' role; a role that only an API key, a webhook, a portal user, a workflow or a waiting run holds.
- **An install beside a writer that hands a role on.** Since main ebb138158a a webhook endpoint, the default roles of a sign-on connection, the map of the directory's groups and the token of the directory feed are judged in the transaction that writes, on the version it holds (`holdingPublished` and `withCoverage` in `packages/server/src/delegation.ts`; `packages/server/test/procedures/role-writers.test.ts` shows how to stop in between). An install has to meet them the same way, as an API key does (`window:` in `packages/server/test/industry/`): `case 12:` gets both orders for each of these writers, with an install in place of the publish: the entry first, then the install sees it under the lock and judges it; the install first, then the writer is judged again by the new version.
- **Rights matrix** with an oracle that shares no code with the product: a base role and a module role together (union; a field hidden only while every role hides it; tags); the holder of `manageMembers` whose role hides a base type, before and after an install; each `for`; a portal role given to a member by each road (never); a widened role for user and for staff; an admin of later by each of the five roads and by the job `industry.admins`.
- `case 12:` has at least these five by name: A's role stays off when B is installed; the same after a stop; an upgrade wakes no old assignment; a publish gives no admins' role the publisher does not cover; the directory at the limit keeps the manager's role and computes the next person.
- More to try: a `module.json` or pack with the key `__proto__`, a table name with a quote, a class key that is a prefix of another pack's; a word whose text is a placeholder; 40 pins; a draft or preview that shows other text or more rights than the published app (**both must use the same composed text**); a rollback with `expectedVersion` old; the notice and the refusal naming a record; the count told to someone who may not roll back; `platform_api.layer_versions` as the client's role with anything that is no list.
- A repair of the database is a new additive migration, platform 4803 or tenant 4803 on, never an edit of 4800 to 4802.
- Every hole: a test that fails first, the repair, both named in the report under `Findings:` with `TIP8-F17-<n>`; nothing found in an area is said by area under `Tried:`.
- **For the reviewer** (Opus, effort high, an agent that saw neither the work nor the attacks being made; the orchestrator adds the line of TIP8S17 to `autobuild/FABLE_OWED.md`): look for yourself, not only at the attacks; read the whole diff of `packages`, `apps` and `tools` without fixtures and catalogs. The four questions of design section 5: can a module's layer widen a right of a base role; who gets which role at an install, and is `exceeds_own_rights` never gone round; do preview and draft use the same composed text as the published app; can a rollback, an undo or a restore hide a record. Name each changed frozen contract file of the whole track by its full path in the review report. Repair what you find, with a test.
- **Hard rule (design D5): the roles of a module never give anybody more than the acting person may give.** Only `covers` with `withDelegation` (`packages/server/src/delegation.ts`) and `roleDelegationIssues` (`packages/config/src/delegation-check.ts`) decide it; no second judgment is written, and a doubt is a refusal. The one exception is the system giving `for: "admins"` roles to holders of `manageMembers`, and only through `systemAdminRoles`. Try to break exactly this: each road, crossed with a change of the acting person's own roles, with a role widened by an upgrade, and with the job that finishes an install.
- A new test file here that changes process-wide things (a registry, the environment, a clock) starts and ends as `FRESH_MODULE_REASONS` in `vitest.config.ts` says; the two suites of isolation and permissions always run in a process of their own.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `case 1:` 4, `case 2:` 9, `case 12:` 29 in the isolation file
- `layers matrix:` 14 in the matrix file, the first naming the number of compared cells
- `tried:` 8 (from the list "More to try")

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S17').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s17-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S17 verify exit $?"' > .tmp/tip8s17-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s17-verify.log | grep -q "^TIP8S17 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s17-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S17.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F17-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S17:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- both files pass with the counts above; `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- every finding is repaired or, when it lies in code of others, a finding for the chain session with a reason why this track is safe without it
- the report has `Tried:`, `Findings:` and the section of the threat model names each new door: the two functions, the install, the later look, the staff paths
- while repairing, `node tools/kpi/industry.mjs --only KIP4 --quick --no-write` (40 histories) and `KIP4_SEED=<n>`; the full run of KIP4 is the gate's, on the final code
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- The unit record, its side tables and suppliers (TIP2, TIP3, TIP7); signup links (TIP5).
