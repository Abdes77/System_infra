# TIP8S19: Acceptance and documents

## Outcome

The track is shown to be complete by one acceptance run on the reviewed code, and the documents say how module layers work and how a module is added. No product code changes here. `main` is **not** merged in this step: the orchestrator does that once, at closing.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and whole
- `autobuild/SPEC.md` and all of `autobuild/reports/TIP8S*.md` with their reviews; the lines of `docs/DECISIONS.md` under "Final build, track TIP8"
- `docs/ARCHITECTURE.md` (the parts on configuration and templates), `docs/HOWTO.md` (its list of recipes), `docs/BUILD_REPORT.md` (the last two tracks' sections as a pattern), `docs/README.md`
- `autobuild/CHAIN.md`, "Room in the acceptance time budget"; `tools/accept/suites.json`
- the acceptance step of the last archived track of chain A for the form of a report (`autobuild/archive/`)

## Owns

`docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/BUILD_REPORT.md`, `docs/README.md` (one line if a document is missing in it), `docs/OPEN_QUESTIONS.md` and `docs/HUMAN_TODO.md` only when a report asks for it, `docs/acceptance/` through the runner only.

## Do not change

Everything else. A fault in code found here goes back: write it down as `TIP8-F19-<n>`, end with `STATUS: BLOCKED`.

## Interfaces and rules

- **Requirements**: for each of Q48.801 to 809, 812 and 813 a line in the report: the test title or command that shows it, run now, not quoted from an earlier report. The question A48-52-6 (a base with `when`) has its own line.
- **Documents.** Architecture, a section "Module layers": the pins and their order, the three composing steps and the memory, the one door, the rollback that refuses with its three looks, installing with roles, publishing; tables 4800 to 4802; what is not built (choosing an industry, the pack editor). How-to, "Add a module": the folder, each member of `module.json` with one sentence, `composeStack` in tests, the shared suite, the seed, what may never be taken back, giving roles, a section's reader; and "Publish several layers" with the rule of the `Deploy:` line. Build report: what was built, the figures, what was found and repaired, what waits.
- Plain English, short sentences, English only, neutral words. Nothing of the documents that is right is taken out.
- **Merging later**: write under `For the chain session:` everything that must be looked at after the closing merge: `neutral-words` runs for the first time on this track's code; T15D's rule and `mapAll`; TIP1's three packs through `modules.test.ts` and the seed; `pnpm contract:record`; migrations 4800 to 4802 in the order of `main`; no rollout of several layers before the deployment is complete.
- The run, one after the other, nothing beside it, all on the same code: the full verify; `pnpm accept:run --only frozen:reviewed,e2e-gate:reviewed --strict`; `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate`; `pnpm kpi:k6 --gate` (the app's start is not larger); the browser tests of the admin app `pnpm test:e2e e2e/admin/` in the background with a log like the verify's (`.tmp/tip8s19-e2e.log`, last line `TIP8S19 e2e exit 0`). The whole `pnpm test:e2e` is the orchestrator's, after the merge. No new acceptance suite is added.
- The first part of the report is a table: command, exit code, time, one figure.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- none are written here; the gate reads `.tmp/verify/vitest.json` of the full run

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S19').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s19-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S19 verify exit $?"' > .tmp/tip8s19-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s19-verify.log | grep -q "^TIP8S19 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S19.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F19-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S19:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- the full run of `pnpm verify` is on the reviewed code: no commit that is no step commit of this one is newer
- each requirement has its line, and `Merge of main:`, `Copied files:`, `Deploy:`, `Frozen contracts:`, `For the chain session:` are in the report
- `docs/ARCHITECTURE.md` has "Module layers", `docs/HOWTO.md` "Add a module" and "Publish several layers", `docs/BUILD_REPORT.md` the section of TIP8
- `node tools/checks/owner-docs.mjs` and `node tools/checks/frozen.mjs --reviewed` pass
- no file outside `docs/` and the report changed
- the browser tests of the admin app passed, last line of the log
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Merging `main`, pushing, the pull request, the archive: the orchestrator.
