# Closing repair, staff page "Connectors": review

The repair of the page is right; `connectors.tsx` is unchanged by this review. Its tests left two of its three parts unproven; the unit test now holds all three. Keyboard scrolling in a narrow window was measured in this review and is covered by no lasting browser test: this track may add none (`autobuild/CHAIN.md`, "Browser suite at its limit").

## Problems

| No. | How serious | Problem | Change |
| --- | --- | --- | --- |
| R1 | medium | The unit test "gives the table a name and the keyboard focus" passed with `tabIndex={0}` taken out: the DOM of that suite lets any element take the focus. No other test failed either, since at 1600 px the table now fits | `connectors.test.tsx` checks the attribute `tabindex="0"`; the test is renamed to say "a tab stop" |
| R2 | medium | No test covered `contain-inline-size`: it could be removed unnoticed | new unit test "does not grow with its table" in `connectors.test.tsx`: the page's outer element has the class, checked the way the file checks the wrapping |

A browser test for narrow windows, written first in this review, is taken out again under the rule above. `e2e/admin/connectors.spec.ts` is exactly as committed.

## Proof by temporary changes (all undone)

"Narrow test" is that removed browser test, at 768 and 390 px: the container scrolls sideways and the window does not, ArrowRight moves the container, `scanBoth` finds nothing. Its results are evidence from this review, not a lasting check.

| `connectors.tsx` | Unit tests | Existing browser test | Narrow test (removed) |
| --- | --- | --- | --- |
| as before the repair | the two tests of the repair, as committed, fail | fails with `scrollable-region-focusable`, `en` and `ar-XB` | failed (its first form, at 390 px) |
| without `tabIndex` | the tab stop test fails (passed before R1) | passes | failed: ArrowRight moved nothing |
| without `contain-inline-size` | "does not grow with its table" fails (nothing failed before R2) | passes | failed at 768 px: the container did not scroll |
| without the wrapping | the wrapping test fails | passes | passed |
| as repaired | all pass | passes | passed |

At 390 px alone the containment makes no difference (the navigation is a drawer there); beside the side navigation it does.

What the unit tests hold is the classes, the name and the `tabindex`. That these make the table scroll by keyboard in its own container is known from the measurements only.

## Checked without a change

Measured with a throwaway browser test, since removed: 320, 390, 768, 1024, 1280 and 1600 px, `en` and `ar-XB`, with the real connectors and with an added one of 60 hosts and 300 operations.

- axe: no serious or critical finding in the 24 cases. The window never scrolled sideways.
- Keyboard: one Tab from the heading reaches the table. The arrow keys move its container at 320, 390 and 768 px, in both directions. From 1024 px up the table fits, also with the added connector.
- `contain-inline-size`: the page had the full width of the content area in every case (288 to 1312 px), nothing collapsed or was cut off. It is a block child of the shell's `main`, which gives it its width; the top-bar layout of the shell has the same `main` (read in `app-shell.tsx`, not measured).
- Semantics: with `tabIndex` and `aria-label` it is still exposed as a table with that name, its rows and headers. `aria-label` on a `Table` is used elsewhere; a table that is itself a tab stop is new in this repository. The other `tabIndex={0}` are a board card and the rows of the list block, which act on a key.
- The focus ring shows on all four sides at 1024 px; where the table scrolls, its far edge scrolls with it.
- Logical directions, tokens and catalog texts: nothing against the rules. No test, scan rule or timeout was weakened. The shared `Table` is unchanged; the reason given for that holds.
- Comments and the line in `docs/DECISIONS.md` are true ("some 40 tables": 37 uses in 30 files).
- The builder's report says the unit test proves that the table "takes the focus". It did not (R1); that report is left as it was.

## Commands

- `npx vitest run apps/admin`: 10 files, 91 tests passed.
- `pnpm test:e2e e2e/admin/connectors.spec.ts`: 1 passed (the committed file; `git diff` on it is empty).
- `node tools/verify.mjs --only typecheck`, `--only lint`: each exit 0.
- `node tools/verify.mjs --only check`: exit 0, run before the browser test was taken out and the unit test of R2 was added; not run again.
- Not run, as the brief says: the full verify and the full browser suite.

Frozen contract files changed: none. Copied files: none. Servers started for this are stopped.

## Left open

- No lasting browser test covers a narrow window: neither the scrolling by keyboard nor the axe scan there.
- The table is a tab stop in a wide window too, where nothing scrolls (in `docs/DECISIONS.md`).
- "From the base URL" stands on two lines, also at 1600 px: looks only.
- Other tables without a control inside can meet the same finding once their content is wider than their place; not measured.
