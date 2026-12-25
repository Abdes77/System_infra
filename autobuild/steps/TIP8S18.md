# TIP8S18: Measuring KIP3 and KIP4

## Outcome

Two figures of the track are measured by a command anybody can run again: what 12 layers cost a page (KIP3), and that over 1,000 histories nothing of a company is lost, half done or hidden (KIP4). This step comes before the independent review, so that the review reads the repaired code.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and "KPIs of this track"
- `tools/kpi/industry.mjs` lines 1 to 60 (the form of a figure's file), `tools/kpi/test/` (how a figure is tested), `tools/kpi/k4.mjs` and `tools/kpi/k3.mjs` (warm requests, p95)
- `docs/design/part-48.md` lines 466 to 476 (KIP3, KIP4), 395 to 404 (4.5)
- `packages/server/src/procedures` for `config.resolved` (grep), `packages/config/src/server/{loader,layers}.ts`
- `packages/server/src/industry/{install,finish,look}.ts`; `packages/server-admin/src/config/{upgrade,layers}.ts`; the tests `kill` and `ways` of TIP8S09 and S11 (how a stop is made)

## Owns

New `tools/kpi/industry/KIP3.mjs`, `KIP4.mjs` with helpers in `tools/kpi/industry/{kip3,kip4}/`; tests `tools/kpi/test/industry-layers.test.ts`; the rows the runner writes into `autobuild/kpi.json` and `docs/KPI_LOG.md`; repairs in the code of this track that the figures need.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- **KIP3**, four figures: `ratio` at most 1.25 (`config.resolved` with 12 module layers and a pack, p95 warm, over the base alone, p95 warm; 5 rounds of 400 requests each, the two mixed within a round, the median round counts); `first` at most 200 ms (first request of such a company in a fresh process, p95 of 20 processes, after the database is warm); `bytes` exactly 0 and `queries` exactly 0 (what a company with the base alone pays: size of its answer and number of statements, against the same request at the commit this track started from).
- For the last two take the numbers of the base commit once through `git worktree add` in the scratch folder, write them with the commit into `kip3/base.json`, and remove the worktree. A figure that compares the code with itself is no measurement.
- The 12 modules are made by code from a seed: together about 60 types, 600 fields, 80 pages, words in every text, `when` and options in some. `loadavg` before the start is printed; a loaded machine is said, not measured round.
- **KIP4**, figures `lost`, `half`, `hidden` exactly 0, and `histories` at least 1,000. A history is 5 to 15 steps from a seed: install a module, a pack, choose the former pack, upgrade (one, two layers), edit, publish, write a record or a value of a pack's field, delete one, roll back by each way (builder, staff, rollout, undo of an upgrade, restore in a few), two at once, a kill at every step of an install, a record between the count and the lock and just after it, a count that runs into its limit (the limit is shortened by a test hook, no wait).
- An **oracle** of its own judges: a small model that knows which own entries, versions and records must be there. It never calls `planLayers`, `leavingLayersWithData` or the stores' reads. `lost`: an own entry gone or changed that no step changed. `half`: at the end, when all jobs have run, the state is neither the one before nor after a step (version, pins, roles, row of the change). `hidden`: a record or value that the published stack cannot show 90 s after a rollback; the jobs' clock is moved, nobody waits.
- Prove that the figure can fail: `kip4` has a switch for tests that breaks one thing at a time (the look not registered, the count skipped, the roles given before the version), and each makes its figure greater than 0. A miss prints the seed, and `KIP4_SEED=<n>` runs that history alone.
- 1,000 histories run in at most 12 minutes on this machine, several companies side by side; the command runs in the background with a log, as the full verify does. `--quick` runs 40.
- When a figure is missed: find the cause, repair the code of this track with a test that failed before; never the target. A miss in code of others: `TIP8-F18-<n>`, and `STATUS: BLOCKED` if the target cannot be met.
- After the last repair run both with the file written: `INDUSTRY_STEP=TIP8S18 node tools/kpi/industry.mjs --only KIP3,KIP4 --gate`, alone on the machine, before the full verify.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `kip3:` 3 (the runner lists it with its targets; a slow answer misses; the modules made from a seed are sound and the same twice)
- `kip4:` 6 (40 histories are clean; the oracle finds a lost entry, a half state, a hidden record; the same seed gives the same history; a miss prints its seed)

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S18').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s18-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S18 verify exit $?"' > .tmp/tip8s18-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s18-verify.log | grep -q "^TIP8S18 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S18.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F18-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S18:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- `node tools/kpi/industry.mjs --only KIP3 --gate --no-write` passes on this machine
- `autobuild/kpi.json` holds `TIP8-KIP3` and `TIP8-KIP4` with `pass: true` and `docs/KPI_LOG.md` a row for each with step `TIP8S18`
- the report has the lines `KIP3:` and `KIP4:` with all figures, and `Found:` with what was repaired (or "nothing")
- the tests of the two figures pass
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- The attacks of one company on another (TIP8S17); browser time; KIP8 (TIP4).
