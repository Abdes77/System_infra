# Review of TUI02S12c: the button "Who can see this?", and every page opens only for whom it is meant

Verify: GitHub

Verdict: good. The code did what both briefs ask before this review. One comment was put back in its place and one missing proof was added; nothing the product does was changed. Nothing was found that lets anyone see or do more than permitted.

## Part TUI02S12b: the button on a record

### Found and repaired

1. **Low: a comment on the wrong type** (`packages/blocks/src/hooks.ts`). `RecordAccess` was put between the description of `BlockRuntime` ("What the runtime provides …") and `BlockRuntime` itself, so the description stood on nothing. Moved; words only, no test.
2. **Low: a missing proof** (`apps/client/test/access-pages-open.test.tsx`). No test changed the rights while a record was open. With `onRecordAccess` taken out of the dependencies of the runtime's memo (`RuntimeDataProvider.tsx`) every test of the step stayed green, although the button then stayed after the grant was gone. The code itself was right. Three new cases, "goes with the next `me.get` when …": the grant lost, the feature lost, another member signed in. With the dependency taken out the first two are red. The third stays green there, since another user gets a runtime of their own (the `key` in `shell.tsx`).

### Checked, nothing found

- Another member, and a workspace without the feature: no button and no word of it. `shell.tsx` takes the condition and the runtime's `key` from the same `me`.
- The builder: preview, "View as" and live actions are one `AppRuntime` without the prop; so are the previews of a view and of a document; the canvas has a runtime of its own without the member. Broken on purpose: the prop given to the preview makes `preview-bar.test.tsx` red.
- The portal, its pages and its links: no prop.
- An answer of the assistant, a shared screen and a member's own page: all drawn by `AnswerScreen`, which names its reads one by one.
- The PDF: drawn from each block's `print`, never from its component.
- A record that is not there, in the browser: the sentence, and no button. While it loads, after an error and after deleting: read in the code, no row of buttons.
- A start from the device copy and a support session: the button follows the same `me`; no second condition. Read in the code, not run.
- The way there and back, in the browser with a test that was not kept: from the modal window, from the modal window over a drawer (it takes the window's record), from the page of the record. The window goes, the page can be used, back opens the same address with the record, forward and reload work. The drawer is in the step's own test.
- First load: only the member, the hook, the prop and the condition; the button is in the chunk of the detail block alone. 349.7 kB, at most 350.00.
- The two pictures: the button is last, in the look of a second button, in one row at 390 px.

## Part TUI02S15a: the three pages on the real router

### Checked, nothing found

- Each page without the grant and without the feature says "Page not found", and no call leaves. Only the network page asks without its feature, once, since a list may be kept; with the grant missing it asks nothing, whatever is stored.
- The network page with a kept list opens by its address and `/settings` does not name it.
- Broken on purpose, one at a time, and put back; each made the file red: the check in the loader of each of the three pages, the check in the access page itself, `enabled` of the network page's reading, its answer to `NOT_FOUND`.
- The rows of `shell-of.ts` are compared with the source of the two registrations; the specs open Network and Audit log through `openSettings`; no `TUI01:` in `apps/client/src`, no route of this track in `router.tsx`.

## Open

- Low, not of this step: when the page's code cannot be loaded (no connection, never opened before), the press leads to the app's general "Something went wrong". Seen with the code's file blocked in the browser; every page loaded on demand goes through the same way. Owner: the shell (TUI01).
- The two review items of the builder's report stay as they are there: TUI02S16 for the first; the test that was red once in `answer-screen.test.tsx` has no owner yet. It was not run here.

## Run

- The four files of the step with `page-data-chunks` and `shell-entries`: 6 files, 186 tests passed.
- `pnpm test:e2e e2e/access-explain.spec.ts`: its 3 tests passed.
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. Client built anew, `pnpm bundle:report`, `tui02-checks.mjs shell 2.7 0.7`: ok.
- Not run: `e2e/crm`, `network`, `audit-log` and `access-closed`, since nothing they show was changed.
