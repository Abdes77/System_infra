# TADSS02c · Lengths of texts and addresses in @erp/ads

- Mark: needs TADK. It changes `packages/ads` alone, and there only the files under "Owns" (contract sections 3 and 16).
- Requirements: Q41.1197. Print it in full: `node autobuild/steps/tads-checks.mjs req Q41.1197`

## Outcome

A plan that passes `checkPlan` is not refused later for a text length or an address that the platform or its wire does not take.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/ads/src/capabilities.ts (`texts` of meta and linkedin), src/plan-rules.ts lines 80 to 130 (`checkUrl`)
- packages/ads/test/plan-rules.test.ts lines 780 to 880 and 1345 to 1440; packages/ads-text/src/lengths.ts, src/rules/length.*.json
- packages/ads-wire-meta/src/{media,request}.ts (`webLink`, `hasHalfCharacter`); autobuild/FINDINGS.md, TADK-F4 and TADK-F5

## Owns

- packages/ads/src/capabilities.ts (two numbers and their sources), src/plan-rules.ts (`checkUrl`), test/plan-rules.test.ts, test/capabilities.test.ts

## Do not change

- Every other line of `packages/ads`: no spending rule, no guard. `packages/ads-text`, every wire.
- packages/server and docs/ (contract section 16).
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **Settled on the platforms' own pages, read on 25 December 2026** (each goes into `sources` or a comment with page and date):
  - Meta `feed` `primaryTexts`: 2,200 becomes **1,024**. "Body text: maximum length of 1024 characters."
    (developers.facebook.com/docs/marketing-api/ad-creative/asset-feed-spec/options). No page says 2,200.
  - LinkedIn `feed` `businessName`: 25 becomes **100**. 25 is the "Company name" of a Spotlight ad (linkedin.com/help/lms/answer/a425222), a format
    we do not make; the single image ad has no name field (business.linkedin.com/advertise/ads/sponsored-content/single-image-ads/specs); the name
    shown is the Page's, "100-character limit" (linkedin.com/help/linkedin/answer/a566295).
  - The other three are **second** rules of one field and stay in `@erp/ads-text` alone, because `CAPABILITIES.texts` has one rule for each field:
    Performance Max, one headline of at most 15 (support.google.com/google-ads/answer/17091269) and one description of at most 60
    (developers.google.com/google-ads/api/performance-max/common-errors, `SHORT_DESCRIPTION_REQUIRED`); Demand Gen, one headline of at most 30
    (support.google.com/google-ads/answer/17091672). `savePlan` runs both checks (TADSS18a), so nothing is lost.
- The test of Q41.1197 over both packages, `text-lengths.test.ts`, lives in `packages/server`, which does not depend on `@erp/ads` before TADSS07b: that step writes it. Here a script in `.tmp/` compares the two packages once; its result stands in the report.
- **`checkUrl`, stricter by one line** (TADK-F4, F5): the scheme is `https` in small letters, and an address with half a character (`\p{Cs}`)
  is refused, both with the problem `url` at the address's path. The case "the domain itself, in capitals" (`HTTPS://EXAMPLE.com`) moves from the
  accepted to the refused addresses, and `https://EXAMPLE.com` becomes the accepted one: stricter, never looser, the `Decision line:` of the report says so.
  The wires stay as they are.
- `docs/design/part-41.md` 14.7 still says 2,200 and 25: a line for the chain session in the report, the file is not edited.
- **A prepared patch**: `autobuild/reports/TADSS02c.prepared.patch`, with notes in `TADSS02c.prepared.md` (written and tried on 25 December 2026 on 8f788b0cd: 49 cases red first, then 4,492 tests of packages/ads and 1,705 of packages/ads-text). Read it, keep what is right, prove everything anew: it is no proof. Delete the patch file when it is applied.

## Done when

- Meta 1,024 accepted, 1,025 refused; LinkedIn 100 and 101; counted as `@erp/ads-text` counts for plain letters
- each address member (`finalUrl`, `privacyUrl`, `thankYouUrl`) with `HTTPS://`, `Https://`, a cut emoji in path, query and fragment: `url` (that what passes is taken by Meta's `webLink` is
  tested in TADSS07b)
- `pnpm test packages/ads` passes; **KAD1 is still green**: `node autobuild/steps/tads-checks.mjs proof KAD1` (its 100,000 histories, unchanged)
- `node autobuild/steps/tads-checks.mjs tests packages/ads/test/plan-rules.test.ts packages/ads/test/capabilities.test.ts` passes
- **alone on `main`** (contract section 16): `node autobuild/steps/tads-checks.mjs only TADSS02c`; `Landing alone:` in the report
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS02c` exit 0; last, **builder only**,
  `node autobuild/steps/tads-checks.mjs save TADSS02c` (contract section 1); the report has `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `Landing alone:`, `Decision line:`

## Out of scope

- How each side counts an emoji (docs/DECISIONS.md, TADK and TADW); saving a plan (TADSS18a).

## Review

By an agent that did not see the work, on Opus at high effort. Open the pages named above and read the numbers yourself; then look for a
line of `packages/ads/src` that changed and is not one of the three. A reviewer does not run the full `pnpm verify` (contract section 1).
