# TUI02S02b · Conditions: lines, words and the safety rule, as pure functions

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens.

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S02b.md`, with the line `Verify: exit 0` after one full `pnpm verify` whose log the gate reads.

## Outcome

A stored condition can be turned into lines and back without loss, read as words whatever it holds, and an unfinished one is told apart from a finished one. Three editors (roles here, workflows in TUI04, rules in TUI05) and the access page stand on these functions.

## Read

- autobuild/steps/TUI02-CONDITION.md (binding); autobuild/steps/TUI02-DESIGN.md (sections 2, 7, 8)
- packages/builder/src/condition/types.ts and packages/builder/test/condition/** (TUI02S02a: the specification of this step)
- packages/builder/src/forms/expr-rules.ts, packages/builder/src/index.tsx, packages/builder/package.json; packages/records/src/model/index.ts (`FIELD_TYPES`, `SYSTEM_FIELDS`)

## Owns

- packages/builder/src/condition/{model.ts,words.ts,words-entry.ts} (signatures from TUI02S02a), index.ts (new), packages/builder/package.json (the two entries), packages/builder/src/index.tsx (one export line)
- packages/builder/src/forms/expr-rules.ts only to share what `model.ts` reuses, behaviour unchanged; packages/i18n/locales/en.json (`builder:condition.*`), ar-XB.json generated

## Do not change

- packages/builder/src/condition/types.ts and packages/builder/test/condition/**: they are the specification. If one is wrong, say which sentence of TUI02-CONDITION.md or `vars.ts` it breaks under `Review items:`; the reviewer may correct it.

## Rules that are easy to get wrong

- A list variable stands only in the right side of `in`, never in `hasAny`, `hasAll` or a comparison.
- `fromLines` answers `incomplete` when one line is unfinished, however deep; it never answers a smaller condition. No line at all is `empty`, also inside a group that is left empty.
- `toLines` gives `null` rather than a near miss; the comparison is deep equality of the JSON, not of its text.
- An operator reads differently before a list ("is one of") and before a unit variable ("is one of my units").

## Done when

- `pnpm test packages/builder/test/condition packages/builder/test/forms packages/builder/test/roles-editor` passes, every test of TUI02S02a unchanged
- no function throws "built by TUI02S02b" any more; every key the words use has a text in `en.json` (a test of the catalog, or the check that exists for it)
- `Verify: exit 0` from one full run

## Out of scope

- Any component; the role editor; changing the expression format or `packages/permissions`.

## Working

Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. Today's shell has no registry yet (TUI01 builds it): each entry and route stays one line marked `TUI01:`.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and one full verify (section 8, "For the reviewer").
