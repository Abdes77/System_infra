# Review of TUI04S16b

The builder's six repairs are right. The pictures showed more that the report called good or kept; seven things are
repaired below, each with a test. No missing authorisation, secret, real address or test name was found.

Verify: to run

Browser seconds: 54.2

## Found and repaired

1. **SHOULD, a long word pushed the page of an approval sideways.** With a title that holds a 50-letter word the phone's
   page was 354 px too wide (measured in the browser; now 0). The title is written by people. `PageFrame` wraps it.
   `apps/client/test/approvals.test.tsx`, "shows what it is about and who was asked ...". `PageFrame.tsx` is shared by the
   settings pages: only a word wider than the page changes there.
2. **SHOULD, "Whose rights it runs with" opened with the focus on the radio that is not chosen.** The report calls it
   harmless; one press of Space there changed the rights from the role to the person. `EditorDrawer` now gives the focus
   to the chosen radio. `run-as.test.tsx`, "opens %o with the focus on what is chosen". The rules of saving are untouched.
3. **MINOR, the editor's drawers against BlockForm.** The report kept the 16 px title as "the product's"; the product's
   `FormDrawer` has 18 px, as the mock-up. Repaired: 18 px title, white ground, foot in line with the fields (24 px, was
   16), all labels semibold (they were mixed within one drawer; also in "New workflow" and "Add step"). The drawers of a
   run and of the addresses have the same title. `run-as.test.tsx`, "is drawn as the other form drawers ...";
   `workflow-runs.test.tsx`; `workflow-hooks.test.tsx`. "New workflow" and "Add step" have no assertion of their own.
4. **MINOR, the facts of an approval against BlockDetail** were the wrong way round (bold name, plain value); not in the
   report. Now a muted 13 px name and a semibold value, in the run drawer too. `approvals.test.tsx`,
   `workflow-runs.test.tsx`.
5. **MINOR, the head of the builder's list against ShellDesktop**: no small capitals, unlike the three other tables of
   the track. It uses `TABLE_HEAD_CLASS` of `@erp/blocks`. `section.test.tsx`, "has the head cells every other table has".
6. **MINOR, repair 4 was not complete**: "as many connector calls" beside "Calls to connected systems". Reworded;
   `words.test.ts` looks for it too. `ar-XB.json` generated again.
7. **MINOR, tests that were missing**: the list of problems of a step the tree does not reach (`step-tree.test.tsx`), and
   that a phone card still shows its problems when it has some (`section.test.tsx`).

## Seen and left, for the track session

- `button-runs-workflow`, both widths: the text "Choose a place..." is cut at the bottom. The report calls the picture
  good. The select is in `packages/builder/src/page-editor/BlockTreeView.tsx` line 121 (step S060, not of this track, not
  in "Owns"): `h-6` with the padding of `selectClass`; adding `py-0` should repair it.
- "1 of 199 roles chosen" reads as if there were 199 roles. The text is of the shared role picker.
- A step card of an email says "To 1 person" for one address, which may be a shared mailbox.
- Phone cards of runs and of Settings have a 14 px name, NavBottomMobile and the cards of approvals and the builder 16 px.
- In a very low window (740 x 360) the dialog of the secret shows the address and the button, and the secret only after
  scrolling. The button is in sight at every size measured (390 x 844, 320 x 568, 740 x 360, 1440 x 900).
- `pnpm test:pictures tui04` run in a folder whose path holds "tui04" matches every script. It ran those of TUI01 and
  TUI08 too and rewrote 69 pictures in `autobuild/archive/TUI08`; they are put back byte for byte from HEAD.

## Looked at and run

- All 52 pictures at both widths, against the named lines of the five mock-ups and section 4 of the spec. Taken again after
  the repairs: 38 changed, and every changed look was looked at again. Repair 1 came after that run and does not change a
  picture (their titles hold no long word; its phone and desktop were measured apart).
- With a throwaway script, now removed: long names, 320 to 1440 px, and `ar-XB` for the list, the page and three drawers:
  no sideways scroll left, every "Save" in sight.
- Changed assertions of the builder: the same strength with the new words; `overflow-y-auto` moved from the dialog to its
  body and gained the place of the button. None is weaker. Texts are in the catalog.
- Callers: `EditorDrawer` (step, trigger, rights, name), `PageFrame`, `SecretDialog` (new address, new secret).
- 25 planted faults, at least one per repair of the builder and of this review: a test turned red for each; all taken out.
- `pnpm test apps/client/test packages/builder/test packages/i18n`: 238 files, 6805 tests passed. The first run, before any
  change, had one red in `billing-change.test.tsx` ("checkout from the cards refused with no_price"); the file passed alone
  and in the last full run. This step does not touch it.
- `tui04-checks.mjs shots`: 52 pictures, 2102 kB. `journeys TUI04S16b 60 ...`: 2 tests in 54.2 s of 60, exit 0, with the
  other agent at work (the builder read 42.1). `keys`: exit 0.
- `verify.mjs --only typecheck`, `lint`, `check`: exit 0. The first typecheck was killed for lack of memory (137); run
  again alone it passed.
- No protected path and no frozen contract file changed. No server is left running. No full verify was run.
