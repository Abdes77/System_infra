# TIMPSCS04 · The page: entry, list, options, frame, words

## Outcome

A member of a workspace with the import finds "Bring in data" in Settings, sees their own imports, starts one with its options, renames, closes or deletes it, and opens it at an address that survives a reload.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md section 3 whole, section 4, section 5 (head, Q40.720, Q40.721, Q40.742), section 6 (first load, chunks); reports of S01 and S03
- apps/client/src/{screens.tsx,page-chunk.tsx,page-data.ts,own-api.ts}, screens/settings.imports.tsx, views/not-found.tsx; views/settings/{imports.tsx,data-in-access.ts}, imports/{queries.ts,reasons.ts,Runs.tsx}, parts/**
- packages/server/src/procedures/import-schedules.ts (`registerShellEntries`), procedures/intake/index.ts, assistant/rules/{intake,importSchedules}.ts; packages/server/test/shell/{entries,registration}.test.ts
- apps/client/test/{imports.test.tsx,import-reasons.test.ts,shell-of.ts,shell-entries.test.tsx,page-data-settings.test.tsx}; packages/api-contract/src/contract/intake/projects.ts

## Owns

- apps/client/src/screens/settings.data-imports.tsx, views/settings/data-imports.tsx, views/settings/data-imports/{access.ts,queries.ts,List.tsx,Options.tsx,Frame.tsx,steps.ts,refusals.ts,Runs.tsx,active-run.ts} (all new)
- packages/i18n/locales/**, packages/i18n/src/init.ts (one word in `NAMESPACES`)
- packages/server/src/procedures/intake/index.ts (the entry), assistant/rules/intake.ts (`page`), packages/server/test/shell/entries.test.ts, apps/client/test/shell-of.ts
- apps/client/test/{data-imports.test.tsx,data-imports-run.test.tsx,data-imports-words.test.ts,data-imports-fakes.ts} (new)
- e2e/pictures/timpsc.shots.ts (new; pattern: tui01a.shots.ts), tools/e2e/reset.mjs (`intake.core` in the features of `gallery`)

## Do not change

- `apps/client/src/router.tsx`; the page "Scheduled imports"; the contract.

## Interfaces

**Entry**: `registerShellEntries({ key: 'data-imports', place: 'settings', labelKey: 'dataImports:menu', icon: <a name of NAV_ICON_NAMES>, opens: { route: '/settings/data-imports' }, feature: 'intake.core', order: 93 })`, no `right`. Label "Bring in data". `entries.test.ts` gets `intake.core` in `KEYS` and its rows. In `assistant/rules/intake.ts` every row gets `page`, and the sentence that there is no screen goes.

**Address** (SPEC section 3): `readAddress(search)` in `queries.ts` gives `{ project?, step?, run?, table? }`, each absent when it is not of its form (`table` a whole number from 1). Without `step`, or with one not in the list, `startStep(steps, project, plan)`: the step whose `runKinds` has the kind of the newest run that any step has in `runKinds`; else no table `ready` → `files`; else `match`.
`?run=<id>` opens that run: at the step whose `runKinds` has its kind, else in the list of runs. `projects.get` has the newest 50 only: a run that is not among them is asked for with `runs.get` before "not found" is said. An unknown or foreign project or run, or a run of another import: `NotFound`. Nothing else goes into the address, never a name.

**Frame** (`Frame.tsx`) takes `steps` with default `STEPS` of `steps.ts`:
`type ImportStep = { key: string; labelKey: string; runKinds?: readonly RunKind[]; load: () => Promise<{ default: ComponentType<StepProps> }>; ready(x: { project; plan }): boolean }`;
`type StepProps = { projectId: string; locked: null | 'run_active' | 'project_closed' | 'project_removing'; run?: string; table?: number; onWaiting?: (waiting: boolean) => void }`.
- `locked` comes from `projects.get`: the state of the import, and **any** run that is queued, running or paused, of whatever kind (`refusePlanChange` refuses for all of them). Each value has its sentence; for `run_active` the frame names the run and offers "Cancel", or "Go on" for a paused one.
  A step then shows its content without controls. The step that started the run keeps that run's own progress and "Cancel".
- S05 and S06b add `files` and `match` (no `runKinds`); TIMPSB adds two with theirs. A step not in the list is not drawn and has no button. Until then `STEPS` is empty, and the tests give their own, one of them with `runKinds`.
- It shows name, state in words, `StepNav`, options, the list of runs, one main button "Go on: <next step>". It reads the two shared keys only.
- **`onWaiting(true)`** from the step that is shown keeps that button off, and it says "Saving…"; `onWaiting(false)`, or another step, gives it back. The function stays the same one from draw to draw. Only S06b uses it in this track, and no step comes after `match` yet, so it is proved with a made-up step.

**`useActiveRun(projectId)`** (`active-run.ts`), called once, by the frame, handed on by a context: the run at work or null, its last answer, `cancel()`. It asks `runs.get` every 2 s while the tab is seen, 10 s at the slowest after a minute; none while it is hidden, one at once when it is seen again; an injected clock. It goes on when the person changes the step, and a reload finds the run in `projects.get`.
At its end it reads both shared keys anew, once. S05, S06b, S09 and TIMPSB use it; none follows a run by itself.

**`Runs.tsx`**: the newest 50 runs, kind and state in words, the day, a refusal by its code. S09 adds undo here.

**List**: own imports, last touched first, 25 and "Show more"; empty: one sentence and the button. Rename, close, delete; delete says that the records stay and that undo is gone.
**Closing is final**: it asks first and says that the import can still be read, but not changed or opened again. A closed row offers open, rename and delete. While a run is at work, closing and deleting say to cancel it first.
`too_many_projects`: the text of Q40.720, and the person's own open ones to close: `projects.list` has no filter, so read all its pages (`limit: 100`) and show the open ones.
**Options** (`Options.tsx`), used by "Start a new import" (name, 1 to 100 characters, then the step `files`) and by the frame (`projects.update`, with the sentence "Columns that already have their own country, currency or time zone keep it. Everywhere else the new choice counts from now on."; locked while a run is at work): currency and zone from `money.context` when `defaultEntityId` is not null; zone else the browser's, shown to the person; country empty (`_common.md`). `countries.ts` of `parts/` has the list.

**`refusals.ts`**: one table from code to text key and next step, `refusalOf(code)`, with the general one for an unknown code. It holds **every** code of `@erp/api-contract/intake-codes` from now on.
**KIMP61**, `data-imports-words.test.ts`, walks those lists and finds each text in `en` and `ar-XB`; 0 missing.

**Access**: without `intake.core` no entry, no page and no call; the check stands in `access.ts`, asked by the page and its `loadData`.

- **From S03** (`autobuild/reports/TIMPSCS03.md`, "Plan changes needed"): `StepNav` wants `doneLabel`, so the catalogs get a text for "done". The `Link` of TanStack Router cannot be given to it as it is: it writes `aria-current="page"` on an active link, over `step`. This host gave `step` in Chromium: `createLink((p: ComponentProps<'a'> & { 'data-state'?: string }) => <a {...p} aria-current={p['data-state'] === 'current' ? 'step' : undefined} />)`. A test holds that the current step says `step`.

## Done when

- `pnpm test apps/client/test/data-imports.test.tsx apps/client/test/data-imports-run.test.tsx apps/client/test/data-imports-words.test.ts apps/client/test/shell-entries.test.tsx packages/server/test/shell packages/server/test/assistant packages/i18n/test` passes; `data-imports.test.tsx` has each state, each address of SPEC section 3, no call without the feature, a late answer after another user signed in; and a case each for: create, rename, close with its question, delete with its sentence, "Show more", `too_many_projects` with the open ones of the second page,
  options filled in with and without a company, the browser's zone shown, country empty, options changed later; each value of `locked` (a collect at work, a paused one, a closed import, one being removed: `project_removing`); closing and deleting while a run is at work, which say to cancel it first; a made-up step that waits, with "Go on" off and "Saving…", and on again afterwards and after a change of step; a step with `runKinds`, a run without such a step, a run that is not among the 50
- `data-imports-run.test.tsx`: the pace with an injected clock, a hidden tab, a change of step, a reload, cancel, pause and go on, both keys read once at the end
- `pnpm test:pictures timpsc` passes with the list (empty and full), a new import and the frame, looked at
- `pnpm bundle:report`, then `node autobuild/steps/timpsc-gate.mjs chunks page` passes; the shell is at most 0.3 kB over S03's row (`First load:` in the report)
- typecheck, lint, check pass; the gate's `owns TIMPSCS04`, `untouched` pass
- The report has `NOT FROM BLOCKS:` for the list and the frame, `Pictures:`
- **This step has its own full run**: report first, then `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS04 --detach`, and end
- Reviewer's faults, each red: a foreign project shown as an error page; the page called without the feature; a code without a text; `USD` filled in without a company; the name of an import as markup; a paused run that locks nothing; closing without a question; asking that stops when the step changes

## Out of scope

- The contents of the steps (S05 to S07), undo (S09), preview and report (TIMPSB).
