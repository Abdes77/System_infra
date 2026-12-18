# TKNWS01 review

Scope reviewed: commit da1d2b68 (the step). The rest of the range 356eb657..da1d2b68 is the merge of
origin/main (TVSP) and is not this step's work. No frozen contract file (`packages/*/test/contract/**`,
`docs/contracts/**`) was changed in the range.

## Problems found

1. **`rankFacts` let in intent rows of categories that were not asked, and ranked them first** (medium,
   correctness). For an intent row whose category is not in `asked`, `asked.indexOf(...)` is -1. Its
   score came out as `INTENT_BONUS + 0.05`, which is above every intent fact of an asked category and
   above a word match with the bonus near 0.4. In the source the database query kept such rows out
   (`inArray(category, asked)`). The pure function takes its rows from the caller (TKNWS08), so it
   has to make that check itself. Fixed in `packages/knowledge/src/rank.ts`: an intent row whose
   category is not asked is skipped. The new case `lets in no intent fact of a category that was not
   asked` in `packages/knowledge/test/rank.test.ts` fails without the fix (`['stray', 'financing']`).

## Checked, no change needed

- Reuse before port: robots.txt uses the npm `robots-parser` (MIT 3.1.2), not a hand-written parser.
  Page reading uses `htmlparser2`. Nothing duplicates `packages/egress` (no address checks), and no
  other robots or page-reading code exists on main. The DECISIONS lines are present.
- Purity: every file in `src` imports only `./*.ts`, `htmlparser2` or `robots-parser`.
  `categories.ts` imports nothing. `imports.test.ts` enforces both and tests the checker against
  violations.
- `package.json`: deps are `catalog:`, there is no `@erp/*`, and it exports `./categories`. The
  wiring in the catalog, pins, layout, dependency-cruiser, vitest config, the server dependency and
  the lockfile matches the brief.
- Ported code against the source at 5e75fe36: `html.ts` and `frontier.ts` differ from the source
  only in quotes, the import path, the new functions and the CRM words. The CRM words were removed,
  not disguised: `contact` became `get-in-touch|reach-us`, `our-company` was dropped, and `deals?`
  was taken out of the pricing intent. The scoring in `rank.ts` is the source's.
- Robots wrapper: the fixed origin keeps the origin check from ever returning `undefined`, and a
  path cannot change the host. The agent match ignores case (`formatUserAgent`), with
  `VanyreBot` first and `*` as the fallback. The longest match wins, and `Allow` wins a tie.
  `robotsForStatus` treats 2xx as parse, 4xx as allow all, and anything else as closed.
- Ported tests keep the source's assertions: the extractPage cases, the robots rule cases and the
  isCrawlable and pageKey cases. The stateful frontier cases were reasonably rewritten for
  `orderFrontier`. The new cases cover caller priority, depth, `siteHosts`, `toHttps`, VanyreBot
  versus `*`, 4xx and 5xx, bonus, `PER_INTENT` and origin tie-break.
- The `siteHosts` order (bare host first) is recorded in DECISIONS. It feeds an allow-list, so the
  order does not matter.
- `THIRD_PARTY.md` has one row per adapted file (5 src and 4 tests) with source URL, branch, commit
  and "owner's own code". Nothing is copied from n8n or from the SPEC section 4 projects.
  `robots-parser` is an installed MIT package.

## Commands run after the fix

- `pnpm verify`: exit 0 ("verify: ok in 675.9 s").
- `pnpm test packages/knowledge`: 7 files, 58 tests passed.
- `node tools/checks/layout.mjs`, `pnpm check:imports`, `node tools/checks/pins.mjs`,
  `pnpm check:licences`, `pnpm check:no-crm-code` and `pnpm install --frozen-lockfile` all pass.
