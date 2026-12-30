# TUI05S11c · The check of a workflow draft keeps a moved hidden field hidden

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Two rules of the board for every step (orders 118 and 143): every `fc.assert(...)` is awaited or returned, and every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited; the reviewer looks for both in each new or changed test. A field type this step does not know by name (main now has `legalEntity`, more will come) must never break a list, a picker, an editor or a view: it falls back to the general case, and where the step lists field types a test proves that once. Orders 159 and 160: nothing else runs beside a full verify (`tui05-checks.mjs verify` takes both heavy places). No procedure is named `bind`, `valueOf`, `toString` or `toJSON`, and `inbox.settings.bind` and `schedule.settings.bind` are not called: the oRPC client sends no request for these names. Where this step shows success after a call to the API, at least one test fakes oRPC's link under the real client, not the whole client, so that a call that sends nothing is seen.

Depends on: TUI05S11b.

## Gate note

The gate runs this step's checks in `autobuild/plan.json`, not the full `pnpm verify` (1,000 s and more here; `autobuild/CHAIN_C.md`, difference 8). You run it once in full, when work and report are otherwise done:

1. `setsid nohup node autobuild/steps/tui05-checks.mjs verify TUI05S11c >/dev/null 2>&1 &`
2. Until it prints `exit <code> in <n> s`: `for k in $(seq 1 17); do tail -n 1 .tmp/TUI05S11c-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI05S11c-verify.log`
3. Exit 0: the report gets `Verify: exit 0 in <n> s`. Exit 1: `node autobuild/steps/tui05-checks.mjs verified TUI05S11c` says whether only known reds failed, and in which files: then the report gets `Verify: exit 1, known reds only: <files>`, and the same command runs them alone. Any other red: mend it, or, when your change cannot reach it, start again at 1; three full runs at most, then `STATUS: BLOCKED` with the files' names.
4. Change nothing under `packages/`, `apps/`, `tools/` or `e2e/` after 1: the gate compares every file with the start of the run.

**Reviewer:** changed no code: run only the step's commands. Changed product code: run the full verify once more, which replaces the log. Its line then goes into `autobuild/reports/TUI05S11c.review.md`.

**Speed:** independent commands side by side in one call; narrow test files while you build, one browser spec at a time; the full run once, at the end, in the background. The narrow commands: `pnpm test packages/server/test/workflows/check-draft-rights.test.ts packages/server/test/workflows/check-procedure.test.ts packages/server/test/workflows/publish-check-computed.test.ts packages/server/test/procedures/formulas-draft-types.test.ts packages/server/test/procedures/formulas.test.ts`. Browser and KPI runs go through `node autobuild/steps/tui05-checks.mjs heavy <command…>` (at most two heavy runs on
this machine; `heavy --alone` for a KPI or a time you report). In a worktree, everything that starts a database, a server or a browser runs through `bash autobuild/steps/tui05-iso.sh tui05s11c <command…>` (what it writes is thrown away except `.tmp`; it has its own database cluster, so never call `pg_ctlcluster` inside it).

**In every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent. No limit raised, no test skipped, retried or loosened. Every `fc.assert(…)` is awaited or returned: with fast-check 5 it answers a promise, and without `await` or `return` the test cannot fail. Every gate looks (`tui05-checks.mjs asserts <step>` does it alone); the reviewer also runs `git grep -n -E '^\s*fc\.assert\(' -- '*.test.ts' '*.test.tsx'` and looks at each hit in a file of this step. Report `autobuild/reports/TUI05S11c.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`. Every
default you take: one line `- TUI05S11c:` in `docs/DECISIONS.md`. This step repairs one server procedure, as the second review of S11b proved it leaky. Stop every server and process you started.

## Outcome

Whoever checks a workflow in the draft learns nothing about a field that is hidden from them, wherever the draft has moved it and whatever formula the draft gave it.

## Read

- CLAUDE.md, docs/REQUIREMENTS.md section 12; autobuild/reports/TUI05S11b.review.md, sections "Second review" and "workflows.check" (the proven steps); docs/design/part-07.md 2.26
- packages/server/src/procedures/formulas.ts (`draftPolicy`, `check`: the same way of asking), packages/server/src/procedures/workflows.ts (`check`, `visibleSchema`), packages/server/src/workflows/{caller-holder.ts,publish-check.ts}
- packages/server/test/workflows/{check-procedure,publish-check-computed}.test.ts, packages/server/test/procedures/formulas-draft-types.test.ts

## Cause

`workflows.check` filters the draft's schema with the published rights by record type and field id. A published hidden field that the draft moves to a readable type, or a calculated field over a hidden one whose formula the draft rewrote, is no longer hidden there.

## Owns

- packages/server/src/procedures/workflows.ts: the `check` procedure and what it alone uses, nothing else of the file (the track TUI04 works beside us in it)
- packages/server/src/workflows/draft-policy.ts (new): `draftPolicy` and `keptBack`, moved there word for word out of packages/server/src/procedures/formulas.ts, because that file already imports from workflows.ts; formulas.ts imports it from there and exports it on, so its tests stay as they are
- packages/server/test/workflows/check-draft-rights.test.ts (new)
- docs/DECISIONS.md, one sentence in docs/ARCHITECTURE.md at `workflows.check`

## Interfaces

- `check` judges the draft with `draftPolicy` of formulas.ts, called as `formulas.check` calls it (published version, `settled`, the feature `builder`). `draftPolicy` itself is only moved, not changed; no import cycle.
- Hiding more is the whole aim. Whether a record type that is only in the draft becomes visible to `workflows.check` too follows from `draftPolicy` and the feature `builder`: it is the same rule as in `formulas.check`; say so in the DECISIONS line and test both sides.
- The answer for a hidden field is the one for a field that does not exist, byte for byte. Contract, output and error codes stay.
- Staff, and a caller whose rights hide nothing, get today's answers.

## Done when

- red before and green after: a hidden field moved to a readable type; a calculated field over a hidden one, rewritten in the draft; both with the feature `builder` on and off
- a caller with full rights, and staff, get today's answers for the same drafts
- another workspace's draft and types: not found, as today; the refusals without the grant or the feature, as today; a preview role in the header changes nothing
- the existing tests of workflows and formulas pass unchanged; the step's commands and the full verify of the gate note pass

## Review

Independent, by an agent that did not see the work. It plants the faults (the old policy again, `settled` forgotten, the feature forgotten) and RUNS, not reads, the other callers of `hiddenFor` and `visibleSchema` over a draft (packages/server/src/procedures/webhooks.ts first) with the same two drafts; a hole there is reported with its steps, not mended.

## Out of scope

- Other procedures of workflows.ts, the workflow builder's screen.
