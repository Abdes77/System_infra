# TIP8S17: Attacks, and the independent review of rights and isolation

## Outcome

An agent that built nothing of this track attacks it: the isolation suite gets cases 1, 2 and 12 of the design, the rights matrix gets the rows of layers and roles, what is found is repaired. Then a second agent, that saw neither the work nor the attacks being made, reviews rights and isolation of the whole track. This step is also outline step S16.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.803, 805, 807 and "KPIs of this track"
- `docs/design/part-48.md` section 5 (lines 405 to 431), 40 to 80 (D2 to D7)
- the whole diff of the track: `git diff $(git merge-base origin/main HEAD)...HEAD -- packages apps tools`, with first attention to `packages/config/src/{compose,pins,diff}.ts`, `packages/config/src/server/{layers,layer-data}.ts`, both stores, `packages/records/src/store/presence.ts`, `packages/server/src/industry/`, `withAdminRoles` in its five places, `packages/server-admin/src/config/{layers,publish-layers,upgrade}.ts`, `packages/server-admin/src/fleet/rollouts/`, migrations 4800 to 4802
- `docs/contracts/permissions.md` 2.2, 2.9, 2.14, 7.3; `docs/contracts/configuration.md` 3.7, 7.14 to 7.16
- `packages/server/test/isolation/{jobs,tables,config-rows,resolved-cache}.test.ts`, `world.ts`; `packages/permissions/test/matrix/{delegation,portal}.test.ts` with their oracles

## Owns

New `packages/server/test/isolation/part-48-layers.test.ts`, `packages/permissions/test/matrix/part-48-layers.test.ts` with `part-48-layers-oracle.ts`; a section "Module layers (track TIP8)" in `docs/THREAT_MODEL.md`; repairs in the code of this track, each with a test that failed before. The rows that K1 and K2 write into `docs/KPI_LOG.md` and `autobuild/kpi.json`.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- **Case 1**: the composed layers of A hold nothing of B's own document and nothing composed for B's pins: 200 random pin lists for two companies, with the shared memory warm by the other, compared with an empty memory; and no reader can change what the memory hands out.
- **Case 2**: `installLayers`, `staffInstallLayers`, upgrades, rollouts, the sections and the later look with A's session, id or `commandId` for B; staff without each right; a `commandId` of B used in A. `FORBIDDEN` or the same answer as for something unknown, and no row written in either.
- **Case 12**: an office manager with `manageMembers` and `customize` whose role hides customers adds a module by every road (install, upgrade with a widened role, activate, a module that brings a `choose` role over customers, repeated and crossed with a change of their own roles): afterwards they read, count, search and export no more of any type that was there before. A role set they do not cover is refused.
- **Rights matrix** with an oracle that shares no code with the product: a base role and a module role together (union; a field hidden only while every role hides it; tags); the holder of `manageMembers` whose role hides a base type, before and after an install; each `for`; a portal role given to a member by each road (never); a widened role for user and for staff; an admin of later by each of the five roads.
- More to try: a `module.json` or pack with the key `__proto__`, a table name with a quote, a class key that is a prefix of another pack's; a word whose text is a placeholder; 40 pins; a draft or preview that shows other text or more rights than the published app (**both must use the same composed text**); a rollback with `expectedVersion` old; the notice and the refusal naming a record; the count told to someone who may not roll back; `platform_api.layer_versions` as the client's role with anything that is no list.
- A repair of the database is a new additive migration, platform 4803 or tenant 4803 on, never an edit of 4800 to 4802.
- Every hole: a test that fails first, the repair, both named in the report under `Findings:` with `TIP8-F17-<n>`; nothing found in an area is said by area under `Tried:`.
- **For the reviewer** (Fable, effort high; when the account's usage forbids it, the orchestrator uses Opus and writes `autobuild/FABLE_OWED.md`): look for yourself, not only at the attacks. The four questions of design section 5: can a module's layer widen a right of a base role; who gets which role at an install, and is `exceeds_own_rights` never gone round; do preview and draft use the same composed text as the published app; can a rollback, an undo or a restore hide a record. Name each changed frozen contract file of the whole track by its full path in the review report. Repair what you find, with a test.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `case 1:` 4, `case 2:` 9, `case 12:` 8 in the isolation file
- `layers matrix:` 14 in the matrix file, the first naming the number of compared cells
- `tried:` 8 (from the list "More to try")

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S17').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s17-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S17 verify exit $?"' > .tmp/tip8s17-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s17-verify.log | grep -q "^TIP8S17 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S17.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F17-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S17:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- both files pass with the counts above; `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass
- every finding is repaired or, when it lies in code of others, a finding for the chain session with a reason why this track is safe without it
- the report has `Tried:`, `Findings:` and the section of the threat model names each new door: the two functions, the install, the later look, the staff paths
- `node tools/kpi/industry.mjs --only KIP4 --gate --no-write` passes after the last repair (up to 12 minutes: in the background with a log)
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- The unit record, its side tables and suppliers (TIP2, TIP3, TIP7); signup links (TIP5).
