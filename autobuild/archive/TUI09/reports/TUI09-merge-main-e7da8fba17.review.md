# Review of the merges ce767b984 (main 287ac68c80, TUI05) and 62c0ab382 (main e7da8fba17, TUI08)

Verdict: the merges are sound. Nothing of either side was lost or doubled. One seam between them was
wrong and is repaired: the related records of the timeline did not know main's computed fields.

## Found and changed

1. Medium. The doubt was right. A related source of the timeline whose date is a stored computed field
   still being calculated is refused by the server (`VALIDATION`, issue `field_not_ready`), and the
   block said "The Call records could not be loaded." in red with "Try again". It now says what main's
   lists say ("This field is being calculated. ..."), once for all such sources, asks again every five
   seconds, and does not say "Nothing has happened yet" meanwhile. It uses main's `useFilling` and
   `Filling`, no second copy. Test: "says that a computed date is being calculated, asks again and
   shows the records then".
2. Low, the same seam. A date that is computed on read (mode `read`) can never be sorted or filtered by
   the server, so that source would have said for ever that it failed. It is now left out, as
   `related.ts` already does with other fields the server refuses. A mode that is not known yet is
   asked, as the list does with its stored sort. Test: "leaves out a source whose date is computed on
   read: the server cannot sort by it".

Both tests were red before the repair and are green after it. Changed files:
`packages/blocks/src/blocks/timeline/RelatedChain.tsx`, `packages/blocks/src/blocks/timeline/Component.tsx`,
`packages/blocks/test/timeline/related.component.test.tsx`, `docs/BLOCKS.md` (Timeline, related records).
No block setting changed; `pnpm ai:catalogue` was run and changes nothing.

## Noted, not changed

- Low, in the track: the title of a related record that is a computed field is shown from the row only.
  In mode `read` the row holds no value, so the type's name stands there; in mode `job` an old value
  has no mark. By reading, not tried. The list and the detail use `ComputedValue` for this.
- Low, already on main: the calendar block does not know the state "being calculated" either (no use
  of `useFilling` in `blocks/calendar`), so a source with a computed start date should end in its
  error line. By reading, not tried.

## Checked by comparison

- The 32 files only this track changed are byte for byte those of 5458196af. No file differs from
  main that this track did not change (autobuild left out).
- The 74 files both sides changed: every line this track added was looked for in the result (JSON files
  apart: catalogs below, block catalogue made anew, the fixture `every-block.json` not compared). What is
  missing was replaced by a later change of TUI05 (list, form, detail and copy with formulas, list
  version 2, the money test), and nothing of TUI05 was replaced by our older copy.
- docs/DECISIONS.md: no line of main lost, none doubled. Two old TUI05 plan lines differ from ours only
  because main moved the paths they name to the archive.
- Catalogs en and ar-XB: each of the 6,023 texts compared three ways, no loss, no conflict, no key twice.
- FINDINGS.md, HOWTO.md, e2e/README.md: nothing lost. plan.json and state.json hold TUI09 only.

## Read

- Both remerge diffs; the net diff of the branch against main for the sources and tests of blocks,
  runtime, builder, seed and the catalogue tool.
- List, board, chart and figure version 2: `createLabel` stands in the version 2 list settings, a
  version 1 node opens unchanged, and the cell keeps `choiceAs="badge"` and `converted={false}`.
- form/money.tsx: only a comment differs from main. Its test is main's, which asks more than ours did.
- Timeline: identical to the track's before the repair: comments, menu that is not modal,
  `not-first:mt-4`, amounts not converted.
- print.button: registered once, `usePrint` has no second user, no double of it came from main.
- templates/crm: main did not touch it. 68 block ids, none twice; no object id twice. The upgrade test
  names the eight changed pages.
- screen-refs.ts: `createLabel` is free text there, `viewId` is refused. `timeline` and `print.button`
  are not among `SCREEN_BLOCKS`, so the assistant's screens refuse them, with `related` and `add`.
- Tests: no assertion was weakened, no `only` or `skip` in the changed test files. Changed numbers
  (versions, 18 block types, 4 cached answers) follow the code.

## Ran

- `pnpm vitest run` on the related records test before the repair: 2 failed, 15 passed.
- `pnpm vitest run` on timeline, list, computed display, money, print button, runtime data, print and
  timeline, assistant screens, CRM templates, catalogue tool, gallery seed, builder form: 63 files,
  1,540 tests, exit 0. After that run only the form of one callback changed (a lint fault), and then:
- `pnpm vitest run` on the timeline tests, the runtime timeline block, crm-pages and crm-upgrade:
  12 files, 283 tests, exit 0.
- `node autobuild/steps/tui09-checks.mjs static`: typecheck 0, lint 0, check 0, exit 0.
- Not run: `pnpm verify` and the browser suites (GitHub runs them after this review).
