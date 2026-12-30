# TUI19S02a · review

Two problems found and fixed. The step changed no frozen contract file, and nothing was copied from elsewhere.

Verify: exit 0

(1732 s, 1801 test files and 72723 tests passed, 27 and 50 skipped, as in the build's run plus my two tests; log `.tmp/TUI19S02a-review-verify.log`. The build's own line is `exit 0` too, so there is no red case to read.)

## Found and fixed

1. **Serious: a second click could run the change again after it had succeeded** (`apps/admin/src/views/care/confirm.tsx`). The guard opened when `busy` ended. A closed dialog stays on screen while it fades out, with its button still working, so a late second click called `onConfirm` once more. It now also takes no answer once `open` is false. New test "takes no answer while an answered question fades out": 2 calls without the fix, 1 with it. In Chromium the dialog was still drawn at the second click, and one call was made.
2. **Serious: on a small phone the question was cut off** (`ConfirmDialog` in `apps/admin/src/views/page-parts.tsx`). The build reported this as a risk; I measured it. Ten long names, a reason and a problem are 828 px high in a window of 640 px. The dialog is centred and did not scroll, so its top (customer, names) and its buttons were out of reach. It now has `max-h-[calc(100dvh-2rem)] overflow-y-auto`, as the staff roles dialog has a like limit. In Chromium at 390x844, 360x640, 844x390 and 1600x1000 it stays inside the window, scrolls, and its button can be reached. New test "scrolls in itself when it is taller than the window" (class names only: happy-dom has no layout).

One line for both in `docs/DECISIONS.md`.

## Checked, no change needed

- `ConfirmCare`: names, count, bounds of the reason, emptying, `busy`, `problem`. Each "Done when" test asserts what it claims.
- `care-support.tsx`: copies no helper, fresh cache and router per page, `UNAUTHENTICATED` as in the API link. It and the test file type-check (temporary tsconfig outside the repository).
- `page-parts.test.tsx` and `staff-page.tsx` are unchanged since 442d25f13; the additions to `page-parts.tsx` are optional.
- The step's check: 5 files, 73 tests passed. Typecheck and Biome pass. The `fc.assert` search lists nothing that floats.
- No browser suite was run; the brief leaves it to S02b. The Chromium readings above came from a throwaway page, since removed.

## For the chain session:

- apps/admin/src/views/page-parts.tsx is in commit 8783816e35ceeadc5bb680a139d65c5066ee6768. I changed the file after it: the `className` of `DialogContent` in `ConfirmDialog` gained `max-h-[calc(100dvh-2rem)] overflow-y-auto`, with a comment, for the reason under 2.

Problems of commit 442d25f13, not changed. Line numbers are those of `page-parts.tsx` with my change. Those marked (shown) were reproduced with a throwaway component test.

They make a page of this track wrong:

1. **S05a, S07, S08, S09: the focus is lost on pages that are no `StaffPage`** (lines 214-221, shown). When the button that opened a dialog is gone, the focus goes to `[data-slot="page-title"]`, which only `StaffPage` draws. The customer page (`views/tenants/detail.tsx:49`) and "Upgrades" (`routes/upgrades/page.tsx:105` and `124`) have a plain `h1`. Remedy without touching `page-parts.tsx`: give those `h1` `data-slot="page-title" tabIndex={-1}`.
2. **S06, S08, S09: the focus is lost when the button goes away after the dialog closed, or is disabled** (line 216, shown for both). Pause, Cancel and "Stop allowing" disappear with the state that is read again. `isConnected` is still true at closing, and a disabled button takes no focus. The page should read the new state before it closes the question, or move the focus itself.
3. **S05a, and every page with a form drawer: two clicks on Save in one turn send the form twice** (`FormDrawer`, lines 287-292, shown). `busy` arrives a turn later. The drawer also fades for 300 ms after closing with Save still working (read in the code, not shown). The page needs a guard of its own, or `FormDrawer` one like `ConfirmCare`'s, which also looks at `open`.
4. **Any page that uses `ConfirmDialog` directly: the same double call** (its answer button in `ConfirmBody`, shown). Pages of this track should use `ConfirmCare`.
5. **S05b, S06, S09: a failed refresh is silent** (`PageState`, lines 157-162, shown). With data present the old answer stays drawn and nothing says so, also after `FORBIDDEN`. S06 and S09 ask that it is said: the page must write that line itself.

Smaller:

6. `FormDrawer`, lines 262-270 (shown): `submitted` stays true after a save that came back without a refused field. The next field that turns invalid while somebody types elsewhere takes the focus. This matters for S05a if its drawer checks while typing.
7. `issueText`, lines 598-605 (shown): an issue with an empty path, or of a field the form does not draw, ends as "check the fields" with nothing marked. The server can answer an empty path in `packages/server-admin/src/fleet/rollouts/plan.ts:211`, though not to a well-formed form.
8. `StaffPage`, `said` (lines 88-96): the same sentence twice in a row changes nothing in the live region, so a screen reader will probably say it once. S06 (several pauses) should put the name or number into the sentence.
9. `mergeNewest`, lines 619-623: where both sides changed a field, the typed value wins without a word. The page has to say so after `stale`.

What the tests and helpers do not prove:

10. `apps/admin/test/page-parts.test.tsx`: no test clicks twice in one turn, none covers a closing animation, an opener that is disabled or goes away later, or a page without `StaffPage`. The 44 px are proven by class name only.
11. `apps/admin/test/staff-page.tsx`: `click` and `button` also reach what lies behind an open dialog, so a passing click does not prove that a person could make it.
12. `e2e/plan-pages.ts`, `phoneFindings` (S02b, S10a, S10b): it measures the page's sideways scrolling and the height of controls, not whether a dialog reaches beyond the window, so it would not have found problem 2 above. The file has still never run.
