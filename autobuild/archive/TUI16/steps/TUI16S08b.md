# TUI16S08b · Closing the drawer gives the focus back, and the chat in the Ask panel

## Outcome

A person who opens a record in the drawer (from the chat or any other page) and closes it, with Escape or the close button, has the focus on what opened it again, not on the top of the page. The chat in the panel of "Ask" behaves as on its page.

**Rules of the track** (a reviewer flags a violation as MUST)
- Screens in the design of `autobuild/designs/vanyre/` from the parts of `@erp/ui` and the tokens that exist (builder rule 16). Texts
  only from the catalog (`packages/i18n/locales/en.json`; then `pnpm i18n:test-language` writes `ar-XB.json`), `start/end`, no hex
  colour. The existing keys under `records:chat` and their texts stay as they are; add keys beside them.
- The server decides: the browser computes no right, sends a proposal's id only, and shows errors as catalog texts chosen by code, never
  the server's message, issue paths or field ids. No change in `packages/server/src` (beside a file this
  step's "Owns" names), `packages/api-contract` or a frozen contract: when a requirement cannot be met without one, report `STATUS: BLOCKED` with the proof.
- Not ours: the frame, navigation and tokens (track TUI01, now in main; this step repairs one fault of its drawer), blocks `form` and `detail` (TUI09), the inbox (TUI17), the assistant (part 46).
- The keys `ai.history`, `ai.actions`, `workflows.core` stay in no plan. No live model.
- In `e2e/`, every `page.`, `locator.` and `expect(locator)` statement is awaited (order 143); the reviewer looks for one that is not.
- Platform code: no package search (builder rule 14); look in the repository for what exists first (rule 15). No new dependency.
- Each choice you make: one line at the end of `docs/DECISIONS.md` (`- TUI16S08b: <choice> (<why>)`), with `cat >>`; the file has 3 MB, never open it.

**Verify and time.** `pg_ctlcluster 16 main start` before any test. Iterate with `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check` and the step's own tests; at the end run the full `pnpm verify` once, in the background with the
tool's `timeout` set to 3600000 (it takes 20 to 35 minutes; the default of 30 minutes would cut it off), wait for its end, and write the line `Verify: exit 0 in <seconds> s` into the report (the gate reads it). A test outside the step fails: run it alone, then verify once
more, and say what you saw. Never raise a limit, never skip or loosen a test. Stop every server you started. **Reviewer:** changed no
code: do not run the full verify; changed code: run it once and write the same line into the review report.

**Where it comes from.** S08 found the fault (`autobuild/reports/TUI16S08.md`, "Open: the drawer does not give the focus back"): the sheet of `DrawerHost.tsx` has no trigger element and, unlike `ModalHost.tsx`, does not note who opened
it. The chain session ruled on 25 December 2026 that this track repairs it once TUI01 is in main; it is. The repair is written: `autobuild/handoff/TUI16/drawer-focus.patch` moves the noting of the opener out of `ModalHost.tsx` into one hook
`useFocusReturn` (`packages/runtime/src/render/opener.ts`) that both hosts use, with two unit tests. It applied to the tree of 29 December, but its tests were never run on this version.

**1. Red first.** Apply only the patch's change of `packages/runtime/test/render/drawer.test.tsx`, run it, and write into the report what failed. Then apply the rest. Read it as a colleague's draft: what main changed in the two hosts meanwhile stays.

**2. Cases to prove** (unit tests in `packages/runtime/test/render/`; those the patch or `modal` tests hold already are named, not written twice): Escape and the close button; the page under the drawer drawn anew while it is open (the opener is a new element);
a modal window opened from inside the drawer (its close gives the focus back into the drawer, then the drawer's close to the page); an opener that is gone (no error, and the focus is not lost inside a removed element); a page opened with the drawer already in its address (no opener: nothing is thrown).

**3. In a real browser.** `e2e/ai-chat.spec.ts` (the chip of a record) and `e2e/a11y/ai-chat.spec.ts` (the table's button) close the drawer with Escape: replace the comment there that says why the focus is not checked by `await expect(...).toBeFocused()`. No new test case and no longer time limit. Run both specs with `--trace off`.

**4. The chat in the panel of "Ask"** (`apps/client/src/views/ask-panel.tsx`, in main since TUI01; the merge of 29 December made it hold this block). Read from the code at the merge, none proven: prove each by a test that is red first, then repair; one that does not happen is named in the report.
- Escape while the list of conversations or the question before a delete is open closes that only; the next Escape closes the panel.
- A conversation that ends (full, closed, gone) while the panel is open and has the focus: the focus goes to the button that leads on (`data-slot="chat-way-on"`), as on the page.
- The sentence for a chat that is not kept ("it ends when you leave this page") is untrue in the panel, where the chat outlives a change of page. One text that is true in both places, through the catalog; no setting for it.
The panel and `/chat` are two places with an open conversation each: that stays (one line in `docs/DECISIONS.md`). A list that is opened anew reads its first page again, so it shows what the other place added; if it does not, repair that.
In `e2e/a11y/shell.spec.ts` the merge changed two lines of main's test of this panel (the long fake answer has blank lines; the heading "Ask" is matched exactly). The reviewer judges whether they weaken anything.

## Read

- `autobuild/handoff/TUI16/drawer-focus.patch`; `packages/runtime/src/render/DrawerHost.tsx`, `ModalHost.tsx`, `opener.ts`; `packages/runtime/test/render/drawer.test.tsx` and the test of the modal window beside it
- The two browser specs, at "Escape"; `e2e/README.md` for how to run one spec

## Owns

- `packages/runtime/src/render/DrawerHost.tsx`, `ModalHost.tsx`, `opener.ts`; `packages/runtime/test/render/**`; `apps/client/src/views/ask-panel.tsx`; `packages/blocks/src/blocks/chat/**`; their tests; locales; `e2e/ai-chat.spec.ts`, `e2e/a11y/ai-chat.spec.ts`; `docs/DECISIONS.md`

## Do not change

- The paths the plan protects; what the drawer's address holds; which layer Escape closes first; how the Ask panel gives the focus back to its button.

## Interfaces

- Provides `useFocusReturn(isOpen)` in `opener.ts`. No other step needs it.

## Done when

- `pnpm verify` exits 0, with its line in the report.
- `pnpm test packages/runtime/test/render` passes; the report says which tests were red before the repair.
- Both browser specs pass with `toBeFocused()` after the drawer closes; the report gives their result and seconds.

- `apps/client/test` and `packages/blocks/test/chat` pass with a test for each point of part 4; `e2e/a11y/shell.spec.ts` passes.
- `node autobuild/steps/tui16-checks.mjs shell 346 chat-block conversation-list answer-chart` passes.

## Out of scope

- A row of a list that cannot take the focus (the patch notes nothing for it): say in the report what a person who works by keyboard meets there today.
