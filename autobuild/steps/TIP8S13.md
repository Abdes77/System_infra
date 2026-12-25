# TIP8S13: Rollouts of several layers

## Outcome

A deployment that publishes several module layers makes **one** rollout of them: a company is a candidate when one of the layers is newer than its pin, and done when all are. Rollouts of one template, and those already open in a database, go on as before.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.808
- `packages/server-admin/src/fleet/rollouts/{plan,waves,tick,control,gate,alert,index}.ts` whole; `packages/db/migrations/platform/1115_rollouts.sql`
- `packages/api-contract-admin/src/contract.ts` from `rollouts` (about 1890 to 2010); `packages/server-admin/src/procedures/rollouts.ts`; `packages/server-admin/src/fleet/health.ts` (`pins`)
- `packages/server-admin/src/config/upgrade.ts` (TIP8S12); `tools/kpi/rollout.mjs`, `tools/perf/rollout-run.ts` (they create rollouts)
- all of `packages/server-admin/test/rollouts/`; `packages/server/test/isolation/rollouts.test.ts`

## Owns

New `packages/db/migrations/platform/4802_rollout_layers.sql` with its drizzle lines; `packages/server-admin/src/fleet/rollouts/*`; the rollout parts of contract and procedures; the health of pins; `packages/server-admin/test/rollouts/layers.test.ts`.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- Additive migration: `rollouts.layers jsonb` (null, or 1 to 10 `{ templateId, version }`, the first equal to `template_id`/`target_version`, which stay filled), `rollout_targets.from_versions jsonb` (null, or per template the version before). Null means what the old columns say; every reader goes through one function `layersOfRollout(row)`.
- **Overlap of old and new processes at a deployment**: an old process ticks a new rollout and would upgrade only the first layer. So a rollout with several layers is created only while no process of the old build can run: the report's line `Deploy:` says "no rollout of several layers before the deployment is complete", and creation of one is refused while the feature or setting that the neighbours use for such a switch is off (look for the pattern in the rollout code; else a constant with this reason).
- The unique index allows one open rollout per `template_id`. For several layers, creation takes an advisory lock and refuses `rollout_open` when any open rollout shares **any** template, both ways round.
- Candidates: one statement over the stored health `pins`; at least one of the layers pinned with a lower version. Tenants whose health is old are handled as today. A layer a company does not pin is not added by a rollout.
- Done: every layer that the company pinned at its start is at the target or newer (`upgradeWrittenOf` in `waves.ts` looks at one pin today). A company that got one of two by hand meanwhile is still a target for the other; one that is ahead in all is `skipped` as today.
- The upgrade is `applyUpgrade` with the list, one version. Its rollback goes back over one version and meets `layer_has_data` with the sentence; a company that is refused is reported and does not stop the others.
- Gate and alerts count companies, not layers. Health and the fleet page's data show all layers with kind, key and version.
- `create` takes `{ templateId, version }` as today or `layers`; rights stay `upgrades.run`. `KPI rollout` and the perf tool work without a change of theirs, or with one line.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `layers:` 12 (two layers, three companies with one, both and none; done when both are; one by hand meanwhile; ahead in both; an old row without `layers` goes on; the first layer must be the old columns; 11 layers; the same template twice; an open rollout that shares the second layer; the other way round; two creations at once; an unknown version)
- `rollback:` 3 (both layers back in one version; refused with `layer_has_data`, the rest goes on; `from_versions` kept)
- `killed:` 2 (between the upgrade and the target's row; run again: one version)
- `health:` 2 (12 layers shown with kind and version; candidates found over them)

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S13').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s13-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S13 verify exit $?"' > .tmp/tip8s13-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s13-verify.log | grep -q "^TIP8S13 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S13.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F13-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S13:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- `layers.test.ts` passes with the counts above, and every existing rollout test passes with no line changed
- `4802` runs on all targets twice; the migration check passes
- the report has the line `Deploy:`
- the isolation test of rollouts passes
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- The page (TIP8S15); making a rollout by itself after the seed.
