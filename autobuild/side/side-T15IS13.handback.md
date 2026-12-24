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
