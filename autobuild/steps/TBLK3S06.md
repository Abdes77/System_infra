# TBLK3S06 · Buttons a block offers

## Outcome

A block can offer buttons that its settings name, and a button whose operation this person may not run, or whose feature is off, is not drawn. TBLK5 and TBLK6 use the same parts for `list`, `lines` and `summary`.

## Read

- autobuild/SPEC.md Q60.45, Q60.47 (second half); docs/design/part-60.md section 4.5, 2 D7, D12, and section 6, last row
- packages/blocks/src/contract.ts lines 106 to 128 (`BlockProps`, with `leads` of main), 178 to 236 (`BlockDefinition`), 238 to 328 (the patterns, `defineBlock`); Boundary.tsx lines 190 to 290; blocks/button/*; standard.ts (27 blocks are registered now); modules.ts (`ModuleRow.can`)
- `leads` in use: docs/BLOCKS.md "Definition", packages/blocks/test/leads.test.tsx, blocks/timeline/AddButtons.tsx (buttons from settings over one fixed event)
- packages/blocks/test/contract/{define.test.ts,boundary.test.tsx,helpers.tsx}; docs/HOWTO.md "How to change a frozen contract"
- packages/runtime/src/render/BlockTree.tsx, render/OperationsProvider.tsx, data/modules-operations.ts; packages/builder/src/puck/env.tsx
- packages/ui: the dropdown menu, `usePhone` of `@erp/ui/page-parts`; packages/blocks/src/icons.ts; how a settings schema marks a language map, an icon and an expression for the form (packages/blocks/src/blocks/list/settings.ts)

## Owns

- packages/blocks/src/actions/{settings.ts,ActionBar.tsx,index.ts} (new), contract.ts, Boundary.tsx, registry.ts (only if `blockEvents` belongs there), index.ts, blocks/button/Component.tsx; tests packages/blocks/test/actions/* (new) and the frozen test/contract/define.test.ts and boundary.test.tsx (cases added only)
- packages/runtime/src/render/BlockTree.tsx; packages/runtime/test/modules/can.test.tsx (new)
- packages/i18n/locales/{en,ar-XB}.json, `records.actions.*`; docs/DECISIONS.md, tools/contract-frozen.json

## Interfaces

**Two optional members of the contract** (absent means as today):
- `BlockDefinition.eventsOf?(settings): readonly string[]`: names that come from settings, read after `events`. `defineBlock` asks that it is a function. One function `blockEvents(def, settings)` gives all event names of a node: `events`, then those of `eventsOf` that match `EVENT_NAME_PATTERN` and are not there yet; it never throws (settings of another version give `events`). The builder uses it in TBLK3S07
- `BlockProps.can?(event, row?): boolean`, given by the runtime through `BlockBoundary`, beside `leads?(event)`, which main has: `leads` says whether an action is bound to the event, `can` whether the button of an event is drawn for this person. `leads` and what the blocks of today do with it stay as they are; `can` stands on the same look-up (`actionOf` in BlockTree.tsx, own members only), no second one. Absent (the builder's canvas) means yes, as for `leads`: ask `can?.(event, row) !== false`

**What `can` says** (`BlockTree.tsx`): `false` for a name of `eventsOf` with no action bound (`leads` is false; the action may have gone with a page the person does not get, `closePages` of `@erp/config`): such a button has no use. `false` for a bound `runOperation` whose operation is missing (`operation(name)` of `BlockRuntime.modules`, where OperationsProvider.tsx lays it over the views of data/modules.ts, is `null`: unknown, retired, feature or grant not held, the catalogue not loaded yet, no `modules`), while `blocks.general` is off on a page that is not ours (`pageOf` of TBLK3S02a: both read at the open page the block stands in), or when the row has `can` and leaves the operation out (either its full name or the part after the dot counts). `true` for everything else, also for an event of the fixed list `events` without an action, so no block of today changes. It says what is drawn and nothing more: TBLK3S02b checks again at the press, and the procedure decides by its own feature and grant; the server knows nothing of `blocks.general` when an operation runs (design 2 D3, D12).
Asking `can` for anything but a `runOperation` loads no catalogue.

**The parts for blocks** (`packages/blocks/src/actions/`):
- `blockActions`: a schema for a list of `BlockAction = { name, label, style: 'primary' | 'secondary' | 'danger', icon?, when? }` with the labels and widgets the settings form reads; `name` matches `EVENT_NAME_PATTERN` and is unique in the list, at most 20. `actionEvents(actions)` gives the names, for `eventsOf`
- `ActionBar({ actions, can, emit, row?, values?, scope })`: draws the actions for which `can` and `when` hold (`evaluate` of `@erp/records/expr`; an expression that cannot be evaluated hides the button with a warning), two as buttons and the rest in a menu, on a phone the first and the rest in the menu. A menu with one entry is a button. The event carries `id`, `version` and the values of the row

**The block `button`**, which every page has today: with `can` given and saying no for `click`, it draws nothing. So a button of today, bound or not, stays.

No new block type, no block of a module, no block registered: the settings above are offered by the blocks of TBLK5 and TBLK6.

**The frozen cases**: `eventsOf` absent, a function, no function; `can` absent, handed on, not called by the boundary itself (main handed `leads` on without a case here; add none for it). Change no case that is there. Then `pnpm contract:record`, its lines at the end of docs/DECISIONS.md with clause "optional member `eventsOf` of `BlockDefinition` / `can` of `BlockProps` (design part 60, 4.5 and 6)", the reason and `review: autobuild/reports/TBLK3S06.review.md`.

## Done when

- `pnpm test packages/blocks` with the new folder: the schema's good and bad lists and its form; the bar with 0, 1, 2, 3 and 20 actions, wide and on a phone; `when` with a row, without one, broken; hidden actions make room; the menu by keyboard; names for a screen reader; `ar-XB`
- can.test.tsx: each reason for `false` above through a real page, the button block gone and back when the rights change; the pages of `templates/crm` and the gallery draw every button as before; the portal and a runtime without `call` draw no button bound to an operation
- packages/runtime/test/modules/cost.test.tsx, packages/runtime/test/render/leads.test.tsx and packages/blocks/test/leads.test.tsx pass unchanged
- `node tools/checks/frozen.mjs` passes, `docs/contracts/**` is unchanged by this step
- `tblk3.sh static`, `tests` and `shell`, then `pnpm test:e2e e2e/blocks-actions.spec.ts` exit 0

Blocks first: rung (b) and (c) of rule 17: one more setting for the block `button`, and general parts with settings. No `NOT FROM BLOCKS` line.

**Existing code first** (builder rule 14): the menu is the `DropdownMenu` of `@erp/ui`, the phone `usePhone`; no measuring of widths and no overflow library. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/runtime packages/i18n packages/blocks packages/blocks-staff packages/builder packages/site packages/ui apps/admin apps/client apps/portal apps/workspace packages/formula/test/messages.test.ts tools/bundle tools/checks/test/neutral-words.test.ts`: every test of the packages this step touches and of those that use them.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load. `ActionBar` must not be in it while no block uses it; BlockTree.tsx and Boundary.tsx are in it, so `can` is a few lines there.
**First load** (after the merge of main a41261b5da): main 327.81 kB, this branch 329.40 kB, limit 329.81 kB. 0.41 kB is left for all steps together, so code and texts of this step go into chunks that are loaded when they are used. The limit is never raised; what does not fit makes room in what the track itself added.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** This step carries no whole run; the one of TBLK3S06b holds it.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work. You are also **the independent reviewer of the frozen contract**: your report lists by full path `packages/blocks/test/contract/define.test.ts` and `packages/blocks/test/contract/boundary.test.tsx`, and says that only cases were added and why both members are additive. If you change one, run `pnpm contract:record` again and correct the hash in its line. Could any button of a page of today vanish or appear? Will `list` (rows, ticked rows, head), `lines` and `summary` fit into these parts without changing one (design 4.8)?
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- What `closePages` does with the `then` of an operation (TBLK3S06b); the blocks `list`, `lines`, `summary` (TBLK5, TBLK6); the builder's event list (TBLK3S07); the refusal of a draft (TBLK3S08).
