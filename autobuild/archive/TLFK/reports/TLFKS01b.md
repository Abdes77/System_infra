STATUS: DONE

The shared helpers stand in `packages/finder/src/internal` (hash, canonical, words, domain, languages, dates), with `src/data/shared-hosts.json`, `test/random.ts` and the tests in both environments (`test/internal-run.ts` and its two callers).

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node` -> `gate ok: purity surface internal internal.node` (exit 0). The tests hold all vectors, the edges of every helper and each `sameOwnDomain` example of the brief.
- `node tools/verify.mjs --only typecheck` -> exit 0
- `node tools/verify.mjs --only lint` -> exit 0
- `node tools/verify.mjs --only check` -> exit 0

As the track's rules say, `pnpm verify` and `pnpm test:e2e` were not run (TLFKS14 does).

Existing code: the domain split is the installed `tldts`. No package was searched or added for FNV-1a and the small text helpers: the brief fixes the two runtime packages. `mulberry32` is the repository's own (`packages/tax/test/calc-generate.ts`).

Deviations:
- `shared-hosts.json` also lists three full hosts under shared domains that nobody owns (`sites.google.com`, `m.facebook.com`, `business.facebook.com`). By the brief's rule alone two different firms' pages on such a host would count as one owner.

Skipped: none.

Decisions:
- TLFKS01b: the finder hashes with FNV-1a (`src/internal/hash.ts`), not SHA-256 of `@noble/hashes`: Q39.101 allows two packages only. These hashes find a change, they do not resist somebody who looks for a collision; whoever can change a text can change the pinned file too.
- TLFKS01b: `src/data/shared-hosts.json` also lists hosts under a shared domain that nobody owns (`sites.google.com`, `m.facebook.com`, `business.facebook.com`): there the first path part is the owner, so `sameOwnDomain` is false for them as for the shared domain itself.
- TLFKS01b: `registeredDomainOf` answers in the ASCII spelling (punycode), so `räksmörgås.se` and its `xn--` form are equal; a suffix outside the ICANN list counts as unknown.
- TLFKS01b: `foldText` also makes `´`, the backtick, angle quotes and French quotes plain; `canonicalJson` throws also for `undefined` outside an object member, a `Date` or other class instance and a value that contains itself.
