# Review of TADFS01a

Changed: `docs/research/advertising-wire-meta.md`, and the part `Plan changes needed:` of `autobuild/reports/TADFS01a.md`
(the brief tells the reviewer to correct it). No code and no frozen contract file.

**`pnpm verify` did not pass on this machine** (two runs, exit 1 both times). See "Checks".

## Problems found and corrected

1. **Serious: a cause of 100/33 that no longer exists.** The document said that code 100 with "does not exist, cannot be
   loaded due to missing permissions" comes when our business is not verified as Tech Provider. The page it cites says
   at its top that Access Verification is no longer required and that the rest is kept for reference. Meta's post of
   9 October 2026 says the calls are no longer refused for it. Corrected, with the post as source. The conclusion
   stays: 100/33 never proves absence. The same sentence under `Not confirmed:` in the builder's report is outdated too;
   I left it, because the brief only opens `Plan changes needed:` to me.
2. **Serious: the answer on payment codes was wrong.** It said that no page of the Marketing API has one. The reference of
   the ad account lists 23007 for creating an account (credit card cannot be the main payment method). It is now the one
   code of class `billing`. 2300058 (prepaid balance used up) is named beside 2300011 as belonging to another interface.
3. **Serious: gaps in the error table**, which TADFS04a tests row by row.
   - Missing: 17 without a subcode, 613/1996, 190 without a subcode, and 4, 17, 613, 1 and 2 with a subcode not listed.
   - Missing although listed on the pages of our operations: 457 `auth`, 500 `policy`, 3902 `transient`, 300 `unknown`,
     and 194, 2607, 2641, 2695 `invalid`.
   - Missing: 3858152, 3858634, 3858636 (payer or beneficiary).
   - 80007 and 80010 to 80013 are on no page; they are now marked as `rate` by the spec only.
   - The spec's rule for every other code with status 4xx had no row.
4. **Medium: `creative.link_url` was asked for as if it were the ad's link.** The page says it names a tab of the Page.
   Removed. Where ads with several texts keep their links (`asset_feed_spec`) is noted.
5. **Medium: `WITH_ISSUES` is also inherited from the campaign.** The page names it with paused, archived and deleted; the
   document left it out. An ad would have been reported as limited for its campaign's trouble.
6. **Medium: the unit of a budget when read was stated as fact.** The reference only says "in your account currency"; the
   smallest unit is stated for the amounts one sets. The page is now named and the reading side is a point for the live check.
7. **Small:** the rate code 80000 was missing at readFigures; three states that only the page on states names are recorded.

`Plan changes needed:` follows points 2 to 6 (TADFS03b, 04a, 05, 16).

## What I compared

- Opened again and compared: figures (reference, best practices, error codes, action types), error reference, error
  handling, both rate limit pages, ad account with `spend_cap`, campaign, ad set, states of objects, currencies.
  `spend_cap` in cents when read and whole units when written, minutes and seconds of the two headers, windows and the
  37 months are right.
- Compared with the saved pages: listAccounts, listIdentities, listObjects, findByMarker, findTargets, videoState,
  listLeadForms, listLeads, getLead, listConversions, findAccounts, identityState and the lead notification.
- Counted from the pages: 66 currencies, eleven with offset 1; 480 zones numbered 0 to 479, 433 of them places; every zone
  number the document names; the nine old names this machine lacks.
- Every page file named in the document exists.

## Checks

- `tadf-checks.mjs research a`, `scope TADFS01a` and `report TADFS01a`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `pnpm verify`, run 1: exit 1 after 1,798 s. 11 tests failed: 2 in `packages/server/test/isolation/print.test.ts`, 9 in
  `packages/server/test/limits/import-start.test.ts`. Each file passes when run alone.
- `pnpm verify`, run 2: exit 1 after 1,738 s. 1 of 50,483 tests failed: `print.test.ts`, "T10A case 8: tenant job
  print.render", over its limit of 5 s, as in run 1. `import-start.test.ts` passed.
- `print.test.ts` alone: passed three times out of three.
- This step changes documents only, and no code or test reads this one, so I take the failure to be load on this machine. I did
  not prove that on the start commit, and I changed neither test. Whoever owns `print.test.ts` should look at case 8.
