No changes needed.

Nothing was changed under `packages/` or `apps/` (nor anywhere else but this file), so no new full `pnpm verify` was run; the builder's
`Verify: exit 0 in 5249 s` is for the code as it stands. No frozen contract file changed in this step, and no file was copied from elsewhere.

What was read: the brief, the whole diff, `next-path.ts`, `router.tsx`, `root.tsx`, `api.ts` (sign-out, `followOwner`), `screens.tsx`, `gate.ts`, `shell.tsx`,
`AnswerScreen.tsx`, the contract of `sharedGet`, and how the installed router commits an address.

What was checked:

- **The way back.** `sharedNext` has the UUID rule of `packages/server/src/share/store.ts`, takes one slash behind the id, and is undefined on the
  app host. Both callers go through `loginHref`, so `safeNext` still judges the path. Only the path is taken, no search and no hash. The existing
  lines of `next-path.ts` are untouched.
- **Races.** Tried with a throw-away test (removed) on the real router: `unauthenticated` raised just before, in the same tick as, and a
  microtask after the sign-out's own way to `/login`. Each ended at `/login` without `next`. A session found ended by the guard while leaving
  the shared page for another one also ends at `/login` alone.
- **The slash address.** `/shared/<id>/` opens the screen with one request, both signed in and after a sign-in. The step's own test holds only its
  `/login?next=` address; seen in the same throw-away test.
- **The page.** Flags off and an id that is no UUID ask nothing. The error is looked at before the cached answer. `gcTime` 0 and the key by id leave
  nothing of the share before. Emptying the client while the page is open asked no second time. Title and name are plain text in `dir="auto"`; the
  name does not go through the catalog's interpolation. Nothing is logged by the page.
- **Texts.** In `ar-XB` the sentences for one and two missing parts come in the test language, not in English.
- **Scope and tests.** Only owned files changed; the one edit to an existing test is the row `'sharing'`. The tests assert addresses, request
  counts, focus and whole texts, with the real router, shell, catalog and blocks. The lines the brief asks for are in the builder's report.

Commands run on the unchanged tree:

- `pnpm test apps/client/test/shared-screen.test.tsx apps/client/test/shared-sign-in.test.tsx`: 54 passed.
- `pnpm test apps/client/test packages/i18n/test`: 62 files, 1241 tests passed.
- `pnpm test:e2e e2e/signin.spec.ts`: 7 passed.
- `node tools/verify.mjs --only typecheck` (answered in 0.6 s, so from the cache), `--only lint`, `--only check`: each exit 0.

Not checked again: the look at 1280 and 390 px in a browser (the builder's report describes it; TAS5S20 brings the browser test), and the two
test faults of `packages/server` named for the chain session, which this step does not touch.
