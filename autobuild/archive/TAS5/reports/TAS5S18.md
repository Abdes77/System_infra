STATUS: DONE

# TAS5S18 · The page /shared/<id>, and the way back to it after sign-in

Verify: exit 0 in 5249 s

This was the third full `pnpm verify` on the same code: `Test Files 3160 passed | 37 skipped (3197)`, `Tests 140787 passed | 84 skipped (140871)`.
The first two ended with exit 1, each on one test of `packages/server`, which this step does not touch. Both are faults of those
tests, named under `For the chain session:`. Nothing was changed between the runs. The third was started at 10:36 UTC on purpose,
outside the hours in which the second fault shows. `prune-test-tenants` did not fail in any of them.

## Done when

1. `pnpm test apps/client/test/shared-screen.test.tsx`: 29 tests passed, `describe('the shared page')`, with the real router, shell,
   catalog and blocks. Every point of the brief has its test.
2. `pnpm test apps/client/test/shared-sign-in.test.tsx`: 25 tests passed, `describe('back to the shared screen after sign-in')`.
   The two files together: `Tests 54 passed (54)`, four times in a row.
3. `pnpm test apps/client/test packages/i18n/test`: exit 0, `Test Files 62 passed (62)`, `Tests 1241 passed (1241)`. The only edit is the
   row `'sharing'` in `i18n.test.ts`; `page-data-chunks.test.tsx` asked for no row.
   `pnpm test:e2e e2e/signin.spec.ts`: exit 0, `7 passed (25.8s)`, unedited.
4. The lines asked for stand below.
5. `pnpm verify`: above. Before it `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, each ok.

Do the tests notice a fault? 13 single changes to the code were tried, each undone again: `gcTime`, `refetchOnReconnect`, `networkMode`, `retry`,
the key by id, the failure kept while it loads again, the focus on the `h1`, the new alert, the slash behind the id, the listener's address,
the guard's address, path against whole address, and the app host. Twelve turned a test red. The key by id did not, so a
test was added for it (the next share after a failed "Try again"), and it is red without the key.

Seen in Chromium with a throw-away browser file (removed; `me.get` and `sharedGet` answered by the test, records from the server): the screen with
tabs, a figure and a list, the refusal and the error, at 1280 and 390 px. The page was never wider than the window; a wide list
scrolls in its own box; after "Try again" failed again the button had the focus.

Rule 14: no search; everything here is specific to this product or small glue. No code copied, no dependency.

Reuse: main's `next` (`loginHref`, `safeNext`, `nextSearch`, the sign-in and second-factor pages, all unchanged), with one new function
`sharedNext` in `next-path.ts`; `screenRoutes`, `chunkPending`, `NotFound`, `meQuery`, `errorCode`, `AnswerScreen`, `common:tryAgain`. The way the button keeps
the focus follows `PageStateView` of the settings pages, which was not used itself: it has no `h1` and gives the focus to a box.

Screens: `/shared/<id>`, from `Alert`, `AlertDescription`, `Button` and `Skeleton` of `@erp/ui` and `AnswerScreen` of `@erp/runtime`. Looks from `BRIEF.md` sections
3 and 6, with the title row measured as in `PageHeader`; no board shows this page. The boards `ShellDesktop.dc.html` and `BlockOverview.dc.html`
were not opened: the shell is unchanged and the blocks draw themselves.

NOT FROM BLOCKS: /shared/<id>: the screen comes out of sharedGet, cut for each viewer, and is no page of the configuration; what stands in it is blocks

For the chain session:
- The other ways to sign in: there is no page for company sign-on or passkeys yet. Whoever builds one carries `next` along, as
  `/api/sso/start?next=` takes it already; until then they do not come back to the share.
- At a start without a connection `me` cannot be read, and the app's `ErrorView` stands at `/shared/<id>` as on every page. Left as it is.
- `Pending` of a file in `screens/` is known only once that file's chunk is there, so while the page's own code loads the general "Loading…" of
  `screens.tsx` stands there, for `/shared/<id>` as for `/settings/voice`. One line of text either way; `screens.tsx` is frozen here.
- Test fault 1, first run: `packages/server/test/billing/ended-debt.test.ts`, "goes the whole way", got no notice. It and `advance-notices.test.ts` use the one
  billing sweep of the installation (the cursor `billing.advance` and `billing_notices_claim`), so when both run at the same moment one takes the
  other's run or claim. Started together they failed 8 of 8 times (the failures then in `advance-notices.test.ts`); `ended-debt.test.ts` alone passed 3 of 3. Any full
  verify can meet it. They must not run side by side.
- Test fault 2, second run: `packages/server/test/isolation/schedule.test.ts`, "TSCH2 attack 24". A hold is made at the present time of day two days ahead. On a
  Saturday that is Monday, the first open day, and from about 07:30 to 10:30 UTC it covers the first time offered (09:00), which is then refused as taken.
  The whole file failed 4 of 4 times at 09:38 to 09:40 and once more at 09:41 with the hold printed; it passed 2 of 2 at 10:35. A verify begun
  in those hours of a Saturday fails.

Deviations:
- The row of the title is the page's own and not `PageHeader`: its `h1` takes the focus and breaks anywhere, and `PageHeader` would draw buttons of
  the shared blocks at the end of the row, which is kept for TAS5S19.
- "One `h1` in every state" also holds while `sharedGet` is asked: the loading text is then the `h1`, for screen readers only.
- With `screen: null` the date is not shown, as that row of the table names only the title, who shared it and the sentence.
- After "Try again" the focus goes to the `h1` of the refusal too, and only while nobody moved it elsewhere.

Skipped: nothing. The browser test and the accessibility scan are TAS5S20.
