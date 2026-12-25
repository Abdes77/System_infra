# TUI04S03b: review

Two faults in the product and one test that proved nothing, all repaired. The merge `ea7626fc4` is in order.
No frozen file was changed. `packages/ui/src/formula-editor` and `B/formulas` are as they were.

Verify: exit 0

(`tui04-checks.mjs run TUI04S03b verify` after my last change: `exit 0 in 3216 s`, 110,946 tests passed, 63
skipped, 2,497 files. `verified TUI04S03b`: "of the code as it is now".)

## Found and changed

1. **Medium: the highlighted suggestion went out of sight in the drawer.** The list is in the flow of the drawer
   and reaches under its footer; the editor does not scroll. In Chromium the option the arrow keys were on was
   hidden from the 6th press at 1280x900, from the 4th at 390x844, and always at 390x600. `FormulaInput` now
   scrolls that option into sight (`scrollIntoView`, nearest). Same run afterwards: in sight at all three sizes, 10
   presses each. Test: "keeps the option the arrow keys are on in sight".
   The cause is in `FormulaEditor.tsx` (frozen here); its other callers were not looked at. For the chain session.
2. **Low: the wrong words were marked while a newer text was checked.** The last answer stays until the next one,
   and its position is of the older text: with "nope" refused and "1 + nope" typed, "1 + " was marked and "Go to the
   error" selected it. The place is now given only while the same words stand there; the sentence stays.
   Test: "marks its place only while the words it is about stand there".
3. **Test that proved nothing:** "is drawn ... and asks no formula procedure" made the procedures' mocks and never
   handed them to the builder, so they could not be called. `openWorkflows` takes `formulas` now; three cases:
   without the feature, without the procedures, with both. It also waits longer than the editor's pause.
4. **Missing test:** the marks set from outside after the editor writes its own anew: "stays marked wrong and tied
   while the editor draws its own marks anew".

One line at the end of `docs/DECISIONS.md` for 1 and 2.

## The questions asked

- **The MutationObserver.** It does not loop: it writes only what differs, so its own change gives one more call that
  writes nothing. It does not fight React: `aria-describedby` is a constant string there, `required` is never
  written, and `aria-invalid` only when the editor's own state changes. The last is the one real case: the editor's
  problem goes, ours stays, React writes `false`; the observer puts `true` back (new test, red without the observer).
  Yes, the editor itself has `aria-invalid="false"` while only our words show a problem; the observer corrects it
  before the next paint. A property of `FormulaEditor` would be better; that file is frozen here.
- **The loosened assertions.** They still prove what they did. `messages(host)` is compared as a whole list with the
  exact sentence, so a missing, second or different message is red; `toContain` adds that it is tied to the input.
  After the problem is gone the description is still compared whole (`'A date '`). `aria-invalid="false"` means
  the same as no attribute.
- **Hidden names.** Right as reported: `packages/server/src/procedures/workflows.ts` 186 to 188 knows what is hidden
  and the answer does not carry it. The list offers the draft's names; the check refuses a hidden one.
  Still open, for the chain session: "a name hidden there is not offered" is not met.

## The form (section 6)

An untouched save of the trigger sends nothing (existing tests, green over the new editor); the editor calls
`onChange` only on typing or taking a suggestion. An emptied condition is left out, not stored empty.

## Planted faults, each taken out again

| Fault | Red tests |
| --- | --- |
| `check` given instead of `issues` | 5 |
| the names of another step; of the saved body | 1; 2 |
| hidden when the tools are null; functions taken from the tools | 20; 2 |
| unknown code dropped; problem without a place dropped; said twice | 4; 3; 5 |
| no observer; no description; no `required` | 1; 4; 4 |
| place always given; option not scrolled to | 1; 1 |
| Escape reaching the drawer (the editor's handler neither prevents nor stops it) | 1 |

Two plants stayed green. Without `stopPropagation` alone, `preventDefault` still keeps the drawer open: no fault. An
observer of children only (not of the attributes) also restores the marks, because the message goes in the same
draw; the attributes are watched as well for safety, and no test tells the two apart.

## Chromium

The real stack (`erp_e2e`, acme, workflow keys on for the look), the trigger form at 1280x900 and 390x844, English
and `ar-XB`, list open and with a problem: list and drawer inside the screen, nothing wider than the drawer, the
formula left to right, the first Escape closes the list with the focus kept, the second asks about the drawer. No page
error and no `formulas` request. The stack is stopped and the keys are off again. The list itself is cut by the footer
until one scrolls or uses the arrow keys (1).

## The merge `ea7626fc4`

Compared with what git merges by itself: only the six files with conflicts differ. `Builder.tsx` is main's with our
two changes (sections wrap; the workflow section shows its own error); `source.ts` has the routers of both.
`configuration.md`: 7.14 and 10.7 ours, 7.15 main's; main changed no other line of it. No line that either side
added to `FINDINGS.md` or `DECISIONS.md` is missing. The hashes of `contract-frozen.json` are main's, the one of the
joined contract is new and has its line in `DECISIONS.md`.

## Commands

- `pnpm test packages/builder/test packages/i18n packages/ui/test`: 63 files, 871 passed.
- `tui04-checks.mjs editor`: "TUI05's editor of main is used". `pnpm bundle:report`: exit 0, shell 321.2 kB; the
  editor (4.37 kB) and the functions (11.08 kB) are lazy chunks.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`; then the full verify.
- `autobuild/state.json` was already changed when I started; not by me.
