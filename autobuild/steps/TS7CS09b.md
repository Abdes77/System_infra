# TS7CS09b · The switch-over of a region and the swap of the credentials

**Needs TS6A and TS7A merged here, main of 23 December 2026 and TS7CS09c** (`node autobuild/steps/ts7c-checks.mjs ready main`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing). Track TS6B is not here yet: import nothing of it (`registry-write.ts`, `migrate-targets.ts`, `versions.ts`, `create.ts`, `hosts/`), and change none of the files it is moving or rewriting: `tools/db/databases.mjs`, `packages/db/src/migrate.ts`, `.github/**`, `tools/checks/ci-workflow.mjs`. The names below were read on 23 December 2026 in the finished code of TS6A (1d8fa6c3a) and TS7A (3e2d258fb), and compared with main b97228fce: main changed nothing in the switch, the registry, `feed:reset` or `jobs:rebuild`. Of main's new parts two meet the switch: the reporting copy (TS7CS09c) and the generated tables (TS7CS05c).

## Outcome

`pnpm standby:switch --region <r>` switches every pair of a serving region and then makes the registry point at the new primaries, so every tenant is reached on the former standby without a changed variable, and the old side is the standby-to-be for the way back (Q31.34, Q31.36; design 2.14, 5.3).
This decides which database a tenant's request reaches: an independent security review reads it before the track closes.

## Read

- autobuild/steps/TS7C-common.md (section 2); tools/standby/switch.mjs (header, `switchStages`, `readState`, `cleanupDecision`, `open`, `reportOf`, `runSwitch`, `execute`), registry.mjs, after-switch.mjs (`afterEnv`), config.mjs (`standbyEnv`), hosting.mjs (`prepareHosting`, with `copyVariables` and `databaseIds` of TS7CS09c)
- packages/db/src/standby-registry.ts, seal.ts, registry.ts (`forgetCredential(id, role, env?, refusedUrl?)`, as TS7CS09a left it); tools/db/feed-reset.mjs, tools/jobs/rebuild.ts (headers: how each finds its databases)
- tools/standby/test/switch.test.ts lines 1 to 120, switch-back.slow.test.ts lines 1 to 120, switch-lost-primary.slow.test.ts lines 1 to 80

## Owns

- tools/standby/switch.mjs, tools/standby/swap.mjs (new), tools/standby/after-switch.mjs, tools/standby/config.mjs (`standbyEnv` without `main`), tools/standby/registry.mjs; packages/db/src/standby-registry.ts (`swapStandbyCredentials`); repairs in tools/standby/cleanup.mjs and tools/standby/setup.mjs that the way back shows
- tools/standby/test/switch-registry.test.ts, tools/standby/test/switch-registry.slow.test.ts, tools/standby/test/switch-region-lost.slow.test.ts (new); docs/DECISIONS.md (new lines at the end)

## Interfaces

- **Options.** `--registry` (every region), `--region <r>`, for a new switch and with `--resume`; the configuration is `loadRegistryConfig(env, { region, disaster, purpose })`. **Without them nothing changes**: same stages, same state file. With them the state file holds `registry: true`, `region` and `lost`, and the stage `registry` stands between `open` and `hosting`; a planned switch counts it to the pause. `--resume` with other options than recorded is refused.
- **One bad database never stops a disaster switch.** A new switch takes usable pairs only; a `switched` pair is loaded for cleanup, rebuild and `--resume`, never for a new switch. In disaster mode a registered pair that does not load or fails its preflight (no subscription, `copying`, unreachable, a missing or wrong credential) is left out and named as lost, with its reason, in the plan, the state file and the report; so is a database without a standby. Only the platform's pair is fatal. `--confirm` names the pairs that are switched. Planned mode stays strict: any of these refuses before stage 1.
- **Credentials are proven before they are used.** The planned preflight and `--dry-run` try the standby's sealed `client` and `admin` as `standby:check` does (TS7CS04). The stage `registry` connects with both to the side this run opened and requires `hosting.settings.database_id` to be this database's id, **before** it commits; a failure leaves the row as it was and stops there, naming database and role.
- **The stage `registry`**, per registered pair, on the platform's primary *of now* (the side just opened when the platform's pair is in the run), one transaction for each database: lock its rows of `platform.databases` and `platform.database_standbys`, then its credentials on both tables `for update`; open each, seal it again under the other table's additional data, write.
  - Roles: `migrator`, `replicator`, `client`, `admin` must be on both. Another role that only the registry has (`dispatch`, `backup`) moves to the standby's table and is missing in the registry afterwards; the report says what that means: "no jobs run for b", "b has no nightly copy now".
  - `host` and `provider_ref` of the two rows change places too (not in design 2.14: `pnpm db:create --remove` and the restore source would otherwise act on the wrong project); `region` stays. The standby's row becomes `switched`; an environment pair's row only gets the state.
