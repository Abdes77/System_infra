STATUS: DONE

A member's own pages stand in their menu behind the role's entries and open inside the app at `/my/<id>`, showing only. apps/client only.

Done when: `pnpm test apps/client/test/own-page.test.tsx apps/client/test/shell-personal.test.tsx apps/client/test/shell-entries.test.tsx apps/client/test/shell-other-user.test.tsx apps/client/test/shared-screen.test.tsx apps/client/test/navigation.test.tsx` gave `Test Files  6 passed (6)`, `Tests  129 passed (129)`.
Done when: `pnpm bundle:report` (builds the client) gave shell 342.23 kB gzip before (342233 bytes, this step's source changes taken out for that one build) and 342.33 kB after (342331 bytes), limit 350 kB not raised, `pass: true`; the page is in its own chunk `assets/my._pageId-CtJi-Tzl.js` (1454 bytes gzip), not in the shell's list.
Done when: `node tools/verify.mjs --only typecheck` gave `verify: pnpm typecheck ok`; then `--only lint` gave `verify: pnpm lint ok`; then `--only check` gave `verify: pnpm check ok`.
Done when: the report has `Rule 14:`, `Made of:`, `NOT FROM BLOCKS: /my/<id>:` and `Verify:` below.

Rule 14: no generic or standard part, so no registry search. Reused: `AnswerScreen`, `NotFound`, `Alert`, `Button`, `Skeleton`, `ownWork`, `chunkPending`, the `ownPages` prop of `RuntimeShell` (TUP3S01), the catalog texts `common:loading`, `common:loadFailed`, `common:tryAgain`, `sharing:page.removed`. No new block, text, procedure or dependency.
Made of: `AnswerScreen` over the eight blocks that only show, with `NotFound`, `Alert`, `Button` and `Skeleton`; the frame follows `/shared/<id>`.
NOT FROM BLOCKS: /my/<id>: the page is one user's stored screen, cut by the server at each opening, so it is no page of the configuration; what stands in it is blocks, and only the frame (waiting, not loaded, not found) is code, as at /shared/<id>
Verify: shared run of TUP3S06, not run yet

Planted: each of these, one at a time, turned `own-page.test.tsx` or `shell-personal.test.tsx` red and was taken back: the call without `ownWork`; `retry: true`; reading again on focus; `screen: null` drawn as nothing; the title as HTML; the feature check left out of `shell.tsx`; doubles not dropped; `AnswerScreen` without its show-only surface.

Deviations: `packages/runtime` not changed. The frame and the loading skeleton of `views/shared-screen.tsx` are not exported and that file is not in "Owns", so `views/own-page.tsx` has its own small two. The "not found" view is wrapped in a focusable box, so that the focus has a place when "Try again" finds the page gone. A sign-in asked for at `/my/<id>` returns to `/`, not to the page (`next-path.ts` keeps only `/shared/<id>`; the brief does not ask for more). The page was not looked at in a browser; widths and directions are covered by the classes used at `/shared/<id>`, and the browser test is TUP3S06.

Skipped: none.

For the chain session: TUP1's `applyPersonalNav` is not in this branch, so `shell.tsx` passes the own pages itself. Whichever of the two tracks lands second joins them: `withOwnPages` is then not called for a menu `applyPersonalNav` draws, own entries take `ownPageHref`, and a page the user hid stays hidden, with a case for both.
