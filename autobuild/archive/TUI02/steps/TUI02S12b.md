# TUI02S12b · The button "Who can see this?" on a record

**A part of TUI02S12c since 31 December 2026**, no step of its own: `autobuild/steps/TUI02S12c.md` says how the parts are joined and what the code has changed since, and there is one report, `autobuild/reports/TUI02S12c.md`. All else below holds as it stands.

Rule 16 as it stands in autobuild/RULES.md holds: this step builds its screens. Rule 17, "Blocks first", holds too (section 9 of the design file).

Track TUI02, plan `autobuild/plan.json`, spec `autobuild/SPEC.md`. First read `autobuild/steps/TUI02-DESIGN.md`, at least the sections named under "Read" (look, texts, rights, states, browser tests, how a step ends). Report: `autobuild/reports/TUI02S12b.md`, with the line `Verify: GitHub` (section 8, "The full verify runs on GitHub").

## Outcome

An admin who looks at a record presses "Who can see this?" and is on the page of TUI02S12a. Nobody else sees the button or learns that it exists (QU02.8).

## Read

- autobuild/steps/TUI02-DESIGN.md (sections 3, 4, 6, 7); autobuild/SPEC.md, "Requests to other tracks" (TUI09)
- packages/blocks/src/hooks.ts (`ActionRunner.printPage`: an optional member the runtime offers), packages/blocks/src/blocks/detail/Component.tsx, packages/runtime/src/{AppRuntime.tsx,data/RuntimeDataProvider.tsx}, apps/client/src/views/shell.tsx, the element `<AppRuntime …>` in `TenantShell`, packages/runtime/src/render/AnswerScreen.tsx (blocks in an answer of the assistant and, since main 13d894911, on a shared screen, `/shared/<id>`), packages/builder/src/preview/Preview.tsx
- packages/blocks/test/form/detail.test.tsx

## Owns

- packages/blocks/src/record-access.tsx (new), packages/blocks/src/hooks.ts and src/index.ts (additive), packages/blocks/src/blocks/detail/Actions.tsx (one element, its import and the condition for drawing nothing; `Component.tsx` hands it the ids if it has to)
- packages/runtime/src/{AppRuntime.tsx,data/RuntimeDataProvider.tsx} (one optional prop handed through), apps/client/src/views/shell.tsx (that prop)
- packages/blocks/test/record-access.test.tsx (new), a case in packages/builder/test/preview/preview-bar.test.tsx; e2e/access-explain.spec.ts; en.json (`records:detail.access`), ar-XB.json generated

## Interfaces

- `BlockRuntime.recordAccess?: { open(typeId: string, recordId: string): void }`; hook `useRecordAccess(): { open(typeId: string, recordId: string): void } | null`; `<RecordAccessButton typeId recordId />` draws nothing without it. `AppRuntime` gets `onRecordAccess?: (typeId: string, recordId: string) => void`. The client passes it only for the feature `access.explain` and the grant `manageMembers` of `me.get`; the builder's preview and the
  portal pass nothing. No frozen file changes.
- It opens `/settings/access-explain?type=…&record=…`. From a drawer the page takes the drawer's place, and the browser's back opens the record again.
- **Its place.** On main 5067f0a71 the buttons of `detail` (Edit, PDF) stand in the block itself; since main 287ac68c80 they are drawn by `packages/blocks/src/blocks/detail/Actions.tsx`, and there the button goes. Only the main action of a list (`MainAction`) moves into the title row of the page. If TUI09's new detail is in main when you start, put it where that detail draws its other buttons, and say so in the report.
- The button is last in the record's row of buttons; the row is drawn when it is the only one. Its look is that of its neighbours; nothing else in the detail changes (TUI09 owns it).

## Screens

- States: there or not there. Phone: the row wraps (`Actions` has `flex-wrap`; it draws nothing when it has no button, so its condition gets this one). Keyboard and screen reader: "Who can see this?". A page of the button's own has the states of TUI02S12a.
- Browser test (added to `e2e/access-explain.spec.ts`): the admin opens the deal, presses the button and lands on the list; `sales@nordic.test` sees the same record without it. Picture `record-button`.

## Blocks first

A part of the existing general block `detail`, so every page with a record has it and no page is coded. It gets no setting of its own: whether the button is there follows from the right and the key, as `printPage` does, and no page may offer or hide it. The runtime member is general (`recordAccess`), and the block names no module. No `NOT FROM BLOCKS` line; the report says `Blocks first: part of the existing block detail`.

## Done when

- `pnpm test packages/blocks packages/runtime apps/client/test packages/builder/test/preview` passes; the button is absent without the runtime member, in the builder's preview, in an answer of the assistant (and so on a shared screen, which `AnswerScreen` draws too) and in a printed page (a test each)
- `pnpm test:e2e e2e/access-explain.spec.ts e2e/crm.spec.ts` passes with the picture; `pnpm bundle:report` and `node autobuild/steps/tui02-checks.mjs shell 2.7` pass (at most main's first load plus 2.7 kB, as the check works it out; section 3 of the design file, 0.2 kB of its own is the aim). In the first load are only the member and hook in `hooks.ts`, the prop through `AppRuntime` and the condition in `shell.tsx`; the button is imported by the detail's component alone, which is loaded on demand
- `Verify: GitHub` stands alone on a line of the report (section 8)

## Out of scope

- The look of the detail block; the button in lists or boards.

## Working

**When a permission check refuses a command, stop and report it. Do not make the same change by another tool** (order 1256; builder and reviewer).
Run independent suites at the same time in one command where they share no port, database or build output. Keep any measuring script you write near one minute unless a longer run is needed for a reliable reading. Never drop, shorten or skip a test or a check to save time, and never raise a limit. A command over ten minutes runs detached (section 8).
Do not change: any frozen contract file (`packages/*/test/contract`, `docs/contracts`), `packages/ui`, migrations, `tools/checks`, the runners' configurations, the plan and the briefs. The shell's registry is in main: how a page gets its address and its entry stands in section 3 of the design file, and no route is written.
Reviewer: changed nothing, run only what a doubt needs; changed files, run the tests they touch and write `Verify: GitHub` (section 8, "For the reviewer").
