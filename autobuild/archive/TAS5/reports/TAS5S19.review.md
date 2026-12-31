No changes needed.

Nothing was changed under `packages/` or `apps/` (nor anywhere else but this file), so no new full `pnpm verify` was run; the builder's
`Verify: exit 0 in 4637 s` is for the code as it stands. No frozen contract file changed in this step, and no file was copied from elsewhere.

What was read: the brief, the whole diff with its tests, the contract and the handler of `screens.share`, `addresses.ts`, `data/errors.ts`, `api.ts`,
`page-chunk.tsx`, `init.ts` of `@erp/i18n`, `Dialog` and `Alert` of `@erp/ui`, and what listens to mutations in the runtime (`persist.ts`, `money.ts`).

What was checked, by reading unless a command is named:

- **The command.** One id for each opening, a new one after any change of a field, the language or what the screen holds (members in another order are no
  change), and after a refusal of the id itself. The same one only after an error or no answer with nothing changed. A change while it is being sent, or
  one taken back, also gives a new one. The text "nothing is sent twice" stands only while the next press sends the same id.
- **Once, at once.** A ref stops a second press before the next render. `networkMode: 'always'` and `retry: false` are on the mutation, and the client's
  request layer sends nothing again. The answer of a closed form reaches nobody, because its callbacks go with the component.
- **Answers.** Every code of `SCREENS_SHARE_REFUSALS` has its text and its place. `emails.<n>` counts in the list that was sent. 5xx and no answer give
  "not known"; below 500 is a refusal.
- **What the browser says first.** The limits are those of the contract, measured after trimming, as the form sends it. Doubles are dropped by the rule of
  the server.
- **Privacy.** No log line, address or storage holds what was typed; `gcTime: 0` takes the input out of the query client. The title of the screen is in no
  field, and the server drops it from the screen it stores.
- **The page.** "Share" only with `mine`, a screen, no `restricted` stage and no support session. When another user signs in, the page's answer is
  dropped, and the form with it.
- **Loading.** All catalog groups are loaded at the start, so opening the form does not suspend and the button keeps its place for the focus.
- **`router.tsx`** (outside the step's paths, explained in the builder's report): the two signup pages use the same `pageChunk` pattern as the pages
  beside them, are loaded on the app host alone, and are imported nowhere else.
- **Tests.** They assert exact inputs, call counts, ids, focus and whole texts, with the real catalog and the real runtime. No existing test was weakened.
  The lines the brief asks for are in the builder's report.

Commands run on the unchanged tree:

- `pnpm test packages/runtime/test/share apps/client/test/shared-screen.test.tsx packages/i18n/test`: 110 passed.
- `pnpm test packages/runtime/test/render packages/runtime/test/assistant apps/client/test packages/i18n/test packages/runtime/test/share`: 78 files,
  1542 tests passed.
- `pnpm bundle:report`: exit 0, shell 348.95 kB (at most 350), `ShareScreen` 3.97 kB under the lazy chunks. The built style sheet has the form's own classes.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

Not run again: the full `pnpm verify`, `e2e/signup.spec.ts` and `pnpm test:a11y` (the builder's results stand), and the look in a browser at 1280 and
390 px (the builder's report describes it; TAS5S20 brings the browser test).
