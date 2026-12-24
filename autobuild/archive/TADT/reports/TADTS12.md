STATUS: DONE

Verify: exit 0 in 1186 s

Built `sendResults`, `listConversions` and `createConversion` in `packages/ads-wire-tiktok/src/{results,conversions,hash}.ts`, wired them into `src/index.ts`, and wrote their `WIRE_NOTES` entries. `wire.maxResults` is 650.

## Done when

1. Fixture check: 23 new fixtures (7 `listConversions`, 4 `createConversion`, 12 `sendResults`), each with page and day; three complete notes; the names are out of `test/open.ts`. The plan's fixture check and its behaviour script, both run by hand: exit 0. `wire.ts` checksum and comparison: exit 0.
2. The two printed hash pairs pass under happy-dom and node: `test/hash.test.ts` and `test/hash.node.test.ts` run the same tests from `test/hash-run.ts`.
3. `no plain personal data` in `test/results.test.ts`: 500 generated people. The right hashes are taken out first (made with `node:crypto`), then the rest is searched for every part of six characters of the address or number, as given, in lower case and digits only. Searched: requests, answers for code 0, 20001, 40002 and an unreadable body, and refusals. Addresses and numbers put into other fields are searched for too. One test proves that the search finds a planted part. I also broke the code in four ways (plain number, plain address, consent ignored, altered error text) and each made tests fail.
4. `test/max-results.test.ts`: 650 full results to a CRM event set are 260,721 bytes, 700 do not fit 262,144. An offline set is smaller (650 are 216,525 bytes). The number stands in `wire.maxResults`, the note and `docs/DECISIONS.md`.
5. A result in a currency TikTok lacks (`BGN` and others) goes without `value` and `currency`: "goes without value and currency when TikTok lacks the currency", and the fixture `build-currencies.json`.
6. Every reason for leaving a result out is tested alone and among good ones, with the output order (19 cases). Repeated keys, and codes 0, 20001, 40002, 40100, 40105 and 50000, have their own tests.
7. Commands, all exit 0: `pnpm --filter @erp/ads-wire-tiktok typecheck`, `pnpm exec biome check packages/ads-wire-tiktok`, `pnpm test packages/ads-wire-tiktok` (`Test Files 43 passed (43)`, `Tests 1943 passed (1943)`), `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. Full verify, first run: `Test Files 1511 passed | 26 skipped`, `Tests 57527 passed | 48 skipped`, `VERIFY-END exit 0 in 1186 s`. Nothing in the package changed after it started.

Not confirmed:
- `sendResults`: the oldest event TikTok takes (no page read names an age; 28 days is our own limit), and whether 20001 occurs on this path.
- `listConversions`: what an account without event sets answers. An empty list and `null` are read as none, an answer without the list is an error.
- `createConversion`: the code for a name that exists already.
- All stand in `docs/HUMAN_TODO.md` as TADT-5 lines, in the fixtures and in `WIRE_NOTES`.

For the chain session:
- `parse` must get the same `ctx` as `build`: `ctx.now` decides which results were too old, so another `now` could call a sent result not sent.
- TikTok drops a repeated event only within 48 hours, so repeating after a lost answer is safe only that long.
- One CRM event set takes `qualified`, `won` and `lost`; `createConversion` need not be called once per kind. Our event names are custom events, which TikTok reports but does not optimise for (doc 1771101186666498).

Rule 14: SHA-256 comes from the installed `@noble/hashes`, phone parsing from the installed `libphonenumber-js`. No registry search, no copied file.

Deviations:
- Outside "Owns", `src/days.ts` got `readInstant` (moved out of `src/leads.ts`, which now uses it), so that the reading of an ISO instant is not written twice. The rule is unchanged and the tests of `listLeads` pass as they were. `src/vendor/words.json` got the 62 currencies, as the brief says. `test/hash-run.ts` is new, in the package's pattern for running tests in both environments.
- Two more reasons leave out a single result: `day_invalid` (its `at` is no instant) and `amount_invalid` (negative or fractional). Refusing the whole request would hold back the good ones.
- A currency's digits are those the platform stores amounts with (HUF, IDR, COP and PKR have none), not ISO 4217's. A test compares them with `Intl`, as the test of `@erp/money` does.
- A lead id that is not digits counts as none; text that is no e-mail address, or no valid international number, is not hashed. The choices are in `docs/DECISIONS.md` (six lines `TADTS12`).
- The two sections named for documents got lines in `docs/DECISIONS.md` and `docs/HUMAN_TODO.md` only; `docs/research` is protected and unchanged.

Skipped: the live check (no TikTok account): `docs/HUMAN_TODO.md`, the lines `TADT-5, listConversions`, `createConversion` and `sendResults`; command `node tools/ads/live-tiktok.mjs` (built by track TADT2).

UI: nothing deferred by this step.
