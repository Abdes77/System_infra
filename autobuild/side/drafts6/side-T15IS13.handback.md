# T15IS13

## On merge 6 (d96691a59, 25 December 2026)

This section counts where it differs from what follows.

Applies after T15IS10, without a conflict and without a change; `side-T15IS13.lines` is unchanged. No `FABLE_OWED` row (the brief asks for none).

- **Blocks first (builder rule 17):** the step adds data only: a member of the block runtime, a hook, texts. No block, page, panel or setting is made, so nothing of the rule is owed and the report needs no line `NOT FROM BLOCKS`. The blocks built on it (TUI12) are to be general ones by that rule; the names `invoicing.lines`, `.summary` and `.payments` under "Interfaces" of the brief no longer fit it (the rule's own example is `lines`, not `invoicing.lines`).
- **Looked at for silent faults:** `rereadType`, `sameSubject` and `askFor` are as they were on merge 5; main's new panels and rate reads stand beside the member; `ar-XB.json` equals what `pnpm i18n:test-language` writes.

| What | Result |
|---|---|
| typecheck, lint, check | 0 |
| `packages/blocks/test/invoicing`, `packages/runtime`, `packages/i18n` | 2,670 passed |

- **Not run:** `pnpm bundle:report` (the report's `Shell:` line has to be measured), the full verify.

---


## On merge 5 (e761fbe15, 25 December 2026)

This section counts where it differs from what follows. Applies after T15IS06, 07, 09 and 10 of the same day.

**Joined with main** (conflicts in six files): both catalogs and `NAMESPACES` (`invoicing` stands after `money`), `packages/runtime/src/data/index.ts`, `RuntimeDataProvider.tsx`. `ar-XB.json` equals what `pnpm i18n:test-language` writes.

**Changed in meaning, because main changed the runtime's rules since the draft:**

1. `rereadType` now stands in `cache.ts`. The line of this step (after an own write the figures of invoices are read again) moved there, so it also holds for an import that ended.
2. `voidPayment`, `post`, `credit` and `recordPayment` go through `askFor` (`own.ts`): once somebody else is signed in in this browser, a change is not sent, and an answer that comes later is not given to the block.
3. `sameSubject` (`keys.ts`): a refused or gone record takes its figures and payments out of the memory, as it does its printed view; refused figures take the payments of the same document along, and the other way round.
4. The question every 30 seconds uses `pollEvery`: off line nothing is asked again and again.

- Three new cases in `packages/runtime/test/invoicing/invoicing.test.tsx` ("another user, and a refusal") show points 2 and 3. Each fix was taken out once, one at a time: a case failed each time; point 1 too. Point 4 has no case of its own here; `pollEvery` is main's and tested there.
- One new line in `side-T15IS13.lines`.
- **Catalog texts:** all 62 codes have one, `formula_conflict`, `value_not_stored` and `value_not_ready` among them. The test that reads the codes out of the server's source passes on the final code of 06, 09 and 10; the repair of 09 added no code.
- **Tests** (through the lock):

| What | Result |
|---|---|
| typecheck, lint, check | 0, with T15IS15 and T15IS12 on top (tests only) |
| `packages/blocks/test/invoicing`, `packages/runtime`, `packages/i18n` | 2559 of 2559 |

- **For the reviewer:** points 2 and 3 above, and whether a refusal of the invoice should also take the tax codes along (it does not: they belong to the company).
- **Open:** `pnpm bundle:report` was not run on this base; the `Shell:` line below is of the older one and has to be measured again for the report. The full verify was not run.

---

# T15IS13 on f0f58effb, after T15IS10 (25 December 2026)

Applies plainly after T15IS10. This part counts where it differs from what follows.

- New texts for `supply_required` (T15IS04), `value_not_stored` and `value_not_ready` (T15IS06).
- `required`, `supply_required` and `tax_code_required` also fit a deleted or hidden customer or product (review of 04): they say what to enter and where, and for a product that it may be deleted or closed to the reader. The texts of `buyer_region_required` and `buyer_vat_required` already say so.
- `useInvoicing().post` takes `expectedTotal`; its comment says to send it always and to load again on `stale_version`.
- Not built: a hint on the screen that a row rule hides lines from the preview's total. Nothing in the answer of `calculate` says it; posting counts all lines.

Results on this tree: typecheck 0; blocks, runtime and i18n tests 1433 of 1433. (`service_place` stands in the list `NO_CODES` of the catalog test: a column the template has no field on.)

---

# T15IS13 hand-back (side agent)

Patch `t15i-side-T15IS13.patch`, on top of T15IS10. Lines for `docs/DECISIONS.md`: `side-T15IS13.lines`.

## What it adds

- `packages/blocks/src/hooks.ts`: the member `invoicing` of the block runtime and `useInvoicing()`. No block, no screen.
- `packages/runtime/src/data/invoicing.ts` and the provider: figures, posting, crediting, payments, tax codes, over the client; query keys hold the tenant.
- Catalog namespace `invoicing` in `en.json`, and the pseudo-language `ar-XB.json` made by `pnpm i18n:test-language`: these two are all the languages the catalog has.

## Refusal codes

- Before this step no code of T15IS06, 09 or 10 had a text of its own. All have one now. A test reads the codes out of the server's source, so a new one without a text fails.
- No text yet: the words that say why a line has its tax. No screen shows them.

## For the reviewer

- One command id per intent; a void is never repeated by itself; after every change, also a failed one, records, figures and payments are read again.
- The figures and payments shown are asked again every 30 seconds.

## Results (through the lock, port 5434)

Shell: 321.65 kB to 322.38 kB

- `pnpm test packages/blocks/test/invoicing packages/runtime packages/i18n`: 951 of 951.
- `pnpm typecheck`, `pnpm lint`, `pnpm check`: exit 0, on the tree with T15IS13 and T15IS15.
- Verify: not run here.
- `pnpm bundle:report --help` was run once outside the lock by mistake. It left no process.
