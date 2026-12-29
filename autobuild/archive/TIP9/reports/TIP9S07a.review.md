Five faults found in the stand-in and fixed, each with a test that failed before the fix; two gaps closed without a code fault.

## Found and fixed

All in `packages/units/src/testing/`; the tests are in `packages/units/test/testing/stand-in.test.ts`.

1. **Medium: an order called off with only taken back costs was not undone** (`units.ts`, `endHolding`). `hasCosts` was true for any entry; TIP9S04 defines it as an entry that is neither taken back nor a taking back. The customer's holding ended and a second one began, instead of the first going on. It now asks `stands`.
2. **Medium: an internal sale after `delivered` made a second period** (`money.ts`, `periodOfSale`). A unit sold, delivered and then passed to the sister entity stays `delivered`; `closeSalePeriod` with `internal` then looked only at the sister's holding and wrote a new sale of one day there, while the real one stayed without a price.
3. **Medium: an internal sale could be written into an older sale to a customer** (`money.ts`, same function). It took the last earlier holding of ours, also with a customer in between or of the same legal entity. It now takes only the holding right before, of another legal entity.
4. **Low: `sold_waiting` did not ask whether the sold period is the last one** (`store.ts`, `saleNow`). After a sale closed without a move and a later period that was withdrawn, the older sale still counted as waiting and the next move undid it. It now follows the sentence at `SaleNow`.
5. **Medium: identifiers** (`units.ts`, `addIdentifiers`). Two of one kind in one call: the second silently released the first. And when a new value released the main identifier, the field `identifier` kept the released one. Both are right now. That a new value releases an earlier one at all remains the builder's choice, for TIP2 to confirm.

Gaps closed:

- "Leaving and coming back" by a move to `received`, from `delivered` and from `archived` (a customer's unit), had no case that checks the eight fields together; it has one now. The code was right.
- `docs/DECISIONS.md` got three lines at its end: the identifiers, the holding of an internal sale, and that "no event" of `orderUnit` means no `unit.received`. `unit.state.changed` and `unit.holder.changed` are raised there. The comment in `api.ts` ("no event is raised") can be read more strictly; the writer of S07b and TIP2 should know.

## Left as it is

- `closeSalePeriod` with `internal`, a new key, the unit already at the sister entity and the price already written: it makes a sale of one day on the sister's holding. The brief names only "the period without a price" there, and the same call may be the sister's own internal sale.
- `profile.fields` may name a system field (`state`, `on_hold`) and is not refused; the design does not say what the server answers.
- A listener of `onEvent` that throws makes the call reject although the change stands.

## Checked

- Every bullet of the brief against the code of `src/testing`, with the rule files, D16, D18 to D23, D27, 10.2 and section 18. The repair of `expectedCosts` and the six fixed cases of "Repairs" are there and right.
- `node tools/db/ensure.mjs`, then `pnpm vitest run packages/units`: 17 files, 578 tests passed, 2.47 s.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `grep -rnw pending packages/units/src`, and `company`, `contact`, `deal` as whole words in `packages/units/src`: nothing.

**Not run:** the full `pnpm verify`, as the brief tells the reviewer. The builder's report has `Verify: exit 0`; that was before these fixes. They touch only `src/testing` and its test; no code outside `packages/units` imports the package yet.

**Paths and licences:** no frozen contract file was changed, and `packages/units/src/types.ts` and `src/api.ts` were not touched. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
