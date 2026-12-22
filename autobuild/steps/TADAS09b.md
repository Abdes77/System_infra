# TADAS09b · Media, lead forms and texts

- Mark: after TADK, TADS and TADW (contract file, section 2: `needs` first).
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1417 Q41.1418 Q41.1419 Q41.1422`

## Outcome

Code knows which pictures and videos a plan may use and which campaign kinds they allow, when a lead form may be planned, and
has the texts of an ad group written and checked.

## Read

- autobuild/steps/TADA-contract.md
- packages/server/src/advertising/planner/{state,pictures,brief,ask}.ts; packages/ads/src/capabilities.ts (`media`,
  `leadForms`); packages/ads/src/model.ts (`PlanMedia`, `PlanLeadForm`)
- packages/server/src/ai/ads-text/{index,types,input}.ts (what is cut, what is thrown)
- the catalog of TADS's texts, by the path TADAS01 names (its report, `Answers:`)

## Owns

- packages/server/src/advertising/planner/media.ts, packages/server/src/advertising/planner/forms.ts,
  packages/server/src/advertising/planner/texts.ts, their texts in that catalog
- packages/server/test/advertising/planner/media.test.ts, packages/server/test/advertising/planner/forms.test.ts,
  packages/server/test/advertising/planner/texts.test.ts

## Do not change

- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- `media.ts`: `mediaOf(db, state): Promise<PlannerMedia>` (`photos`, `logos`, `videos`, `covers` as `PlanMedia[]`), only files
  staff named, each looked up again; one that is gone or not clean any more is left out and noted. Pure: `hasPhotos`, `hasVideo`
  (a video **and** its cover), `kindsFor({ platform, media, countedResult, fullDailyMinor, smallestDailyMinor })` by Q41.1417
  (`kinds`); the two amounts are plain inputs, nothing here reads a budget.
- **No code takes a file by itself**: a test plants a photo on a record and finds it nowhere.
- `forms.ts`: `formFor({ goal, platform, account, brief, pages, runRoleId, language, usedKeys }): PlanLeadForm | null` by
  Q41.1418, pure; `formsNow(…): AdsPlatform[]` for TADAS06. TikTok never. Without `run_role_id`: none (one DECISIONS line: that
  column is how TADI's absence shows). Headline and description from the catalog in the plan's language, neutral.
- `texts.ts`: `textInputFor({ account, platform, kind, language, brief, campaign, group, earlier? }): AdsTextInput`, pure;
  `writeGroupTexts(db, actor, input, { counted }): Promise<{ kind: 'texts'; texts: AdText[] } | { kind: 'left_out'; why } | {
  kind: 'ai_off' } | { kind: 'allowance' }>`; it makes one call of `writeAdTexts` (up to 17 seconds: a slice of its own) after
  `counted`. `ModelUnavailableError` goes through to the job.
- Variants, `facts`, `keywords` and `earlier` as Q41.1419; `earlier` is filled only by TADAS12b. No text is changed afterwards:
  what `writeAdTexts` gave is what the plan holds.

## Done when

- `media.test.ts`: kinds per platform with no file, a photo, photo and logo, a video without and with cover; a file deleted
  since; tenant B's file
- `forms.test.ts`: each condition missing gives null; one form per account; both languages; the address is a page of the tenant
- `texts.test.ts`: the input for each platform and kind; one row per outcome; the provider's failure is thrown; one call per
  group; the count is asked first
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS09b` passes, last of all your `save TADAS09b` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- Placing them in a plan (TADAS09c). When texts are written and stored (TADAS10d). A screen to choose photos.

## Review

By an agent that did not see the work, on Opus at high effort. Is there a way a file nobody named gets into a plan? Follow one
line of text from the model to the plan: is there any place where it could be another?
