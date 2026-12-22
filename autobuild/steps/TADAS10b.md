# TADAS10b · Texts

- Mark: after TADK, TADS and TADW. It does not start before TADK, TADS, TADW are in `origin/main` and `main` is merged in here.
  Read "TADA: names that differ from the specs" in docs/DECISIONS.md first; the merged code wins over this brief. Run
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw` before anything else: when it fails, change nothing and report
  `STATUS: BLOCKED` with its answer.
- Requirements: Q41.1419, Q41.1423. Print them in full: `node autobuild/steps/tada-checks.mjs req Q41.1419 Q41.1423`
- Independent of (may be built beside; contract file, section 7): TADAS09c, TADAS09b, TADAS07a.

## Outcome

For each ad group the texts are written and checked by the ad-text task, and every outcome of it has one clear consequence.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- packages/server/src/ai/ads-text/{index,types,input}.ts (what is cut, what is thrown)
- packages/server/src/advertising/planner/{ask,brief}.ts

## Owns

- packages/server/src/advertising/planner/texts.ts
- packages/server/test/advertising/planner/texts.test.ts

## Do not change

- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- `textInputFor({ account, platform, kind, language, brief, campaign, group, earlier? }): AdsTextInput`, pure;
  `writeGroupTexts(db, actor, input, { counted }): Promise<{ kind: 'texts'; texts: AdText[] } | { kind: 'left_out'; why } | {
  kind: 'ai_off' } | { kind: 'allowance' }>`; it makes one call of `writeAdTexts` and none other. `ModelUnavailableError` goes
  through to the job.
- `counted` is asked before the call, as in TADAS08.
- Variants, `facts`, `keywords` and `earlier` as Q41.1419; `earlier` is filled only by TADAS12b.
- No text is changed afterwards: what `writeAdTexts` gave is what the plan holds.
- A slice of the job calls this once: up to 17 seconds.

## Done when

- `texts.test.ts`: the input for each platform and kind; one row per outcome; the provider's failure is thrown; one call per
  group; the count is asked first
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/texts.test.ts packages/server/test/advertising/planner/imports.test.ts`,
  `node autobuild/steps/tada-checks.mjs needs tadk tads tadw`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS10b` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- When it is called and what is stored (TADAS10d).

## Review

By an agent that did not see the work, on Opus at high effort. Follow one line of text from the model to the plan: is there any
place where it could be another? A reviewer does not run the full `pnpm verify`.
