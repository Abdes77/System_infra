# TIP8S19: Acceptance and documents

## Outcome

The track is shown to be complete by one acceptance run on the reviewed code, and the documents say how module layers work and how a module is added. No product code changes here. `main` is **not** merged in this step: the orchestrator does that once, at closing.

Needs of a later part of TIP1: none for its gate. The closing does need one: the track closes only on a `main` that holds TIP1, and then the three real packs and `neutral-words` are run (list under "Merging later").

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and whole
- `autobuild/SPEC.md`; of `autobuild/reports/TIP8S*.md` only what the documents need: `grep -nE -A12 '^(For other tracks|For the chain session|Deploy|Found|Findings|Deviations):' `; the lines of `docs/DECISIONS.md` under "Final build, track TIP8"
- `docs/ARCHITECTURE.md`: only its headings (`grep -n '^##'`), "## 8. Configuration" (line 2684) to "Workflows in the configuration" (2824), and "Cache of resolved configurations" (6113 to 6160). `docs/HOWTO.md`: its headings and "Add a record type to the CRM template" (97 to 123). `docs/BUILD_REPORT.md`: "Final build, track TIMPVH" (from 9064) as a pattern. `docs/RUNBOOK.md` 405 to 432 and 715 to 780. These files are up to 1.5 MB: never read one whole; the orchestrator corrects the lines just before the step
- `autobuild/CHAIN.md`, "Room in the acceptance time budget"; `tools/accept/suites.json`
- `autobuild/archive/TIP9/reports/TIP9S08.md` for the form of a report

## Owns

`docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/README.md` (one line if a document is missing in it), `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md` (the line of `LAYER_ROLLOUTS`), `docs/OPEN_QUESTIONS.md` only when a report asks for it, `docs/KPI_LOG.md` and `autobuild/kpi.json` through the KPI commands (the rows of K1, K2 and K6 by hand), `docs/acceptance/` through the runner only.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything else. A fault in code found here goes back: write it down as `TIP8-F19-<n>`, end with `STATUS: BLOCKED`.

## Interfaces and rules

- **Requirements**: for each of Q48.801 to 809, 812 and 813 a line in the report: the test title or command that shows it, run now, not quoted from an earlier report. The question A48-52-6 (a base with `when`) has its own line.
- **Documents.** Architecture, a section "Module layers": the pins and their order, the three composing steps and the memory, the one door, the rollback that refuses with its three looks, installing with roles, publishing; tables 4800 to 4802; what is not built (choosing an industry, the pack editor). How-to, "Add a module": the folder, each member of `module.json` with one sentence, `composeStack` in tests, the shared suite, the seed, what may never be taken back, giving roles, a section's reader; and "Publish several layers" with the rule of the `Deploy:` line. Build report: what was built, the figures, what was found and repaired, what waits.
- Plain English, short sentences, English only, neutral words. Nothing of the documents that is right is taken out.
- **Merging later**: write under `For the chain session:` everything that must be looked at after the closing merge: `neutral-words` runs for the first time on this track's code; TIP1's three packs through `modules.test.ts`, `shippedPacks()` and the seed (the track closes only on a `main` that holds TIP1); `pnpm contract:record`; migrations 4800 to 4802 in the order of `main`; `node tools/kpi/industry/kip3/take-base.mjs <new merge base>` and then KIP3; no rollout of several layers before the deployment is complete.
- **One order, nothing beside another**: (1) write the documents; (2) `pnpm typecheck`, `pnpm lint`, `pnpm check`; (3) the one full verify, then at once the copy of `vitest.json`; (4) `pnpm accept:run --only frozen:reviewed,e2e-gate:reviewed --strict`; (5) `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`; `pnpm kpi:k6 --gate` (the app's start is not larger); (6) `INDUSTRY_STEP=TIP8S19 node tools/kpi/industry.mjs --only KIP3,KIP4 --gate`, in the background with a log: TIP8S17 may have repaired what TIP8S18 measured; (7) the browser tests of the admin app `pnpm test:e2e e2e/admin/` in the background with a log like the verify's (`.tmp/tip8s19-e2e.log`, last line `TIP8S19 e2e exit 0`). The whole `pnpm test:e2e` is the orchestrator's, after the merge. No new acceptance suite is added. (8) The report. After the verify only `autobuild/kpi.json`, `docs/KPI_LOG.md`, `docs/acceptance/` and the report change; that needs no second verify.
- The first part of the report is a table: command, exit code, time, one figure.
- Before the run: `git rev-parse --is-shallow-repository` must say `false`, else `git fetch --unshallow origin`. In a shallow clone `frozen.mjs --reviewed` fails with "no merge commit holds" for records of other tracks (it did on 29 December).
- `pnpm accept:run` knows no `--help` and ignores what it does not know: without `--only` it starts every suite, the whole verify first. Always name `--only`.
- No new test was lost: `node tools/test/count.mjs --compare tools/test/count-baseline.json .tmp/tip8s19-vitest.json`. The baseline itself is written anew by the orchestrator at closing.
- `docs/RUNBOOK.md` gets four things the steps hand over: publishing modules and packs only once the new build serves (`--new-build-serves`, TIP8S14); **`LAYER_ROLLOUTS=on` in the admin app once the new build serves everywhere** (TIP8S13), with a line in `docs/HUMAN_TODO.md` for who sets it; after a workspace is opened again, `pnpm jobs:rebuild --tenant <id>` (TIP8S09b, S11); how to see an install that ended `undone` and a repair that was refused.
- `Merge of main: <sha>`: the full id of `git merge-base origin/main HEAD`, the `main` this track holds, since nothing is merged here.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- none are written here; the gate reads `.tmp/tip8s19-vitest.json`, the copy of the report of the full run

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S19').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- The one whole verify (point 3 of the order above, not last), started detached: `mkdir -p .tmp && rm -f .tmp/tip8s19-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S19 verify exit $?"' > .tmp/tip8s19-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s19-verify.log | grep -q "^TIP8S19 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s19-verify.log`. The first command after it is `cp -p .tmp/verify/vitest.json .tmp/tip8s19-vitest.json`: every later `verify.mjs`, also with `--only`, empties `.tmp/verify`, and the gate reads the copy.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S19.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F19-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S19:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- `KIP3` and `KIP4` pass on the reviewed code, with rows of step `TIP8S19`
- `docs/RUNBOOK.md` and `docs/HUMAN_TODO.md` say how `LAYER_ROLLOUTS` is turned on
- the full run of `pnpm verify` is on the reviewed code: no commit that is no step commit of this one is newer
- each requirement has its line, and `Merge of main:`, `Copied files:`, `Deploy:`, `Frozen contracts:`, `For the chain session:` are in the report
- `docs/ARCHITECTURE.md` has "Module layers", `docs/HOWTO.md` "Add a module" and "Publish several layers", `docs/BUILD_REPORT.md` the section of TIP8
- `node tools/checks/owner-docs.mjs` and `node tools/checks/frozen.mjs --reviewed` pass
- no file outside `docs/`, `autobuild/kpi.json` and the report changed
- the browser tests of the admin app passed, last line of the log
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Merging `main`, pushing, the pull request, the archive: the orchestrator.
