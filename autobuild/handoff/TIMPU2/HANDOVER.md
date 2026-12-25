# Hand-over of track TIMPU2 (chain D): rows out of a document's text

State of 25 December 2026, 07:10 UTC. Branch `claude/final-build-timpu2`; the run is `autobuild/plan.json` and `autobuild/state.json` (`node autobuild/ab.mjs next` says what comes).

- **Main is merged** (9d38f8b310, TIMPU1 in it): 18ea4538f. Typecheck, lint, check and the track's tests pass; no full verify of that merge yet, the next step runs one.
- **Done:** S01 to S08, each reviewed.
- **08:16 UTC: S08Ba is built** (uncommitted; `TIMPU2S08Ba.wip.patch` beside this file); its full verify had one red, `model-callers.test.ts` of main (a new caller of the model must be listed there), repaired in the commit of this note; the verify runs again (about 60 minutes: main has 114,594 tests now), then gate and review.
- **Now: TIMPU2S08Ba** (table types in one place). TIMPU2S08B ended BLOCKED: `@erp/intake` under `dependencies` of `packages/intake-docs` widens what the reading process may read. S08Ba puts it under `devDependencies`; `host.ts` stays untouched. The first attempt's work: `autobuild/failed/TIMPU2S08B.patch`.
- **Then TIMPU2S08C**, not in the plan yet: a line with `maybeHidden` is not sent to the model (ruling of the chain session, 25 December, 03:48 UTC). Its brief is `TIMPU2S08C.draft.md` beside this file; it goes into the plan (before S09) with `ab.mjs replan` once S08Ba has closed.
- **Then TIMPU2S09** (acceptance, documents) and the closing of autobuild/CHAIN.md step 6.

Fixed: `intake.documents` stays off for every customer; nothing uses `packages/intake-docs/src/process/host.ts` in a running server; `doors.ts` stays refused; nothing under `tools/checks` changes. No model key exists: nothing is measured with a real model.

Owed at the end: the screens of this track (none built), and for TIMPU: show the person what was left out as perhaps hidden; a column name is the one place where a model's own words can reach the bundle.
