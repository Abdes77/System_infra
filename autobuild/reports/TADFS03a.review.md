# TADFS03a review

## Found and changed

1. **Minor, fixed.** The contract says `secrets` are exactly the placeholders used in the address and the headers. The
   runner only compared the code's list with the fixture's, so a fixture that leaves out a used secret, or lists an unused
   one, passed when the code had the same mistake. `test/conformance/run.ts` now refuses such a `build` fixture; two cases
   in `test/runner.test.ts` prove it (`runner: fails on a fixture with a placeholder it does not list as a secret`,
   `... with a secret without a placeholder`).

Nothing else needed a change.

## Checked

- **Tables, whole, by script against `.tmp/meta-pages/`.** Zones: 480 rows on the page; 433 entries carry the number of
  their own name, none a wrong one; the 47 rows left out are all no place. Each of the 22 other names has the same clock
  time as its place on four days of 2026. Countries equal `zone.tab` where it has the name; the 38 names it lacks were read
  by eye. Of `zone.tab` only Ciudad_Juarez and Coyhaique have no entry. Currencies: all 66 rows, only `FBZ` left out.
  Languages: 6, 24, 5 and 9 with 44 stand on the pages named.
- **Runner, with inputs its tests do not try.** Bodies of 6 MB and with a million escapes, `__proto__` as a member, null
  and empty bodies, a user name in the host, double encoding, an empty query part, an encoded `=`, an encoded placeholder
  in the path, long numbers written as a fraction, rounded or negative: all judged rightly.
- The effects of the 31 operations against Q41.704; scope, `docs/DECISIONS.md` lines, no copied file, no secret.

## Left as it is

- The runner does not check the kinds of the values in a fixture's `ctx` (`"currencyDigits": "2"` is taken), and
  `"ctx": null` counts as absent. Writers of fixtures should take care.

## Commands after the change

- `pnpm test packages/ads-wire-meta`: 6 files, 180 tests passed.
- `tadf-checks.mjs cases s03a`, `package`, `scope TADFS03a`: ok.
- Conformance run: `KAD14 meta: 0 of 31 operations complete (0 %)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0. No full `pnpm verify`, as the common
  file says for reviewers: no code outside the package was changed.

Fixture corrections: none

Shared ground changed: none

No frozen contract file was changed by the step or by this review.
