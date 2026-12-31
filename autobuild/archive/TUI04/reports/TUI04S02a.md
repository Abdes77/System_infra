STATUS: DONE

# TUI04S02a: The section Workflows (attempt 2)

The builder has a section "Workflows": the draft's workflows in a list (cards under 640 px), a new one from
five starting points, duplicate, on and off, remove. A refused change is said in our words, and
`DraftStore.refused` / `refusedCode` keep what was refused. The work of attempt 1 was kept; attempt 2
repaired three things in it (end of this report) and ran every check again.

All paths below are under `packages/builder/`. S is `test/workflow-editor/section.test.tsx`, R is
`test/workflow-editor/refused.test.tsx`.

## Done when

1. `pnpm test packages/builder/test packages/i18n` passes.
   `node autobuild/steps/tui04-checks.mjs tests packages/builder/test packages/i18n -- .../section.test.tsx=14 .../refused.test.tsx=5 .../loading.test.tsx=1 .../access.test.tsx=1`
   answered `tui04-checks tests: ...section.test.tsx 20, ...refused.test.tsx 12, ...loading.test.tsx 1, ...access.test.tsx 9`.
   - facts of the four trigger kinds: S "says for each of the four trigger kinds what starts it, the steps and the state", "words the other schedules, ..."
   - problems counted: S "counts the problems of each workflow and opens it from the count"
   - empty: S "says when there is none, and offers a new one"
   - read-only: S "changes nothing in a read-only workspace"
   - five starting points (offered by feature, what each asks, off and without steps, the operation sent): S "offers the five starting points by the functions of the workspace", "a record is created: ...", "a field is changed: ...", "on a schedule: ...", "a button: ...", "an incoming call: ...", "asks for a name"
   - duplicate: S "duplicates with fresh ids, off, the name marked as a copy"
   - remove asks: S "asks before it removes; cancel keeps it and gives the focus back"
   - switch: S "switches a workflow off and on"

2. A refused change. R "%s has its own text and shows the draft as it is" for `feature_off`, `draft_rev`,
   `FORBIDDEN`, a read-only workspace, a lost connection, a refused form, an unknown code and a refusal of
   the publish check: the text is the catalog's, no server English, path or code on screen, the row shows
   the draft as it is, the next success takes the note away. R "keeps the new workflow dialog and what was
   typed, and says it there". `refused` kept by the reload and emptied by the next success: R "is empty at
   first, filled by a refused change, kept by a reload, emptied by a success", "is filled by a refused
   publish and page save, and emptied by a discard".

3. Section only with grant and feature: `test/access/access.test.tsx` "shows only with the grant
   config.edit.workflows and the feature workflows.core". A store without our section open behaves as
   before: no existing assertion changed (one section added to `access.test.tsx`, one namespace to the list
   in `i18n.test.ts`); R "leaves the builder's own line to the other sections".

4. Keyboard alone: S "with the keyboard alone: new, duplicate, remove, the focus on the next row" (the
   last removal leaves the focus on "New workflow").

5. At 390 px: S "is cards at 390 px, with no table and nothing that cannot wrap". Also measured in Chromium
   against the local e2e stack (workspace `acme`, the three workflow keys on by an override, a temporary
   script, removed afterwards): empty list, "New workflow" dialog, list with a long unbroken name and remove
   dialog each gave `{"scroll":390,"client":390} elements past the edge: 0`; `table 0 cards 1`; after the
   removal `focus New workflow`. The database was rebuilt and the stack stopped.

6. `pnpm bundle:report` exit 0: `Client shell (entry and static imports), gzip: 321.36 kB (target <= 350 kB)`;
   `The formula parser is not in the shell.`; the section is its own chunk `assets/Workflows-*.js` 5.87 kB.

7. Full verify, on the code as it is now (tree `be5f0f1d5e4aa3a5`):
   `.tmp/TUI04S02a-verify.log`: `Test Files 1798 passed | 27 skipped (1825)`,
   `Tests 72720 passed | 50 skipped (72770)`, `verify: ok in 2095.5 s`, `exit 0 in 2096 s`.

Verify: exit 0

Also on this code: `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each
`verify: ok`. `tui04-checks.mjs verified TUI04S02a`, run before this report existed, got past the log and
tree checks and stopped only at the missing line "Verify: exit 0".

## Earlier red runs of this attempt

Two full runs of this same tree were red before the green one. Each red file passed alone, and each is a
line in `autobuild/FINDINGS.md`. Nothing was set aside, skipped or changed for them.

- Run of 01:15 UTC: `packages/server/test/isolation/formulas.test.ts` did not load
  (`world: schedule.book answered 422 ... schedule_slot_unavailable`); alone 9 of 9.
- Run of 01:47 UTC: `isolation/schedule.test.ts` (TSCH attack 10, meeting no longer "upcoming") and
  `isolation/definer-temp-types.test.ts` (lock timeout 55P03); alone 18 of 18.
- Cause of the two schedule reds: `packages/server/test/isolation/world.ts` books the next half hour
  (`SCHEDULE_WORLD_RULES` has `minLeadHours: 0`), so a file that straddles :00 or :30 fails. The green run
  was started at 02:25 so that the world-building files (minutes 6 to 30 of a run) crossed no half hour.
  **Every later step of any track can hit this**; the repair (a lead time, or the second slot) is outside
  this step.
- The line of 24 December in `FINDINGS.md` about `sealed-path.test.ts` is from attempt 1 (crossing midnight).

## Screen states

| State | Tests |
| --- | --- |
| loading | `test/workflow-editor/loading.test.tsx` "shows a skeleton" |
| empty | S "says when there is none, and offers a new one" |
| error | R "%s has its own text ...", "keeps the new workflow dialog ..." |
| no permission | `access.test.tsx` "shows only with the grant ..." (the section is not offered) |
| read-only | S "changes nothing in a read-only workspace" |
| keyboard | S "with the keyboard alone: ...", "asks before it removes; ...", "marks the row on \"Open\"" |

## What attempt 2 changed in the work of attempt 1

- The remove dialog was 465 px wide at 390 px when the name had a long word (found in Chromium). Its head
  now wraps (`min-w-0`, `break-words`); asserted in S "asks before it removes; ...".
- A refused publish read "something in it has a form that is not allowed". Issues of the publish check now
  get the general sentence (`RefusedNote.tsx`), which now reads "That was refused and nothing was changed.
  Try again."; one case more in R.
- The zone and role fields of the dialog named an error element that was not there yet; `aria-describedby`
  is set only with an error (S "points at an error only when there is one"). The loading state got a test.

## Deviations

- `Builder.tsx`: besides the one condition of the brief, the row of section tabs has `flex-wrap`: with the
  sixth tab the page scrolled sideways at 390 px.
- `test/workflow-editor/loading.test.tsx` is one file more than "Owns" names: the lazy part must not have
  been loaded by an earlier test of the same file.
- The further choices are the `TUI04S02a` lines at the end of `docs/DECISIONS.md`.
- `docs` and `FINDINGS`: only added lines.

## For later steps

- Above the section the builder's own list still shows `objects.<id>: start_missing` for every new
  workflow (it has no step). That list was not to be touched here; S09b's `DraftProblems` takes those lines.
- S09b: after a refused publish, `RefusedNote` shows its general sentence; decide there whether it stays
  beside the cards.

## Existing code

No search outside the repository: the step is builder screens on the platform's own parts (`@erp/ui`,
`B/forms`, `W/{list,ops}.ts`, `@erp/workflow/editor`), with no new package.

## Skipped

None.
