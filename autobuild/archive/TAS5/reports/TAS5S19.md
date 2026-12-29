STATUS: DONE

# TAS5S19 · The share form

Verify: exit 0 in 4637 s

`Test Files 3161 passed | 37 skipped (3198)`, `Tests 140856 passed | 84 skipped (140940)`. One run, begun at 12:52 UTC after the last change of code;
nothing under `packages/` or `apps/` changed since. `prune-test-tenants` did not fail.

## Done when

1. `pnpm test packages/runtime/test/share`: 63 tests passed: `the share form` 42, `the share form: the command` 12, `the share form: the network` 8,
   `the share form: right to left` 1. Real catalog, real `AppRuntime`, a stand-in that notes every call. Every point of the brief has its test.
2. `pnpm test apps/client/test/shared-screen.test.tsx`: 35 tests passed (29 before): "Share" for the owner; none for a colleague, without a screen, in a
   read-only workspace, in a support session; from one share to another with the form open.
3. `pnpm bundle:report`: `Client shell (entry and static imports), gzip: 348.96 kB (target <= 350 kB)`; `3.97 kB assets/ShareScreen-….js` stands under the lazy chunks.
   **The shell was over the limit before this step**: 350.10 kB with my wiring taken out, 350.19 with it. See the first deviation.
4. `pnpm test packages/runtime/test/render packages/runtime/test/assistant apps/client/test packages/i18n/test packages/runtime/test/share`: exit 0,
   `Test Files 78 passed (78)`, `Tests 1542 passed (1542)`. This ran before the change of `router.tsx`; the full verify ran them again after it.
5. The lines asked for stand below.
6. `pnpm verify`: above. Before it `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, each ok.

Because of the change of `router.tsx`: `pnpm test:e2e e2e/signup.spec.ts` exit 0, `4 passed (23.7s)`; `pnpm test:a11y` exit 0, `45 passed (5.4m)`.
No accessibility test opens the share form yet (TAS5S20).

Do the tests notice a fault? 14 single changes to the code were tried, each undone again. Eleven turned a test red. Two change nothing that can be seen (`\r` between
addresses, which is trimmed anyway; the path cut before its first dot, which the pattern does as well). One, the `key` of each opening, was not noticed: a test was added
(opened again before the closing animation is over) and is red without the key.

Seen in Chromium with a throw-away browser file (removed; `me.get`, `sharedGet` and `share` answered by the test), at 1280 and 390 px and in `ar-XB`: the form open, an address
refused, no answer (a 502 with HTML and a cut connection), done. By real keys: Enter opens it, Tab, arrows, typing, Enter in the title sends, Escape gives the focus
back. The first three calls had one `commandId`, the one after a change another. The page was never wider than the window. axe-core found nothing in the dialog, but for the
hovered button named under `For the chain session:`.

Rule 14: no search; everything here is specific to this product or small glue. No code copied, no dependency.

Reuse: `Dialog` and the other parts of `@erp/ui`, `inAppHref`, `useRuntime`, `useBlockRuntime`, `toDataError` and `errorCodeOf`, `newId`, `hashKey` of TanStack Query (compares the
screen by what it holds), the texts `records:share.error`, `pageChunk` and `chunkPending`. `CopyButton` of the email settings was not reused: it is in `apps/client`,
which `@erp/runtime` cannot import, and it does not select the address.

Screens: the form is a `Dialog` with `Input`, `Textarea`, `Label`, `Button`, `Alert` of `@erp/ui`; native radios as in Settings, Design and This device, as `@erp/ui` has none. Boards: `BlockForm.dc.html` (fields,
hint and error under the field, buttons at the end), `Components.dc.html` (dialog), `DesignClient.dc.html` (radio with a title and a sentence). The button stands at the end of the title row of `/shared/<id>`.

NOT FROM BLOCKS: share form: it runs a module operation with asked values, which needs runOperation (TBLK3 of part 60)

For TAS7: `<Suspense fallback={null}><ShareScreen screen={screen} /></Suspense>` beside `AnswerScreen`, not inside it. It is lazy, so without a `Suspense` of its own the nearest one above
shows its fallback for a moment. A second screen at the same place gets a `key` (`<ShareScreen key={id} … />`), else an open form goes on with the new screen and what was typed for the first. Leave it out
in a read-only workspace and in a support session, as `shared-screen.tsx` does: the component itself does not look at those.

For the chain session:
- The client shell is 1.04 kB under its limit. `pnpm bundle:report` prints an excess but exits 0, and nothing in `pnpm verify` looks at it, so main went over 350 kB unnoticed.
- The primary `Button` of `@erp/ui` under the mouse (`hover:bg-primary/90`) falls below the contrast axe asks for with the colour of the test workspace Acme (`#0f766e`). It is the shared
  button (TUI01), not changed here. TAS5S20 should move the mouse away before it scans.

Deviations:
- `apps/client/src/router.tsx` is outside the step's paths. `/signup` and `/signup/done` are chunks of their own now, because the shell had to come to 350 kB or less and was over it
  already. They open on `app.<domain>` alone, so no workspace needs them at its start. The cost: one more small file (2 kB) for a visitor of the signup.
- "Send by email" and "Email addresses" instead of "e-mail": the catalog says "email" everywhere, also in the refusals of this form.
- The second sentence of the text for no answer ("nothing is sent twice") stands only while it is true. After a change of a field, the language or the screen it reads "Something has changed since.
  If you press Share now, it may be shared a second time."
- After a refusal of `commandId` itself the next press takes a new id, although nothing changed: with the same one it could never succeed.
- An address typed twice is sent once, by the rule of the server.
- `networkMode: 'always'` is named on the mutation as asked, with `gcTime: 0` beside it, so that the addresses and the note leave the query client with the form.

Each choice has its line in `docs/DECISIONS.md`.

Skipped: nothing. The browser test and the accessibility scan of the form are TAS5S20.
