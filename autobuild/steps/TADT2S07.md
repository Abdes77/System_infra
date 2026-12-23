# TADT2S07 · The kept portfolio

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1573. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1573`.

## Outcome

A portfolio of button words is made once per account, goal group and language, used for 30 days, and forgotten when an ad with it is refused. The one
migration of the track is written.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.6 5.14 5.15 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/server/src/advertising/core/assets.ts` and `packages/server/src/advertising/core/facts.ts` (as merged): `assetKey`, how a row becomes a
  member of `facts.assets`, where a place is forgotten; the newest migration that lists the kinds of `tenant.ads_assets` (`grep -ln ads_assets
  packages/db/migrations/tenant/*`)
- `docs/HOWTO.md`, "How to add a migration" (or the section of that meaning); `packages/db/test/` one test of a check on `ads_*`
- the names in `docs/DECISIONS.md`

## Owns

- `packages/db/migrations/tenant/4198_ads_asset_call_to_action.sql`
- `packages/server/src/advertising/core/assets.ts`; `packages/server/src/advertising/core/facts.ts` (only if the age must be judged there)
- `packages/db/test/ads-asset-kinds.test.ts`, `packages/server/test/advertising/platforms/tiktok/portfolio.test.ts`
- `packages/db/src/` (only the list of kinds, if the code holds one)

## Do not change

- The states of `ads_assets`, any row, any other column or table; the migration of another track
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- `4198`: the check on `tenant.ads_assets.kind` gets `call_to_action`. **Written from the newest list in `main`, every kind kept.** No row changes, no
  table. `node autobuild/steps/tadt2-checks.mjs kinds` compares it with every other list: a file with a higher number runs after ours on a fresh
  database (contract 5.15).
- **The second thing in 4198** (contract 5.14): `alter table tenant.ads_accounts add column unlisted jsonb`, null by default, with a check that it is
  null or an object of at most 4,096 characters. TADT2S11b writes `{ day, minor, seenAt, known }` into it. It is left out when TADT2S05 found a place
  that exists. The lists of columns that the code or a test holds get it (`packages/db/src/schema/tenant.ts` and what `pnpm test packages/db` names).
- Until the track is merged a mistake in 4198 is corrected in the file, and the local databases are rebuilt: drop those of `tools/db/lib.mjs`,
  `databases`; `pnpm db:setup`; `pnpm db:migrate`; `pnpm db:migrate --target test`.
- Key: `assetKey('call_to_action', { group, language })`; `group` `leads` for goal `leads`, `website` for `visits` and `sales`; `language` two small
  letters. Exported as `portfolioKey(goal, language)` for TADT2S09.
- **30 days** (contract 5.6): a row older than 30 days, by `ctx.now` against the row's own time, is not given in `facts.assets`; the next create makes
  a new one, which replaces the row.
- **Forgotten**: a create of an **ad** at TikTok that ends with class `invalid` or `notFound` forgets the portfolio row it used, in the transaction
  that records the end, at the place where places are forgotten. No other kind of row, no other platform, no other change. A lost answer or 40118
  forgets nothing.
- Tenant and account stand in every `where`: a portfolio of another account is never found, never forgotten.

## Done when

- `ads-asset-kinds.test.ts`: each kind of the merged list and `call_to_action` can be inserted, an unknown one not; the migration runs twice without
  harm; the new column takes null and an object, no list and no text
- `portfolio.test.ts`: found; 29 and 31 days; other goal group, language, account and tenant; forgotten after `invalid` and `notFound`; kept after
  lost, `permission` and `rate`; a place at another platform is forgotten as before
- both `db:migrate` commands, `C kinds` and K1 pass
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/db/test/ads-asset-kinds.test.ts
  packages/server/test/advertising/platforms/tiktok/portfolio.test.ts`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S07`, `pnpm
  db:migrate`, `pnpm db:migrate --target test`, `node autobuild/steps/tadt2-checks.mjs kinds`, `pnpm test packages/db`, `node
  autobuild/steps/tadt2-checks.mjs proof K1`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S07` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S07` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Provides:`

## Out of scope

- When a portfolio is made (TADT2S09).

## Review

By an agent that did not see the work, on Opus at high effort. Two tenants, two accounts of one tenant: can a portfolio cross? Read the list of kinds
against every migration yourself. A reviewer does not run the full `pnpm verify` (contract section 1).
