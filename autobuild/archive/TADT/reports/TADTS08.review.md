# TADTS08 · review

Two problems found, both fixed. Nothing serious, no blocker.

1. **Low to medium, correctness (`src/create-ad.ts`, `hasOwnChanges`).** The step reports an ad as `unknown` when TikTok returns it with one of its own additions switched on, but it did not look at `auto_add_rule`. That rule cannot be sent beside `creative_auto_add_toggle` (doc 1843317390059522), so it cannot be switched off in the request, and the answer is the only place where it would show. An ad returned with `ENABLE_AUTO_ADD` for one of the three groups (own content, creator content, auto-generated) was reported as success. It is now `unknown`, like the other switches. `DISABLE_AUTO_ADD` and `APPROVAL_REQUIRED` stay success: neither adds anything by itself. This goes one step past the brief, in line with the builder's own deviation.
   - Tests in `test/create-ad.test.ts`: three cases that are `unknown` (they fail without the fix; tried), two that stay success.
   - `WIRE_NOTES.createAd` says it; one line in `docs/DECISIONS.md`.
2. **Low, wrong comment (`src/create-ad.ts`).** It said that without `dark_post_status` the video would also be posted on the profile. The page says "Default value: `ON`". Comment corrected; the request is unchanged.

## What was checked

- **TikTok's pages**, fetched again today: 1843317390059522, 1847839781968897, 1847302878676994, 1843324592169986, 1739067433456642, 1737587322856449, 1740050161973250, 1855450880142402 (enhancements), 1860735968798721 (product information), 1737172488964097 (codes), 1737174886619138 (call-to-action words).
- **Fixtures against pages:** the bodies, the answers and the quoted sentences of all four operations; the texts of codes 40053, 40502, 40902 and 40911. No difference found.
- **Fields whose default lets TikTok change, add or repost something:** `creative_auto_add_toggle` and `creative_auto_enhancement_strategy_list` (on by default in approved accounts) are sent off; `dark_post_status` is sent `ON` with linked accounts; `flaw_detect` and `auto_fix_enabled` are sent false. `product_info_enabled` (`UNSET`), `catalog_creative_toggle`, `auto_bind_enabled` and `pre_review_enabled` (false) and `thumbnail_mode` (manual, search only) are off by default and rightly left out. `ad_name` and `file_name`, which TikTok invents when empty, are refused when empty.
- **Code against the brief:** identity place, covers, destinations, refusals, members that are not sent, order of ids in the answer. No CTA id was invented; the open question stands in the note, the fixtures, `docs/HUMAN_TODO.md` and first under `For the chain session:`.
- **Tests:** the member table is typed by `keyof CreateAdInput`; statuses and switches are read from built bodies; no test is empty or weakened. No file under "Do not change" was touched, and no frozen contract file.
- Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Still open (not a fault of this step)

- With a linked TikTok account the guides require `call_to_action_id`, so TikTok may refuse or ignore what `createAd` sends. This needs the decision the builder's report asks for before the first real ad.

## Commands, after the last change

- `pnpm exec biome check --write packages/ads-wire-tiktok`: no fixes needed. `pnpm --filter @erp/ads-wire-tiktok typecheck`: exit 0.
- `pnpm test packages/ads-wire-tiktok`: 32 files, 1,343 tests passed.
- Checks 1 to 5 of the plan (contract hash, package tests, fixtures, behaviour, report headings): exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again, as the brief says; the builder's run (exit 0) is older than these changes. TADTS15 runs it on the final code.
