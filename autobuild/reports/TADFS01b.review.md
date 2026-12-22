# Review of TADFS01b

Changed: `docs/research/advertising-wire-meta.md`, the part `Plan changes needed:` of `autobuild/reports/TADFS01b.md` (the
brief tells the reviewer to bring it up to date), and two lines at the end of `docs/DECISIONS.md`. No code and no frozen
contract file. The range also holds a merge of `main`; I reviewed only the step's own commit, 9a319de8.

**`pnpm verify` did not pass on this machine** (one run, exit 1). See "Checks".

## Problems found and corrected

1. **Serious, money: a contradiction about what a bid counts was left out.** The reference of the ad set says that with
   `IMPRESSIONS` as billing event, which we always send, `bid_amount` is "per 1,000 occurrences". The same field also says
   "for a result". The document named neither. Meta's guide on exactly our case (`IMPRESSIONS` with `LINK_CLICKS`) calls the amount
   the value of one goal. Recorded at createAdGroup and setBid: the amount for one click goes out unchanged. **This is a
   choice, not proven**; the live check decides. Page added: `.tmp/meta-pages/ocpm.txt`.
2. **Medium: "No page says it" was wrong** for the single space as description. Meta's page on ads with several texts
   says to use a single space for a blank description. For `link_data` and `video_data`, which we use, it stays unproven.
   The line in the builder's `Not confirmed:` ("on no page") is outdated too; I left it, because the brief only opens
   `Plan changes needed:` to me.
3. **Medium: music has a switch of its own.** The document said that never sending `asset_feed_spec.audios` is enough.
   Meta's guide says one opts out by sending it empty. Recorded, and not sent: the exact form is on no page and a wrong one
   could make every ad fail. Whether music is ever added by itself is a point for the live check.
4. **Medium: `/{business}/ads_dataset` is not open to us as it stands.** Its page requires that Meta puts the app on an allowlist.
   The document and the plan changes named the path without that.
5. **Medium: a repeat with the same key can hide an object that exists.** If the first request failed with an error that is not
   transient but did make the object, the repeat gives the same error. Added; looking for the marker stays necessary.
6. **Small:** 3936 (asked already) was given as an error of `/{business}/owned_pages`; Meta's pages have it only for ad accounts.
   Meta's own examples write `image_template`, its table `image_templates`; noted.

`Plan changes needed:` has a new entry for points 1 (TADFS03c, 03d, 06, 08, 12) and additions for points 2 to 6 and for TADFS16.

## What I compared

- **Opened again on Meta's site:** ad account, campaign, ad set (both references), budgets, repeats (`idempotent-requests`),
  optimized CPM, cost per action. The sentences that carry the money rules stand there as recorded: cap in whole units when written,
  0 as no cap, `UNFOUND`, the default bid strategy, `adset_bid_amounts`, the defaults for payor and beneficiary.
- **Compared with the pages the builder saved:** the pages of all 16 operations; bid strategies, special categories,
  call ads, lead ads, the European places (34 codes), the results pages, the host for videos, both rate limits used here.
- **Counted:** every name in Meta's reference of switches is in one of the three groups (25, 19 and 10 names).
- **Not opened again:** the two help pages on setting and changing the cap. A plain download gives no text, so "a changed cap goes on
  counting" and "not below what is spent" rest on the builder's saved copies. They hold those sentences.
- Every page file named in the document exists.

## Still open and worth knowing

- How `amount_spent` counts after the **first** cap of an account, and the smallest cap: found on no page. The document says so.

## Checks

- `tadf-checks.mjs research a`, `research b`, `scope TADFS01b`, `report TADFS01b`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0, run after the last edit.
- `pnpm verify`: exit 1 after 1,680 s, at `pnpm test`; 2 of 50,671 tests failed, and one suite's setup. After it I only reworded three
  sentences in the documents.
  - `packages/server-admin/test/fleet/alert-rules.test.ts`: "credits_pending" and "rulesPart", the expected alert `credits_pending`
    was missing. Passes alone (12 of 12).
  - `tools/kpi/test/kpi.test.ts`: "runSuite", setup over its limit of 10 s. Passes alone (22 of 22).
- This step changes documents only, and neither test reads them, so I take both for faults of the full run (load, or tests that share
  the database). I did not prove that on the start commit, and I changed neither test.
