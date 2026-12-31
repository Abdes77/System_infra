# TPREP1S12b · Screen: filling in a checklist

## Outcome

A person fills in a checklist on a phone with one hand or at a desk, section by section, with photos, stops and goes on elsewhere. It opens over any page by the address, so every later module leads to the same place.

**Made of**: code. Filling in stays hand-coded by `docs/design/part-60.md`, row TPREP1; it is one general part, `ChecklistFill` with the settings `{ checklistId, onDone }`, that part 54 and 55 use too, and not one screen's own. The report carries `NOT FROM BLOCKS: fill in a checklist: the answers of a checklist are no fields of a record, and saving item by item with two answers side by side is no form block (part 60, row TPREP1)`.

## Read

- `autobuild/steps/TPREP1-common.md`; `docs/design/part-50.md` 8 (intro), 8.1 ("Filling in opens over the page"), **8.2 screen 1 word for word**; `autobuild/SPEC.md` Q50.106, Q50.114, Q50.117, Q50.120, Q50.123
- `packages/blocks/src/checklists.ts` (S12); `packages/blocks/src/meetings/BookingDrawer.tsx` (a part that is no block); `packages/runtime/src/render/{DrawerHost.tsx,location.ts}`, `AppRuntime.tsx:150-165`
- mock-ups `BlockForm` and `LeadsMobile` (`autobuild/designs/vanyre/BRIEF.md` says where); `e2e/README.md`

## Owns

- `packages/blocks/src/checklists/` (new): `ChecklistFill.tsx`, one file per kind of item, `TwoAnswers.tsx`, `EarlierAnswers.tsx`, `PhotoItem.tsx`; its line in `index.ts`
- `packages/runtime/src/render/ChecklistHost.tsx` (new, loaded late) and its line in `AppRuntime.tsx`; `checklistHref(location, id | null)` in `location.ts`
- the namespace `checklists` in `packages/i18n/src/init.ts` and both language files; `checklists.core` in `GALLERY_FEATURES` (`tools/seed/gallery.mjs`) and in the exact list of `tools/seed/gallery.test.ts`
- tests: `packages/blocks/test/checklists/fill.test.tsx`, `packages/runtime/test/render/checklist-host.test.tsx`, `e2e/checklists-fill.spec.ts`, `e2e/a11y/checklists.spec.ts` (new)

## Do not change

- `DrawerHost`, `ModalHost`; the data layer of S12 (repair a fault, name it). No line in `autobuild/UI_DEFERRED.md`. The limit of 350 kB.

## Interfaces

- `checklist=<id>` in the address opens the sheet over the page, on a phone the whole screen; going back closes it; an id one may not read says "This checklist is no longer here", the same words for every reason.
- `can` comes from the server; the screen works out no right.
- States, each with a component test: loading (skeleton), saved, saving, not saved and trying again, no connection, refused `locked`, `complete` (with *Open again …*), `belongs_to_step`, record gone (what was typed can be copied), camera refused ("Choose a picture instead"), a picture that cannot be read, one still being checked, one refused by the virus check, two answers, no photos in this company, missing items as a list that leads to each, a filler with read only.
- One section at a time, sections as a row above ("Outside 3 of 5"); a check is three large buttons and *Does not apply*; buttons at least 44 points; at the bottom *Next section*, then *Complete*. The state is told to a screen reader without stealing the focus. Colours never carry a meaning alone.
- Text a person wrote is shown as text only.

## Done when

- `pnpm test packages/blocks/test/checklists packages/runtime/test/render packages/i18n/test/i18n.test.ts tools/seed/gallery.test.ts` passes
- `pnpm test:e2e e2e/checklists-fill.spec.ts e2e/a11y/checklists.spec.ts` (one start of the servers) passes, at 390 points: fill a part with a photo, close, go on in a second session where nothing is missing; two people disagree and one chooses; complete. At most 35 seconds
- in it no serious finding of `scanBoth` in both text directions, on a phone and at a desk
- everything can be done with the keyboard alone, the sheet included
- a page without the address parameter loads no code and makes no request of this step; the first load before and after in the report
- the count of passed browser tests is raised only by the acceptance step; `node tools/checks/e2e-gate.mjs` exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Verify: exit 0` and the `NOT FROM BLOCKS` line

## Out of scope

- The list and looking at one (S13), settings (S14), photos through a link (TPREP4), without a connection (TPREP6).

## Added on 31 December 2026

- From S06's report: texts for the refusals `no_second_answer`, `not_only_yours`, `belongs_to_step` and `draft`.
