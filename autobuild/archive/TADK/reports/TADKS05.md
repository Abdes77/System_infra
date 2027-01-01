STATUS: DONE

Done when:
- `test/fixtures/keys.json` holds at least 20 values over every kind of action and basis, computed a second time with `node:crypto`: `pnpm test packages/ads/`: 25 keys and 6 markers, all 11 action kinds and all 7 basis kinds (the test checks the coverage). The file was written by a script that does not use the package; `change.test.ts` (Node environment) hashes the canonical text of each case with `node:crypto` and compares both that and the package's answer
- another version of the plan gives the same key for creates and another for a budget; the order of keywords does not matter; a new text gives another marker for the ad only: `test/change.test.ts`: "is the same for a create of another version, and another for a budget", "does not depend on the order of the keywords ..." (300 generated lists), "is another for the ad only, when the ad has a new text": pass
- `parseLanding` on at least 1,000 generated texts and hostile addresses without a throw: `test/landing.test.ts`: 1,000 texts, 1,000 hostile addresses and texts of up to 7,000,000 characters: pass. `landingUrl` twice gives the same bytes: every fixed case and 1,000 generated addresses: pass. Every row of Q41.133 has a case in the same file
- `node autobuild/steps/tadk-checks.mjs spot keys landing`: "tadk spot: keys, landing"
- `node autobuild/steps/tadk-checks.mjs signatures changeKey objectMarker parseLanding landingUrl`: "4 signatures"
- `node autobuild/steps/tadk-checks.mjs exports TADKS05`: "7 values and every type"
- `pnpm test packages/ads/`: 8 files, 1,155 tests passed (`tadk-checks.mjs time 30`: 2.1 s)
- typecheck, lint and check: phases of the full verify below, exit 0

Verify: exit 0
Verify time: 1454 s
Rule 14: `@noble/hashes` was looked at first: it has SHA-256 (used through `src/hash.ts`) but no base 32, so that is three lines of our own, as the brief says. `canonicalJson` of `@erp/workflow`, the built-in `URL` and `URLSearchParams` for reading. Nothing was copied; the npm registry was not searched, because the brief rules out a new package.
Settled details: in docs/DECISIONS.md under TADKS05. An empty value counts as not there, so of `gclid=&gclid=x` the `x` is taken; a first value that is too long is dropped and no later one replaces it. 500 characters are code points. `utm_source` and `utm_medium` are compared with case. `landingUrl` also removes `utm%5Fsource` and the like, which every reader takes for the same name. `https://` without a readable host is a `TypeError`. Keywords are sorted by code unit; the texts of `add_negative_keywords` are hashed in the order given.
Provides: internal, from `src/change.ts`, for TADKS06 and TADKS07: `planPath(key, groupKey?, last?)`, where `last` is an ad's key or a keyword `{ text, match }`, and `adContentHash(ad)`.
Deviations: none
Skipped: none
