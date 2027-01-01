# TIP8S13: Rollouts of several layers

## Outcome

A deployment that publishes several module layers makes **one** rollout of them: a company is a candidate when one of the layers is newer than its pin, and done when all are. Rollouts of one template, and those already open in a database, go on as before.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.808
- `packages/server-admin/src/fleet/rollouts/{plan,waves,tick,control,gate,alert,index}.ts` whole; `packages/db/migrations/platform/1115_rollouts.sql`
- `packages/api-contract-admin/src/contract.ts` from `rollouts` (1996 to 2116); `packages/server-admin/src/procedures/rollouts.ts`; `packages/server-admin/src/fleet/health.ts` (`pins`)
- `packages/server-admin/src/config/upgrade.ts` (TIP8S12); `tools/kpi/rollout.mjs`, `tools/perf/rollout-run.ts` (they create rollouts)
- all of `packages/server-admin/test/rollouts/`; `packages/server/test/isolation/rollouts.test.ts`

## Owns

New `packages/db/migrations/platform/4802_rollout_layers.sql` with its drizzle lines; `packages/server-admin/src/fleet/rollouts/*`; the rollout parts of contract and procedures; the health of pins; `packages/server-admin/test/rollouts/layers.test.ts`.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- Additive migration: `rollouts.layers jsonb` (null, or 1 to 10 `{ templateId, version }`, the first equal to `template_id`/`target_version`, which stay filled), `rollout_targets.from_versions jsonb` (null, or per template the version before). Null means what the old columns say; every reader goes through one function `layersOfRollout(row)`.
- **Overlap of old and new processes at a deployment**: an old process ticks a new rollout and would upgrade only the first layer. So a rollout with several layers is created only while no process of the old build can run: the report's line `Deploy:` says "no rollout of several layers before the deployment is complete", and creation of one is refused with `CONFLICT` `several_layers_off` **until the deployment is told that the new build serves everywhere**: the variable `LAYER_ROLLOUTS` of the admin app is `on` (read as `FLEET_TICKS` is in `apps/admin/server/worker.ts`; missing or anything else means off, and nothing fails at start). A constant would never be turned by anybody. `rollouts.list` answers `severalLayers: boolean`, so that the page says why. The line for `docs/RUNBOOK.md` and `docs/HUMAN_TODO.md` goes to TIP8S19: when, by whom, how to see it.
- The unique index allows one open rollout per `template_id`. For several layers, creation takes an advisory lock and refuses `rollout_open` when any open rollout shares **any** template, both ways round.
- Candidates: one statement over the stored health `pins`; at least one of the layers pinned with a lower version. Tenants whose health is old are handled as today. A layer a company does not pin is not added by a rollout.
- Done: every layer that the company pinned at its start is at the target or newer (`upgradeWrittenOf` in `waves.ts` looks at one pin today). A company that got one of two by hand meanwhile is still a target for the other; one that is ahead in all is `skipped` as today.
- The upgrade is `applyUpgrade` with the list, one version. Its rollback goes back over one version and meets `layer_has_data` with the sentence; a company that is refused is reported and does not stop the others.
- The answer of a rollout's rollback carries the sentence of a refused company (TIP8-F07-4): `rollbackRollout` gives `message` with `layer_has_data` since TIP8S07, but the contract of `@erp/api-contract-admin` drops it. One optional member there, and a case that reads it through the procedure; TIP8S15b shows it.
- `applyUpgrade` takes off old assignments of a role that comes (TIP8S12); the rollout keeps the count of `revoked` in what it stores of the company, if there is a place, else in the log. Since main 07ecfa14fa `rollout_targets.summary` keeps the `notices` of a plan, a write and a rollback (`storedNotices`, `summaryWithNotices`), and `rollbackRollout` answers them: they stay for a rollout of several layers, and `summary` is the place for `revoked`.
- Gate and alerts count companies, not layers. Health and the fleet page's data show all layers with kind, key and version.
- `create` takes `{ templateId, version }` as today or `layers`; rights stay `upgrades.run`. `KPI rollout` and the perf tool work without a change of theirs, or with one line.
- The rollout code has no switch of its own today. `createRollout` is `plan.ts` 289, `isOpenRolloutClash` beside it; `upgradeWrittenOf` is `waves.ts` 191 and is called at 252 and 287.
- The slow tests of this folder (`*.slow.test.ts`) run only with `ERP_SLOW_TESTS=1`: run the four of rollouts once at the end, one after the other, and say so in the report. `tools/kpi/rollout.mjs` is not part of the gate.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `switch:` 3 (missing: a rollout of two layers refused, of one as today; `on`: created; `severalLayers` in the list)
- `new admins role:` 1 (a rollout brings it, the process stops before the job: the admins have it after)
- `layers:` 12 (two layers, three companies with one, both and none; done when both are; one by hand meanwhile; ahead in both; an old row without `layers` goes on; the first layer must be the old columns; 11 layers; the same template twice; an open rollout that shares the second layer; the other way round; two creations at once; an unknown version)
- `revived:` 1 (rolled back, then a newer rollout brings the role again: the old assignment is off)
- `rollback:` 3 (both layers back in one version; refused with `layer_has_data`, the rest goes on; `from_versions` kept)
- `killed:` 2 (between the upgrade and the target's row; run again: one version)
- `health:` 2 (12 layers shown with kind and version; candidates found over them)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S13').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s13-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S13 verify exit $?"' > .tmp/tip8s13-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s13-verify.log | grep -q "^TIP8S13 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s13-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S13.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F13-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S13:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- `layers.test.ts` passes with the counts above, and every existing rollout test passes with no line changed, but for `schema.test.ts`: it lists the columns of the two tables in order and gets exactly the two new ones
- `4802` runs on all targets twice; the migration check passes
- the report has the line `Deploy:`
- the isolation test of rollouts passes
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- The page (TIP8S15b); making a rollout by itself after the seed.
