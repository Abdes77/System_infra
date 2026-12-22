# TADAS09b · Photos, videos and lead forms

- Mark: after TADK, TADS and TADW. It does not start before TADK, TADS, TADW are in `origin/main` and `main` is merged in here.
  Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins over this brief. Run
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw` before anything else: when it fails, change nothing and report
  `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1418, Q41.1422. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1418 Q41.1422`
- Independent of (may be built beside; contract file, section 7): TADAS07a, TADAS08, TADAS02c.

## Outcome

Code knows which pictures and videos a plan may use, which campaign kinds they allow, and when a lead form may be planned.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- packages/server/src/advertising/planner/{state,pictures,brief}.ts; packages/ads/src/capabilities.ts (`media`, `leadForms`);
  packages/ads/src/model.ts (`PlanMedia`, `PlanLeadForm`)
- packages/server/src/advertising/core/text.ts or the catalog TADS uses for its texts; `run_role_id` in migration 4110

## Owns

- packages/server/src/advertising/planner/media.ts, packages/server/src/advertising/planner/forms.ts, their texts in the catalog
  TADAS01 names
- packages/server/test/advertising/planner/media.test.ts, packages/server/test/advertising/planner/forms.test.ts

## Do not change

- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `media.ts`: `mediaOf(db, state): Promise<PlannerMedia>` (`photos`, `logos`, `videos`, `covers` as `PlanMedia[]`), only files
  staff named, each looked up again; one that is gone or not clean any more is left out and noted. Pure: `hasPhotos`, `hasVideo`
  (a video **and** its cover), `kindsFor({ platform, media, countedResult, fullDailyMinor, smallestDailyMinor })` by Q41.1417
  (`kinds`), the two amounts being plain inputs.
- **No code takes a file by itself**: a test plants a photo on a record and finds it nowhere.
- `forms.ts`: `formFor({ goal, platform, account, brief, pages, runRoleId, language, usedKeys }): PlanLeadForm | null` by
  Q41.1418, pure; `formsNow(…): AdsPlatform[]` for TADAS06. TikTok never. Without `run_role_id`: none (one DECISIONS line: that
  column is how TADI's absence shows).
- Headline and description from the catalog in the plan's language, neutral, and they pass `checkAdText` when it fits the field.

## Done when

- `media.test.ts`: kinds per platform with no file, a photo, photo and logo, a video without and with cover; a file deleted
  since; tenant B's file
- `forms.test.ts`: each condition missing gives null; one form per account; both languages; the address is a page of the tenant
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/media.test.ts packages/server/test/advertising/planner/forms.test.ts
  packages/server/test/advertising/planner/imports.test.ts`, `node autobuild/steps/tada-checks.mjs needs tadk tads tadw`,
  `node autobuild/steps/tada-checks.mjs scope`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS09b` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- Placing media and forms in a plan (TADAS09c). A screen to choose photos.

## Review

By an agent that did not see the work, on Opus at high effort. Is there a way a file nobody named gets into a plan? A reviewer
does not run the full `pnpm verify`.
