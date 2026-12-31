# TUI05S11b · A formula can be checked on a record type that is not published yet

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Two rules of the board for every step (orders 118 and 143): every `fc.assert(...)` is awaited or returned, and every `page.`, `locator.` and `expect(locator)` statement in `e2e/` is awaited; the reviewer looks for both in each new or changed test. A field type this step does not know by name (main now has `legalEntity`, more will come) must never break a list, a picker, an editor or a view: it falls back to the general case, and where the step lists field types a test proves that once. Orders 159 and 160: nothing else runs beside a full verify (`tui05-checks.mjs verify` takes both heavy places). No procedure is named `bind`, `valueOf`, `toString` or `toJSON`, and `inbox.settings.bind` and `schedule.settings.bind` are not called: the oRPC client sends no request for these names. Where this step shows success after a call to the API, at least one test fakes oRPC's link under the real client, not the whole client, so that a call that sends nothing is seen.

Depends on: TUI05S01.

## Gate note

The gate runs this step's checks in `autobuild/plan.json`, not the full `pnpm verify` (1,000 s and more here; `autobuild/CHAIN_C.md`, difference 8). You run it once in full, when work and report are otherwise done:

1. `setsid nohup node autobuild/steps/tui05-checks.mjs verify TUI05S11b >/dev/null 2>&1 &`
2. Until it prints `exit <code> in <n> s`: `for k in $(seq 1 17); do tail -n 1 .tmp/TUI05S11b-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/TUI05S11b-verify.log`
3. Exit 0: the report gets `Verify: exit 0 in <n> s`. Exit 1: `node autobuild/steps/tui05-checks.mjs verified TUI05S11b` says whether only known reds failed, and in which files: then the report gets `Verify: exit 1, known reds only: <files>`, and the same command runs them alone. Any other red: mend it, or, when your change cannot reach it, start again at 1; three full runs at most, then `STATUS: BLOCKED` with the files' names.
4. Change nothing under `packages/`, `apps/`, `tools/` or `e2e/` after 1: the gate compares every file with the start of the run.

**Reviewer:** changed no code: run only the step's commands. Changed product code: run the full verify once more, which replaces the log. Its line then goes into `autobuild/reports/TUI05S11b.review.md`.

**Speed:** independent commands side by side in one call; narrow test files while you build, one browser spec at a time; the full run once, at the end, in the background. The narrow commands: `pnpm test packages/server/test/procedures/formulas-draft-types.test.ts packages/server/test/procedures/formulas.test.ts packages/server/test/isolation/formulas.test.ts`. Browser and KPI runs go through `node autobuild/steps/tui05-checks.mjs heavy <command…>` (at most two heavy runs on
this machine; `heavy --alone` for a KPI or a time you report). In a worktree, everything that starts a database, a server or a browser runs through `bash autobuild/steps/tui05-iso.sh tui05s11b <command…>` (what it writes is thrown away except `.tmp`; it has its own database cluster, so never call `pg_ctlcluster` inside it).

**In every step:** git only to read, never `autobuild/ab.mjs`, no `playwright install`, no other agent. No limit raised, no test skipped, retried or loosened. Every `fc.assert(…)` is awaited or returned: with fast-check 5 it answers a promise, and without `await` or `return` the test cannot fail. Every gate looks (`tui05-checks.mjs asserts <step>` does it alone); the reviewer also runs `git grep -n -E '^\s*fc\.assert\(' -- '*.test.ts' '*.test.tsx'` and looks at each hit in a file of this step. Report `autobuild/reports/TUI05S11b.md`, line 1 `STATUS: DONE` or `STATUS: BLOCKED`. Every
default you take: one line `- TUI05S11b:` in `docs/DECISIONS.md`. This step repairs one server procedure, as the browser step S11 proved it incomplete. Stop every server and process you started.

## Outcome

Whoever may edit the data model can give a formula, a default, a "show when" or a rule to a record type they have just added, before it is published. Nothing else becomes visible.

## Read

- CLAUDE.md, docs/REQUIREMENTS.md section 12; docs/design/part-07.md 2.26, 4.7 "Procedures" (`formulas.check`: "checked against the caller's draft") and 5
- packages/server/src/procedures/formulas.ts (`draftSchemaFor`, `check`), packages/server/src/workflows/{caller-holder.ts,publish-check.ts}, `visibleSchema` in packages/server/src/procedures/workflows.ts, `draftWithLayers` in procedures/builder.ts
- packages/server/test/procedures/formulas.test.ts, packages/server/test/isolation/formulas.test.ts

## Cause

`formulas.check` filters the draft's schema with the caller's rights in the PUBLISHED configuration. A record type that stands only in the draft has no entry in these rights, so it counts as unreadable and the answer is the one for "does not exist".

## Owns

- packages/server/src/procedures/formulas.ts
- packages/server/test/procedures/formulas-draft-types.test.ts (new)
- docs/DECISIONS.md, one sentence in docs/ARCHITECTURE.md at `formulas.check`

## Interfaces

- A record type counts as "only in the draft" when its id stands NOWHERE in the published configuration: not in the tenant's document in any form (body, patch, tombstone), nor in a published template layer, whether or not its feature is on. When in doubt it is not one, and the published rights decide as today.
- Such a type is visible in this check only when the workspace has the feature `builder` as well (`t.features`, as ai-builder.ts asks it): only then does the holder of `config.edit.data` read the same draft in the builder (`builder.draftGet`; proven in the first attempt at this step, 24 December 2026). Without the feature the answer is today's.
- A field of such a type counts as the type's own only when the field's id stands nowhere in the published configuration either: a field moved in the draft from a published type to the new one stays as hidden as the published rights make it, and in doubt it is hidden.
- The new type enters the holder's policy BEFORE `effectivePolicy` works out what follows from hidden inputs, so a calculated field of the new type over a hidden field is hidden too.
- For every other type nothing changes: a hidden field, an unreadable type, and a field ADDED in the draft to an unreadable published type stay as they are, also when the new type refers to them by a relation, and the answer stays the same one as for something that does not exist.
- No wider rule in `callerHolder`, `publishedHolder`, `hiddenFor` or `visibleSchema`: other procedures use them. The published configuration is read once per request where possible; it comes through the existing cached loader, and no SQL is added.
- No change of the contract, of the output or of the error codes.

## Done when

- each purpose (computed, default, showWhen, rule) answers for a type that is only in the draft, as an administrator, as a member with `config.edit.data` and nothing else, and as staff
- a formula of the new type that reads a hidden field or an unreadable type through a relation gets exactly the answer of a field that does not exist (compared byte for byte)
- a published type that the draft removed and added again with the same id, a type of a template layer, and a type of a switched-off feature follow the published rights
- without `config.edit.data`, without `records.formulas` and from another workspace: the refusals of today, tested
- a preview role in the header changes nothing
- without the feature `builder`: the answer of today for a draft-only type, the same as for a type that does not exist
- a published field moved in the draft to the new type, and a calculated field of the new type over a hidden field: hidden, by name, by id and in every message
- another workspace's draft-only type is not found
- the DECISIONS line quotes the contract's sentence "checked against the caller's draft"
- the existing tests of formulas pass unchanged; the step's commands and the full verify of the gate note pass

## Review

Independent, by an agent that did not see the work: it plants faults (the rule widened to every type, to fields added to published types, the tombstone forgotten, the feature gate forgotten) and each must turn a test red.

## Out of scope

- The builder's screen: it asks this procedure already. Other procedures that use the same rights.
