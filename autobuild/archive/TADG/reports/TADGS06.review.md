# TADGS06 · Review

One small problem found and fixed.

## Found and fixed

1. **Minor, correctness: `joinAddress` could swallow the first parameter of the suffix.** It looked only at the last character of the
   address. `https://example.com/offer?q=what?` with `a=1` became `…?q=what?a=1` (the `?` belongs to the value, so `a` was lost), and
   `https://example.com/this&` with `a=1` became `…/this&a=1` (no parameters at all). Now only the first `?` begins the parameters, and
   a closing `&` counts only behind it. Changed: `packages/ads-wire-google/src/create/address.ts`; two cases added in
   `packages/ads-wire-google/test/address.test.ts`. TADGS08 (`splitAddress`, the inverse) should know both forms.

## Left as it is

- **An ad id in two ad groups.** Google's page ("API structure", Object IDs, the copy in `.tmp/tadg/ids.html`) says "Sharing an AdId across
  multiple ad groups is prohibited", so the choice in `docs/DECISIONS.md` holds. In an account that breaks the rule all the same, two such rows in
  one page make the ad list an error, and two rows split over a page end lose the second silently. The spec and the fixtures fix
  `id >` the last one, and campaigns, where the money is counted, are not affected.
- **One unreadable row makes the page an error.** Harsh, but visible; a shorter list would hide spending.

## Checked

- Spending the guard would not see: no campaign kind is filtered out, foreign and missing kinds are `O`; an amount that is missing, 0 or
  unreadable is null; an unknown status is `active`, a paused parent changes nothing, a removed one gives `removed`; a full page goes on
  after its last id, a short or empty one to the next stage; asset groups are reached for the whole account, under a `P` campaign and under `g<n>`.
- Review values of ads, asset groups and keywords against Q41.611 and the brief; the queries against the fixtures, section 6 (C4) and OP7.
- `findByMarker`: brackets and upper/lower case compared again, an asset group's ad only by its suffix, no condition on the status.
- Ids and cursors that come back are checked before they go into a query; error texts name members, never values.
- "Done when": each item has a test that asserts it. No fixture, contract file or `src/wire.ts` was changed; nothing was copied from elsewhere.

## Commands

- `pnpm test packages/ads-wire-google`: 18 files, 1276 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run, as the brief says; the builder's run was before this fix.
