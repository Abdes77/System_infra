Verify: exit 0 in 2278 s

One serious fault was found and repaired: a second press on "Book correction" while its dialog faded out booked the correction twice. Six smaller faults were repaired too. Source files changed, so I made the full run again on a rebuilt test database, after the last source change.

## Problems found

| # | How serious | Problem | Change |
| --- | --- | --- | --- |
| 1 | **high, money** | The content of a dialog stays on the page for 0.2 s while it fades out, and its confirm button was active again in that time. A second press then sent a second `funds.adjust` with a new request id: booked twice. After "Cancel" a press still sent the correction once. Shown with the old code: 2 calls, and 1 after Cancel. | `actions.tsx`: from the moment the dialog closes the button is off and its click sends nothing. Test `sends nothing from a dialog that fades out` (booked, without an answer, cancelled). |
| 2 | medium | While the browser is offline the read after a failed action waited for the network, and the dialog with it: no message, and it could not be closed. | `queries.ts`: the fees, the money and the ledger are read with `offlineFirst`. Test `says at once, also offline, ...`. |
| 3 | medium | A payback, a retry or a fee whose answer was lost said "It did not work. The data was read again." It may have worked. The comparison used the same text, and reads nothing again. | A text of its own, `refusal.noAnswer` ("No clear answer came back, so it may have been done ..."); `refusal.other` says only "It did not work." Same test. |
| 4 | medium | `funds.refund` answers 0 also when Stripe refused the refund at once. The toast then said "No new money was to be paid back." | "No new money was paid back. A refund that failed is in the list with its code." The expected text in `tries a failed refund again with one call` was corrected for this. |
| 5 | medium | The usual reason for a refused currency is that someone else gave the workspace another one meanwhile. The page then reads that currency, the currency field disappears and its message with it, while the typed amount silently counts in the new currency. | The amount field says "The currency of this workspace is now EUR. Check the amount." Test `says that the workspace has another currency now, ...`. |
| 6 | low | The toast of a fee showed what was typed, not what the server answered, as the brief asks. | It shows the answer. Test `says the fee the server answered`. |
| 7 | low, texts | `spend_open` also refuses while the advertising still runs, which the text did not say. The comparison shows 0 for a ledger in another currency, without a word about it. | Both texts say so. No test of their own. |

`docs/DECISIONS.md` has one more `- TADYS13c, review:` line for 1 to 3. `ar-XB.json` was written by `pnpm i18n:test-language`.

No frozen contract file was changed by the step or by this review. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## As a `support` user

With `advertising.read` alone neither page shows a money button. The requests are `me`, `fees.list`, `funds.get`, `funds.list` and, when pressed, `compare` (a read). `tenants.get` and `tenants.list` are asked only with `tenants.read`. Without `advertising.read` only `me` is asked.

Left as it is: the deletion dialog shows its link to the money page also to a role that may delete a tenant but lacks `advertising.read`. The brief asks for the link, and the page then says that the role may not see it.

## Each money button pressed twice

Fee of a plan, fee of a workspace, back to the plan's fee, Correct, Pay back and Try again share `ConfirmAction`. A second press before the button is drawn as off, while the call runs, or while the dialog fades out sends nothing.

## Labels, colours, sides

The labels of the kinds, states, causes and totals were compared with the contract and the engine; 4 and 7 are what differed. No text, colour or left/right is written by hand in the page. For all currencies offered, the digits used to read an amount (`@erp/money`) and to write it (`formatMinor`) are the same in Node 22.

## Planted faults

29 faults, one at a time, each against the tests of `routes/money` and `views`, each taken out again. All 29 are caught.

| Area | Faults | Tests that failed |
| --- | --- | --- |
| Money actions | no guard after closing (only since the new test); no guard while running; sign of "take out" lost; currency always sent; reason not trimmed; retried once; held back while offline; lost correction taken for a refusal; pay back sends when off; no new read after success; dialog closes while running; back to the plan's fee sends 0; a `sending` refund cannot be sent again | 3; 4; 1; 1; 1; 8; 2; 3; 1; 2; 1; 1; 1 |
| What `support` may do | buttons Correct and Pay back; fee buttons of a workspace; Try again; edit of a plan's fee; `tenants.get` and the name search without `tenants.read`; no gate on either page; menu entry for everyone | 1; 1; 1; 1; 1; 1; 1 and 2; 8 |
| What is shown and read | "not set" as 0; marker with the label of its kind; amount by floating point; 501 lines; wrong line number of a refused line | 2; 1; 7; 1; 1 |
| Deletion dialog | reason `advertising_not_settled` not known; link gone | 1; 1 |

## What I ran

- `pnpm test apps/admin packages/i18n` before my changes: 13 files, 144 tests passed.
- `pnpm test apps/admin/src/routes/money` after them: 2 files, 45 passed. The new tests against the old code: 6 failed, as they should.
- The 29 planted faults above, and the double booking with the old code.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test:a11y`: exit 0, 30 passed.
- Test database rebuilt, then the full verify by `verify-proof.mjs run TADYS13c`: exit 0 in 2278 s; 1,970 files passed, 29 skipped; 80,613 tests passed, 54 skipped, 0 failed.
- `node autobuild/steps/verify-proof.mjs check TADYS13c apps/admin/src/routes/money/page.test.tsx`: ok.

a11y: 30 passed, 0 failed.

## What I read

- The brief, the step's report and its diff (of `ar-XB.json` only the size)
- apps/admin/src/routes/money/: all eight files; routes/credits/queries.ts, routes/operations/toast.tsx, api.ts
- The changes in apps/admin/src/router.tsx, views/shell.tsx, views/shell.test.tsx, views/tenants/overview.tsx and overview.test.tsx, e2e/a11y/admin.spec.ts, packages/i18n/locales/en.json, docs/DECISIONS.md
- packages/api-contract-admin/src/advertising/funds.ts and meta.ts; packages/server-admin/src/procedures/advertising/funds.ts
- packages/server/src/advertising/funds/staff.ts; parts of refund.ts, refund-rows.ts, spend.ts, currencies.ts
- packages/ui/src/components/ui/dialog.tsx; parts of packages/blocks/src/fields/format.ts and packages/api-contract/src/errors.ts
- autobuild/steps/verify-proof.mjs

Rule 14: nothing searched; the repairs are glue of this page, with what is installed.
