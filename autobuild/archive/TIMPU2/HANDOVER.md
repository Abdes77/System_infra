# Hand-over of track TIMPU2: rows out of a document's text

State of 25 December 2026, 14:50 UTC, parked by chain E (the account is near its weekly limit). Branch `claude/final-build-timpu2-e`; it replaces `claude/final-build-timpu2` of chain D, to which nothing more is pushed. The run is `autobuild/plan.json` and `autobuild/state.json`; 10 of 12 steps are closed.

## Where it stands

- **Main is merged** up to 1d977f9e2b (merge commit 6f86a7ac3). Four conflicts, both sides kept, main's entry first; no decision in isolation or permissions code, so no review is owed for the merge.
- **S01 to S08** are done and reviewed.
- **TIMPU2S08Ba** (table types in one place) is built, committed and pushed (649fbccbd). Its full `pnpm verify` ended with exit 0 (13:51 to 14:40 UTC, 116,313 tests) and its gate passed. **Its review is owed**; no agent was started for it, because the park order forbade new agents. `TIMPU2S08Ba.wip.patch` beside this file is used up: do not apply it again.

## To go on

1. On a copy of this branch: set `branch` in `autobuild/plan.json` to the copy's name, `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `node autobuild/ab.mjs takeover`, then `node autobuild/ab.mjs start`. It prints the review of TIMPU2S08Ba (Opus, high, an agent that did not see the work). Start it, then run the gate.
   - The review will meet one open point, written in `docs/DECISIONS.md` and in `autobuild/reports/TIMPU2S08Ba.md`: where development packages are installed, the reading process can read `packages/intake` through the link `packages/intake-docs/node_modules/@erp/intake`. The real path is refused, the command line is unchanged and nothing loads the package. The cause is `OWN` in `packages/intake-docs/src/process/host.ts`, which this step may not change. The brief asks the reviewer to prove that the process starts "without `@erp/intake` readable": by that link it is readable.
2. **TIMPU2S08C** (a line with `maybeHidden` is not sent to the model) is not in the plan yet. Its brief is `TIMPU2S08C.draft.md` beside this file. After S08Ba has closed: copy it to `autobuild/steps/TIMPU2S08C.md`, add the step to the plan before S09, let S09 depend on it, run `node autobuild/ab.mjs replan`, then build, review, close.
3. **TIMPU2S09** (acceptance, documents), then the closing (`autobuild/CHAIN.md`, step 6) and READY to the chain session that holds the track.

A full `pnpm verify` took 49 minutes here on 4 CPUs, with the machine to itself; the S08C brief still says 17 to 27.

## Fixed

`intake.documents` stays off for every customer; nothing uses `packages/intake-docs/src/process/host.ts` in a running server; `doors.ts` stays refused; nothing under `tools/checks` changes. No model key exists: nothing is measured with a real model.

## Owed at the end

The screens of this track (none built), and for TIMPU: show the person what was left out as perhaps hidden; a column name is the one place where a model's own words can reach the bundle.

## Chain E's session

Check-in `trig_01XwXCWbz2sTgJcYovX3siNj` is disabled. The session waits for its chain session (weekly reset: Thursday 31 December, 21:10 UTC) and pushes nothing if another chain takes the track.
