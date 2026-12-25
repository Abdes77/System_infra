**Moved onto 9874eea6a, the pushed T15IS08, without a change of content. <!--V-->Not run there yet; the results below are of the tree before.**

# T15IS13 on f0f58effb, after T15IS10 (25 December 2026)

Applies plainly after T15IS10. This part counts where it differs from what follows.

- New texts for `supply_required` (T15IS04), `value_not_stored` and `value_not_ready` (T15IS06).
- `required`, `supply_required` and `tax_code_required` also fit a deleted or hidden customer or product (review of 04): they say what to enter and where, and for a product that it may be deleted or closed to the reader. The texts of `buyer_region_required` and `buyer_vat_required` already say so.
- `useInvoicing().post` takes `expectedTotal`; its comment says to send it always and to load again on `stale_version`.
- Not built: a hint on the screen that a row rule hides lines from the preview's total. Nothing in the answer of `calculate` says it; posting counts all lines.

Results on this tree: typecheck 0; blocks, runtime and i18n tests 1433 of 1433. <!--13b-->`lint` and `check` were 0 before the last change, one name in the list `NO_CODES` of the catalog test (`service_place`, a column the template has no field on); on the last state not run yet.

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