- **Whether a database was swapped already** is read from the databases, never from `state` or the file. **The side this run opened must answer and say `primary`** for this pair; when it does not answer, or says anything else, the switch stops with nothing written, also at `--resume`. Only the side this run left may be unreachable. With both `primary` the later `changed_at` must be the opened side's. The rule of `cleanupDecision`: share it, do not copy it. The registry reaches the opened side already: `unchanged`.
- **After the swap a `--resume` sees the registry turned round.** The state file records per pair which side was opened (`standby`), so no stage after `registry` takes the old side for the new. `migratorEnv` of the after-commands holds the environment's pairs only: for a registered one the swapped registry answers, and a variable would win over it. `standbyEnv` accepts a list without `main`.
- **Hosting.** Only the region's targets. With none, `hosting` and `health` are `skipped`, and `after` still runs with the operator's environment, because `jobs:rebuild` belongs to every switch.
- **Reporting copies** (TS7CS09c built it for the environment's pairs): `prepareHosting` gets the ids of **every** pair the run switches, the registered ones too, so `REPORTING_TENANT_DATABASE_URL_<ID>` of each is cleared or set; a lost database keeps its variable. In a region without a target nothing can be cleared: the report names the variables to unset for the switched ids. A `--resume` clears what the state file recorded, whatever the environment now says.
- The report and the KPI row name the region, the swapped and the lost databases and the seconds of the stage, and one line: "`BACKUP_DATABASES` still names the old side of <names>: change it, or the nightly copy goes on copying a closed database" (not for registry entries, when the backup reads the registry). `forgetCredential` for the swapped ids. No URL, sealed value or key id in the state file.

## Tests

`switch-registry.test.ts` (ordinary, stages and connections injected): options, plan and state file with and without the registry; a resume after each stage; each refusal of planned mode and the same case left out in disaster mode (missing credential, `copying`, `switched`, unreachable; the platform's pair fatal); **the opened side does not answer in stage `registry` while the old one says `primary`** (a failed fence): stopped, nothing written; `migratorEnv` without registered pairs and without `main`; no target in the region, with the reporting variables named; `REPORTING_TENANT_DATABASE_URL_B` cleared for a registered `b`, not for a lost `c`; no secret in any line.
`switch-registry.slow.test.ts` (clusters A and B; platform, `main` by the environment, `b` by the registry, with the fixture of TS7CS04): a planned switch of `eu` with a target of driver `manual`, stopped at `hosting`, then `--resume`: the feed epoch of `b`'s tenant is raised and the pointer of an unprocessed outbox row is there **on B**, both unchanged on A; that tenant reads and writes through `getTenantDb` on B in a process that had its pool open, and a reporting read of that process, whose `REPORTING_TENANT_DATABASE_URL_B` names `b` on A (usable before the switch), runs on B with `source: 'main'`; the old side refuses `erp_client` and `erp_admin`; each value opens only in its new place;
stopped between two swaps, and after the commit but before the file, then `--resume`: right and only once; a wrong `client` password in the standby's table: planned refused before the fence; then the way back: cleanup, `standby:init --registry --rebuild`, a planned switch, the credentials where they started; `--region na`: `b` in `eu` and the platform stay.
`switch-region-lost.slow.test.ts`: A stopped, a second registry database `c` whose standby is broken: the registry is read from the platform's standby, platform, `main` and `b` are served on B, `c` is named as lost, exit 0; a second disaster switch with `b` still `switched` does not stop on it; the region stays down: `standby:status --registry` and `standby:watch --registry --once` answer within seconds with the old variables and with the new (migrations and versions in the same state: TS7CS05a, TS7CS05b).

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests tools/standby/test/switch-registry.test.ts:18 tools/standby/test/switch-registry.slow.test.ts:10 tools/standby/test/switch-region-lost.slow.test.ts:5 tools/standby/test/switch.test.ts tools/standby/test/switch.slow.test.ts tools/standby/test/switch-back.slow.test.ts tools/standby/test/switch-lost-primary.slow.test.ts tools/standby/test/cleanup.test.ts tools/standby/test/hosting.test.ts packages/db/test/registry/fenced.slow.test.ts` prints ok
- `pnpm rehearse:standby --gate` exits 0 (KSB1 to KSB3; the gate runs it too)
- the report has the line `Verify: exit 0 in <n> s` from one full `pnpm verify`
- docs/DECISIONS.md has lines `- TS7CS09b: ...` for: the stage and its place, the databases decide what was swapped, a lost database does not stop a disaster switch, credentials proven before the commit, `host` and `provider_ref` swapped, a role on one side only, the after-commands and the registry

The gate also runs `pnpm kpi:k1 --gate`; you need not.

## Out of scope

A way back on roles made by the command alone (`pg-local.mjs` gives both sides' rights): TS7CS10. The refetch (TS7CS09a), the proof of a reporting copy and `copyVariables` (TS7CS09c), the targets' own rules (TS7CS08), the rehearsal (TS7CS10), automatic switching. Rule 14: no search.

## For the reviewer

The track's security review follows yours. Try to end with a registry that points at the old side, at two sides, or at another tenant's database: stop the process at every statement of the swap, run two switches at once, swap twice, resume with a changed environment.
