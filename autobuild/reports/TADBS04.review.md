# TADBS04: review

Two problems found, both repaired in `src` with a test. No frozen contract file and no fixture was changed.

## Problems

1. **Medium (security): parts of an access token could stay in a `WireError` message** (`src/errors.ts`, `clean`).
   A URL-encoded token was not recognised: of `Bearer <token with %2B>` only the part before the first `%` was cut out, and a long
   encoded token without the word `Bearer` stayed whole. The same for a token in quotes after `Bearer`, for `Bearer%20…`, and for one
   split by U+2028 or U+2029, which were removed only after the search and so joined the token again.
   Now `%`, quotes, `%20` and the two separators count. Tests: two new rows and one new case in `errors.test.ts`; the test that
   names, addresses and ids are kept is unchanged and passes.
2. **Low: a missing time zone was sent as `Greenland`** (`src/time-zones.ts`). The two zones without an IANA name stood in the table
   under the key `null`, so `toVendorZone(null, …)` found one instead of refusing. The types forbid `null`, so only untyped data
   could reach it. Now it is refused as `unknown_time_zone`. Test: one new case in `time-zones.test.ts`.

## Checked, nothing to change

- Requests: headers, secrets by name, ids and paths that cannot break out, the body limit in bytes, the download address and its placeholders.
- `accountOf`: a second account in header, body, lists, any depth, any case and a member named twice; very deep or heavily escaped bodies.
- Errors: status against code, order of the lists, `Index`, nested entries, `{}` and unreadable answers, `retryAfterMs`, `outcome`.
- Money: digits, limits, rounding. The refusal of `Number.MAX_SAFE_INTEGER` at 2 and 3 digits follows from the brief's own rule.
- All 75 zones (three spellings, IANA name, "also sent for") and all 35 languages compared with the research document by a separate script: no difference.
- `THIRD_PARTY.md`: nothing was copied, no row is needed.

## For later steps

- `accountOf` does not read an account named only by a search predicate (`{"Field": "AccountId", "Value": …}`). No operation of this track sends
  one, and the brief settles which members count; the research document already says it must be learned with insertion orders.

## Commands

After the repair: `tadb-checks.mjs tests …` (the six files; 1339 tests passed), `changed`, `wire`, `scope` and `scope frozen` ok;
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
The full `pnpm verify` was **not** run again after this repair in `src`, as the brief leaves it to the builder and TADBS14; the builder's
`Verify: exit 0` is for the code before it.
