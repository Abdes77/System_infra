STATUS: DONE

# TADSS02c: Lengths of texts and addresses in @erp/ads

Verify: exit 0 in 2448 s (2554 test files, 112244 tests)

That is `tads-checks.mjs save TADSS02c`, on databases made anew (10 dropped, `db:setup`, both `db:migrate`, `tools/seed/platform.test.ts` 10 of 10).

The prepared patch was read, applied (tests first, then code), deleted, and everything below was run anew.

## Done when

- **Meta 1,024 / 1,025, LinkedIn 100 / 101, plain letters.** `plan-rules.test.ts` (tables `TEXTS` and `BUSINESS_NAME`), `capabilities.test.ts` (both numbers and their sources). Tests first: `pnpm exec vitest run` of the two files with the old code gave 49 failed, 782 passed; green with the new code.
- **Each address member with `HTTPS://`, `Https://`, a cut emoji in path, query and fragment: `url`.** One table, `UNSENDABLE`, used for `finalUrl` (google) and for `privacyUrl` and `thankYouUrl` (google, meta, tiktok, linkedin). Accepted: `https://EXAMPLE.com` and a whole emoji in path, query and fragment.
- **`pnpm test packages/ads/`**: 30 files, 4492 tests passed. `node autobuild/steps/phases.mjs pnpm test packages/ads` (the gate's form): typecheck, lint, check and tests exit 0 (237 files, 23666 tests).
- **KAD1 green**: `tads-checks.mjs proof KAD1`: ok, 100,000 histories, seed 17, 0 violations, 849 s (`autobuild/reports/proof/KAD1.json`).
- **Step tests**: `tads-checks.mjs tests packages/ads/test/plan-rules.test.ts packages/ads/test/capabilities.test.ts`: `tads-checks tests: ok`.
- **Alone on main**: see `Landing alone:` below.
- `node autobuild/steps/phases.mjs`: exit 0. `tads-checks.mjs scope`: ok. `attacks --step TADSS02c`: ok (no case names this step). `needs tadk`: ok. `only TADSS02c`: `4 files, all its own`.

## The one comparison of the two packages

`.tmp/tadss02c-lengths.mjs` (reads the JSON rules of `@erp/ads-text` and `CAPABILITIES`): 26 fields in `@erp/ads`, 26 with the same `chars`; no `min`/`max` differs; no field in one package only; 29 rules in `@erp/ads-text`. The three further ones are the second rules the brief names: `google.performance_max.headlines` (at least 1 of at most 15), `google.performance_max.descriptions` (1 of 60), `google.demand_gen.headlines` (1 of 30). The test over both packages is TADSS07b's.

## Lines for the gate

Rule 14: no new generic piece, so no package searched or added; `URL` and the `\p{Cs}` class of the language, the numbers from the platforms' pages.
Provides: `CAPABILITIES.meta.texts.feed.primaryTexts.chars` 1024 and `CAPABILITIES.linkedin.texts.feed.businessName.chars` 100 of `@erp/ads`; `checkPlan` answers `url` for a scheme not in small letters or half a character in `finalUrl`, `privacyUrl`, `thankYouUrl`; no signature changed.
Landing alone: yes; `src/capabilities.ts`, `src/plan-rules.ts`, `test/{plan-rules,capabilities}.test.ts` of packages/ads copied whole into `git worktree add .tmp/alone origin/main` (f91b68c121); `pnpm install --offline --frozen-lockfile` exit 0, `verify.mjs --only typecheck` exit 0, `--only check` exit 0, `pnpm test packages/ads/` exit 0 (29 files, 4,376 tests) on the second run (first run: one time limit under load, TADS-F12); worktree removed.
Decision line: - TADSS02c: `checkPlan` now takes `https` in small letters only and refuses an address with half a character (TADK-F4, F5): stricter, never looser (`https://EXAMPLE.com` replaces `HTTPS://EXAMPLE.com` among the accepted); Meta's primary text is 1,024 and LinkedIn's business name 100, from the platforms' pages (read 25 December 2026); the second length rules stay in `@erp/ads-text`.
Size: 23 added lines of code and comments + 34 of tests
Skipped: none (no live check in this step).

## Deviations

- `checkUrl`: "stricter by one line" is two code lines (the `i` flag gone from the scheme pattern, `\p{Cs}` among the refused characters), plus one comment line.
- One line of `packages/ads/src` beyond the two numbers, their sources and `checkUrl`: the header comment of `CAPABILITIES` said that texts have no source there, which is no longer true; it now names the two exceptions.
- The KAD1 proof also wrote to `docs/KPI_LOG.md` and `autobuild/kpi.json`. Both were put back from copies taken before it, because the step may not change `docs/`.
- No line in `docs/DECISIONS.md` (contract section 16): it is the `Decision line:` above, for TADSS07b.
- A time limit in the worktree of origin/main: `hostile.test.ts` "of thousands of items", 1,069 ms against 1,000, with KAD1, typecheck and check beside it. The file alone passed (36 of 36), then the whole package. TADS-F12 in `autobuild/FINDINGS.md`; TADS-F13 there records what of TADK-F4 and F5 is repaired.

## For the chain session and the reviewer

- For the chain session: `docs/design/part-41.md` 14.7 still says 2,200 and 25 (file not edited).
- The builder opened the three pages: Meta's asset feed options ("Body text: maximum length of 1024 characters"), LinkedIn a566295 ("100-character limit on the company name"), LinkedIn's single image ad specs (no company name field). The Spotlight page (a425222) was not opened.
- Seen on that specs page, outside this step and not checked further: it gives headline 70, introductory text 150, description 70 for LinkedIn (the fetch summary does not say whether these are recommendations or maxima); both packages carry 200, 3,000 and 300.
- `autobuild/reports/TADSS02c.prepared.md` is left as it was and is out of date.
