# Hand-over of track TIMPU1 (chain D): reading a document. For whoever goes on with TIMPU2

**`src/process/host.ts` is NOT safe to switch on.** Order 220: `intake.documents` stays off for every customer, nothing in a running server uses `host.ts`, `src/process/doors.ts` stays refused, nothing hosted is built.

## Where it stands (25 December 2026, 03:55 UTC)
- Closed: 24 of 24 steps. The run is in `autobuild/archive/TIMPU1/` (reports, plan, spec, gate script). `Deploy: nothing`.
- It lands in chain D's bundle on pull request 189 (board order 719), which merges `claude/final-build-timpu1-merge` (main fccd63fb6 merged at e525bcd84 and proven; merge d6e6a403d or a later commit that changes this file only). `claude/final-build-timpu1` stays at 0aa25fc27: push nothing there; pull request 215 closes by itself.
- If the bundle does not land: merge the main of that moment on top of the merge branch, then typecheck, lint, check, both `--reviewed` checks, `pnpm test packages/intake-docs`, `pnpm kpi:k1 --gate`.

## What TIMPU1 gives: `packages/intake-docs`
- `@erp/intake-docs`: `readDocument(input, runner)` gives lines, found tables with places, notices and `resume`; `drawPage`, `cutBands`, `wholeImage`, `cropPlace` give pictures; `DOC_LIMITS`; the types. The runner is always a parameter.
- `@erp/intake-docs/testing`: `madeUpDocuments()` (60, with what each must give), `borderDocuments()`, `scoreExtraction`. Tests read with `readMany` of `packages/intake-docs/test/read-many.ts`.
- `@erp/intake-docs/process`: `processRunner()`. For no customer (order 220): only the package's own tests start it.
- `host.ts` is the one file `script-sandbox` and `egress-only` allow to start a process (the owner, 22 December: "Allow the one file"). `doors.ts`, a second file to close more of the network, was never allowed and does not exist. Do not ask again: the way forward is the reader outside the server (docs/design/part-40.md, section 15).
- New in the shapes since TIMPU2 took them (it holds this track up to TIMPU1S09): `DocLine.maybeHidden?: true`, the notices `hidden_unsure` and `bodies_differ`; much more hidden text is found.
- What a document that takes the process over can do, and what nobody tried: docs/design/part-40-documents.md, D14.

## TIMPU2: its next three steps
It is not new: branch `claude/final-build-timpu2` (3a64b568b), 10 of 12 steps done, paused, "waits for TIMPU1's final head before S08B".
1. **Merge main, once the bundle is in it**, by a real merge: `git -c merge.directoryRenames=false merge origin/main`. Without that setting git puts TIMPU2's 13 briefs into `autobuild/archive/TIMPU1/steps/`. Files under `autobuild/archive/TIMPU1/`: take main's, all of them; TIMPU2's own `plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` get lost in the merge all the same (git mixes them into that archive), so before the merge commit: `git checkout 3a64b568b -- autobuild/plan.json autobuild/state.json autobuild/SPEC.md autobuild/PLAN_REVIEW.md autobuild/steps`, then look that `autobuild/steps` holds no TIMPU1 file and the archive no TIMPU2 file. A trial against d6e6a403d also conflicts in `.dependency-cruiser.cjs`, `features.ts`, `ai/tasks.ts`, `server/src/testing.ts`, `server/package.json`, five files of `server/test`, `api-contract/test/contract.test.ts`, `pins.mjs`, the workspace file, the lockfile and three documents: both sides stay. `packages/intake-docs` is main's, whole. Then run TIMPU2's own tests: more hidden text is found now, so a piece or an expected case may differ; a difference is explained, never waved through.
2. **TIMPU2S08B** (its brief is written): `Cell` and `SourceTable` come from `@erp/intake`, by `import type` and `export type` only. The two cases of `imports.test.ts` it names still have these titles.
3. **Before TIMPU2S09, decide `maybeHidden`.** TIMPU2's code does not know it: a line that perhaps nobody sees would go to the model like any other. The design says the model and the person are told (D8). Proposal: a small step with a review that marks such lines in the request and carries the two notices on. The chain session decides it. Then S09.

## Traps
- `intake.documents` comes with TIMPU2, switched off; it must stay so.
- `.dependency-cruiser.cjs` must name the package's entries, not its folder, once a server file imports it (autobuild/FINDINGS.md, TIMPU1S15). TIMPU2's `src/intake/documents` imports types only, and a test holds that.
- Test time: `damaged.test.ts` and `hostile.test.ts` are the slow suite (docs/DECISIONS.md, "test time, two sums"); never fewer cases. 58 to 82 s of wall time (TIMPU1-F5).
- `src` of the package runs with plain Node: erasable TypeScript, imports ending in `.ts`, no value import of a workspace package.
- docs/DECISIONS.md: a track's section is kept whole in a merge; look for doubled rows in FABLE_OWED.md.
- Red now and then in the whole run and not this track's when green alone: kpi.test.ts KINB9, billing-policies, prune-test-tenants, window.test.ts KINB5, scopes, feed, ads-wire-tiktok, sso/entry. Open here: TIMPU1-F3 (`pdf-runs`, once over 5 s).

## Owed
- **D12** (docs/OPEN_QUESTIONS.md, row D12; 12.TIMP-11): asked anew, NOT answered. Its sentences on the process are checked word by word (TIMPU1S19). Nothing hosted before a yes. **12.TIMP-12** is Claude's, after the yes: prove on the real host that an endless document and one that fills the memory are ended while the server is there.
- **docs/design/part-46.md, line 612** (part 46's file; the chain session posts it). True today: "Documents are read outside the server or not at all (`part-40.md`, section 15); at least until D12 is answered yes and the trial of 15.8 has passed, TAS12's reader, not built yet, is to say `reading_off`."
- Not verified: hosted functions, add-ons on the hosted disk, real scans and handwriting, PDFs of other producers, Word files against Word. The hosted build must ship `src/`, `package.json`, the dependencies, pdf.js's folders and the canvas binary as files. The rest: `autobuild/archive/TIMPU1/reports/TIMPU1S13.md`.
- The check-in task `trig_01BBzwoeAh7p89Uy32MhC1Fq` is deleted when the chain session answers "done".
