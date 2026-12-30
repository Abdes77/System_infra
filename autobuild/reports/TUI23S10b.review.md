# Review of TUI23S10b · Room in the client's first load

No changes needed.

No frozen contract file and no path under "Do not change" was changed by the step or by this review.

## Checked by reading

- The code that moved: the bodies in `data/print/access.ts` and `data/timeline/writes.ts` are those that stood in `print.ts` and `timeline.ts`; order, refusals and the `commandId` rule are the same.
- Another person signs in while the code loads. A print call is refused by `cache.mine`, which is made anew for the next person (`MeGate` has the tenure as its key). A timeline write goes on after the load, but its cache is the earlier user's (`ownCache` finds and writes nothing) and `retry.maySend` stops it before it is sent: `UNAUTHENTICATED`, as before the step.
- The load that fails: one rule for all layers (`live/later.ts`, tested in `test/live/later.test.tsx`), tried again after 5 s.
- Nothing on screen at the start is loaded later. No block calls `usePrint`; the timeline block still reads through the shell's own code and does not suspend.
- The change in `test/data/owner.test.tsx` only loads a module ahead; no assertion changed.
- The deviation (timeline writes instead of a part of `data/files.ts`) is right: `files.ts` is already a chunk of its own.
- The files the brief says not to touch are untouched, nothing was copied from elsewhere, no limit moved.

## Seen and left

- No block calls `post`, `edit` or `remove` of the timeline today either, so opening a record with a timeline fetches a 1.07 kB chunk that nothing uses yet. It is small, and it keeps the first press immediate once a block writes comments.
- The new cases for `print` cover its calls. That its hooks suspend and then work is covered by `test/print.test.tsx` and `test/live/later.test.tsx`, not by a case in the new file.

## Checked by running

- `pnpm bundle:report` and `node autobuild/steps/TUI23S-gate.mjs client -0.5`: pass, 339.96 kB of 340.26 kB (a second build gave 339.94 kB).
- `pnpm test` over `test/print.test.tsx`, `test/data` and `test/inbox` of the runtime and `tools/bundle/test`: 57 files, 1119 passed. `test/timeline.test.tsx`, `test/render/answer-screen.test.tsx` and the new file: 82 passed. The whole of `packages/runtime/test` was not run again.
- The new tests do prove something: with the check of the person taken out of `print`, with the timeline's early load turned round, and with `maySend` taken out, the matching cases failed (3 and 1). All three edits were put back.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- Not run: a whole `pnpm verify` and the browser suites (the brief leaves them to the track session on GitHub).
