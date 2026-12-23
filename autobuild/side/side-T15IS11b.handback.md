T15IS11b is built. Its own tests, typecheck, lint and check all pass. Nothing is committed and no process of mine is left running. K1, K2, the full verify and the report are left for the main checkout, as you asked.

Patch: `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-T15IS11b.patch` (12 files; `.env.test`, `docs/DECISIONS.md` and `autobuild` left out).

## Files changed
Paths are under `/tmp/claude-0/s/794011199913/scratchpad/t15i-side-02a`.

**New**
- `packages/api-contract/src/contract/invoicing.ts`
- `packages/api-contract/src/schemas/invoicing.ts`
- `packages/server/src/procedures/invoicing.ts` (handlers and `mapped`)
- `packages/server/test/isolation-inputs/invoicing.ts`
- `packages/server/test/isolation/part-15-invoicing.test.ts` (K1)
- `packages/permissions/test/matrix/part-15-invoicing.test.ts` (K2)

**Changed**
- `packages/api-contract/src/contract/index.ts`, `packages/api-contract/src/schemas/index.ts` and `packages/server/src/procedures/index.ts`: one entry each.
- `packages/server/test/billing-stage/matrix.test.ts`: `invoicing.settings.get` joins `reads`.
- `packages/server/test/invoicing/settings.test.ts`: a new API describe. The T15IS11a cases are untouched.
- `docs/ARCHITECTURE.md` section 10: two rows for `invoicing`, one for members and one for grant `customize`.

`packages/server/src/invoicing/settings.ts` is unchanged; I found no defect in it.

## Tests run
All ran on port 5434 through `t15i-checks.mjs side`.
- **Main run:** 18 files, 1120 tests passed, 109 s. It covered:
  - `packages/server/test/invoicing`
  - `packages/api-contract/`
  - `packages/server/test/billing-stage`
  - both new `part-15-invoicing.test.ts` files
  - `packages/server/test/isolation/procedures.test.ts`
- **Second run in shuffled order:** `packages/server/test/invoicing` and both new case files, exit 0, 25 s.
- **Checks:** `pnpm typecheck`, `pnpm lint` and `pnpm check` each exit 0.

## What the report must say
- **Who may call:** `settings.get` is open to any member (effect `read`). `settings.set` needs grant `customize` (effect `change`). Both need feature `invoicing.core`; with it off, both answer `NOT_FOUND`, for an admin too.
- **Bank accounts:** a member without `customize` can read them. This follows design 4.6, because they are printed on every invoice.
- **Read-only workspace:** the read answers and the set is `402 TENANT_READ_ONLY`.
- **Error mapping:**
  - `InvoicingNotFound` and `MoneyEntityNotFound` give `NOT_FOUND`. The `reason` of `InvoicingNotFound` is not sent, because the contract's `NOT_FOUND` has no data.
  - `InvoicingConflict` gives `CONFLICT` with `data.reason`.
  - `ValidationError` gives `VALIDATION` with its issues.
  - Anything else is a 500 without its message.
- **How the error classes are tested:** nothing throws `InvoicingNotFound` yet. That test makes the settings functions throw each class through a pass-through mock, reset in `afterEach`.
- **Contract bounds:** they lie above the rule limits, so ordinary mistakes still get the rule's path and code.
  - The bounds: ids 100 characters, 20 accounts, account and BIC 100, Peppol id 200, 4,000 per footer text, language key 35, 50 footer languages.
  - Past a bound, or with an unknown member such as `senderId`, the answer is 400. An id over 100 characters is therefore 400; any shorter malformed id is `NOT_FOUND`.
- **T15IS11a notes:** I agreed with all three. The contract limits the footer languages to 50, the output allows `updatedAt: null` with `version: 0`, and `MoneyEntityNotFound` maps to `NOT_FOUND`.
- **K1, title `part 15 case 8 (settings):`** (one world for the file)
  - In A, B's entity id gets exactly the answer of a random id, for the get and five forms of set. B's row and fingerprint stay unchanged.
  - I added one case beyond the brief: B's page id in A's own settings is refused exactly like a random page id.
- **K2, title `part 15 K2 invoicing settings:`** It covers the four roles, a role with no grant, a role with each single grant, and the feature off.
- **Still to be filled in from the main checkout:** `K1 seconds: <n>`, the `Verify:` line and the `Open:` line (`Open: none` from my side).

## Lines to append:
`docs/DECISIONS.md`, under `## Final build, track T15I`:
```
- T15IS11b: the contract of `invoicing.settings.set` bounds only the size of an input, above the limits of the rules (20 accounts, 4,000 characters per footer text, 100 per id), so a person's mistake is answered by the rules with its path and code (`too_many`, `too_long`) and not as a bare 400; a footer has at most 50 languages, a limit only the contract sets, because `setInvoicingSettings` leaves their number open.
- T15IS11b: every member reads the invoicing settings, bank accounts included (design part 15, 4.6: they are printed on every invoice); setting them needs `customize`. The `reason` of `InvoicingNotFound` is not answered: `NOT_FOUND` of the contract carries no data.
```
No other shared append-only file needs a line.

## Unfinished or uncertain
- **Not run, as instructed:** full `pnpm verify`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`.
- **K1 time:** the new isolation file builds one more world. K1 is already near its 240 s, so check `K1 seconds`.
- **`mapped` is not exported:** later steps add their handlers to the same file, `packages/server/src/procedures/invoicing.ts`. A step that puts handlers in another file must export it.
