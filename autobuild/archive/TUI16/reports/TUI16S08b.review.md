# TUI16S08b · review

One problem found and repaired, in the focus after the drawer. The chat part needed no change.

Verify: exit 0 in 6525 s

That run is of 29 December, 18:17 to 20:06 UTC, on the final content: `Test Files 3189 passed | 39 skipped (3228)`,
`Tests 142689 passed | 86 skipped (142775)`. Nothing but this report was written after it.

## Found and changed

1. **SHOULD, repaired: what opened the modal window was forgotten while the window was still open** (`packages/runtime/src/render/opener.ts`).
   The builder keeps the window's own opener behind the element in the window, because Escape closes the window before the drawer over
   it. Two ordinary ways lost it, and the focus was on `<body>` once both were closed:
   - a press on an empty place in the window before the drawer is opened from it: it cleared the whole list, not only what was noted
     in the window;
   - a second drawer opened from the same window: closing the first one emptied the list.

   Now what is noted under the window stays for as long as the window is open. With that kept, a drawer closed over the window could have
   given the focus to the page under the window, so `useFocusReturn` passes over what is outside an open window.
   Tests: three cases in `packages/runtime/test/render/drawer-focus.test.tsx`. The two for the ways above were red before the repair.
   The third ("a drawer closed over the window gives nothing to the page under the window") was green before; it guards the repair.
   One line in `docs/DECISIONS.md`.

## Judged, no change

- `e2e/a11y/shell.spec.ts`, the two lines the merge changed: they weaken nothing. The blank lines keep the fake answer long now that the
  chat reads it as Markdown; `exact: true` makes the match of the heading "Ask" stricter.
- Escape with the open list: it is taken only when the key comes from the drawer or window that holds the chat (on `/chat`, from the
  list), so the question before a delete and a record's drawer over the panel close by themselves first.
- The list read again on focus: one request for coming in, none for a step inside; it cannot loop (`read` is stable).
- The sentence of a chat that is not kept is true on the page and in the panel. The unused key `history.notKept` stays by the track's rule.
- `focusIsLost` counts any focused ancestor of the chat, not only a drawer or window. It is asked only when the input or "Load more" goes.
- Every changed Playwright statement is awaited. No protected path, frozen contract file or copied file is in the step.

## Run after the change

- `pnpm test packages/runtime/test/render packages/blocks/test/chat apps/client/test/shell-entries.test.tsx`: 21 files, 354 tests passed. All
  of `apps/client/test` ran in the full verify.
- `pnpm test:e2e` on `e2e/ai-chat.spec.ts`, `e2e/a11y/ai-chat.spec.ts`, `e2e/a11y/shell.spec.ts`, `e2e/modal.spec.ts`, with `--trace off`:
  `10 passed (1.5m)`.
- `node autobuild/steps/tui16-checks.mjs shell 346 chat-block conversation-list answer-chart`: passed, first load 345.23 kB of 346 (0.05 kB more
  than before the review; 0.77 kB are left).
- `tui16-checks.mjs awaited` on both chat specs: `awaited: 2 files`.

Not checked in a browser: the two ways of finding 1 are proven by the unit tests only.
