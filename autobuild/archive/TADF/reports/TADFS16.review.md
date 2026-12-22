# TADFS16: review

Only documents changed, and only text this step had added. No code, no test, no frozen contract file.

## Found and changed

1. **Serious (money). The first cap of an account.** "Read the account with `getAccount` before `setAccountCap`" cannot be followed there:
   without a cap `getAccount` gives `cap: null`, which does not say what was spent (tried: `spend_cap` "0", `amount_spent` "12345" reads as
   `cap: null`). A binding that takes null for 0 sends too low a cap for an account that has already spent. ARCHITECTURE now says so and where
   the number comes from; BUILD_REPORT lists it as a third gap in the contract; one line in `docs/DECISIONS.md`.
2. **Medium. BHD and JOD** also read back lower than asked (three decimals with us, two at Meta; tried: 12345 goes out as 1234). ARCHITECTURE
   named only currencies without decimals, so a binding could have repeated the change for ever. Added, with the two of the eleven it concerns (CRC, TWD).
3. **Medium. What `build` refuses** lacked cases TADF2 meets at once: filled `longHeadlines`, `paths`, `logos`, `productIds`; no headline or
   primary text; `call_now` without phone or form; a form and a phone; limits of targeting and special categories; `maxClickMinor` by goal;
   `notify`; `listLeads` without a form; the form of `requestId`. "Leads and calls without the Page" is true of the ad set, not the campaign. Corrected.
4. **Medium. The binding's list** did not say that a video must be `ready` before its ad is made. Added.
5. **Small.** `ctx.accountId` of the four manager operations is the id of our business: added. An error code without subcode is `<code>` alone:
   added. The unit of `spend_cap` when read does stand on a page (research, getAccount); the text said none names it. "One test file per
   module" was not so for `answers.ts` and `create.ts`. BUILD_REPORT called `@noble/hashes` a new dependency; two packages used it already.

## Checked, no fault

- The rest of the ARCHITECTURE section against all of `packages/ads-wire-meta/src`: error order, outcome, proofs, absence, `accountOf`, Page token, results, end days.
- BUILD_REPORT's 26 names against `WIRE_NOTES`, and 108 of 223 fixtures, by script; its other numbers against the TADFS15 report; step titles against the briefs.
- HOWTO against constants, tables and the conformance test. TADF-1 holds every point of the brief, money first; both owner lines are readable without code knowledge.

## Commands after the changes

- `tadf-checks.mjs docs` -> ok; `tadf-checks.mjs scope TADFS16` -> ok; `kpi-log.mjs KAD14` -> ok
- `node tools/verify.mjs --only check` -> exit 0, `verify: ok in 89.9 s`
- `pnpm test packages/ads-wire-meta` -> 29 files, 1,979 tests passed
- Not run: full `pnpm verify` (`TADF-common.md` forbids it to reviewers of document steps); typecheck and lint (no code changed).

For the chain session:
- Third gap in the contract: `WireAccount` has no spent amount without a cap, so the first `setAccountCap` has no exact `spentMinor`.
- `WIRE_NOTES` does not mention items 1 and 2; code was out of scope here. TADF2 should add both to its brief.
