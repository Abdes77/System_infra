# TINB4S05 · Assessment rules: the ported `assess/*` and `contract.ts`

**If you review this step: do not open `autobuild/reports/TINB4S05.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

## Outcome

Pure code turns a lead's facts and the tenant's qualification settings into an assessment, with
no model and no database, the same input always giving the same output (`autobuild/SPEC.md`
QINB.67; decided by default: facts the customer did not state are not guessed, and the rules use
only facts with a quote from the conversation):

- `packages/server/src/inbox/leads/contract.ts`, from the source's `packages/core/src/contracts/lead.ts`:
  `LEAD_FACT_KEYS` (`name`, `phone`, `email`, `address`, `service`, `urgency`, `budget`), the zod
  `LeadFact` (`key`, `value`, `confidence` 0 to 1, `quote` string or null, every string bounded),
  `LeadAssessment` (`facts`, `score` 0 to 100, `qualified`, `status`: `qualified`, `not_a_fit` or
  null for "leave as it is", `reasons` and `missing` as lists of short texts, `disqualifyCode`, the
  service-area verdict). The source's routing decision, report sections, snapshot and system
  fields are not ported (routing and reports are out of scope).
- `packages/server/src/inbox/leads/assess/` from the source's `packages/leads/src/assess/`:
  - `assess.ts` (`assessLead({ facts, settings, notAFit? })`, `notAFit` the category of TINB3's
    `mark_not_a_fit`, disqualifying as the source's `notAFitRule`), `criteria.ts` (`evaluateCriteria`): the
    criteria the spec's facts carry (service offered or not, urgency, budget against
    `budgetFloor`, the service area from `address`, contact details), the weights and the
    qualifying score of `InboxLeadSettings` (TINB4S02) in place of the source's
    `values["qualification.*"]` and `values["scoring.*"]`; a fact without a quote, or below the
    source's minimum confidence, counts as missing; `qualified` only when every required fact is
    known, the score reaches `qualifyingScore` and no finding disqualifies; `status` `qualified`
    then, `not_a_fit` for a disqualifying finding, else null.
  - `merge.ts` (`mergeFields`): unchanged rule (the newest statement wins, a guess never replaces a
    firm answer, "would not say" never erases one), on `LeadFact`.
  - `service-area.ts` (`checkServiceArea(address, settings)`): postal codes, states and places as
    the source, the state names from `US_STATES` of `leads/settings.ts` (TINB4S02: main's US country
    pack), not the source's `STATE_NAMES`; a radius answers `unverified` (no geography in the product, as the source). The ZIP
    code is read with `zipCodeOf` of `@erp/scheduling` (`packages/scheduling/src/rules.ts`); if a
    ported case needs the source's house-number rule (`zipIn`), add that rule to `zipCodeOf` there
    (with a case in its own test) instead of a second ZIP reader.
  - Budget: a `budget` fact is `{ amountMinor, currency }`, an integer in minor units (no float
    anywhere); its currency must be that of `budgetFloor`, else the settings' `currency`; a budget
    in any other currency is dropped (counts as missing). Cases in `rules.test.ts`.
  - `text.ts`: only what main lacks (`words`, `mentions`); the source's `plain` is `dataShort`;
    `listOf`, the data quoting and
    `amountText` (the source's `usd`, in minor units with a currency) come from
    `packages/server/src/inbox/ai/prompt/text.ts`, currency checks from `@erp/money`; the source's
    `usd`, `asData`, `listOf` and `optionLabel` are not ported.
- The texts the rules write into the lead (`reasons`, `missing`) are built-in text: catalog keys
  under `lead.assess` in `packages/server/src/inbox/locales/en.json`, read with `inboxText`, with
  only option labels and amounts as values (no customer text).
- Ported tests, vitest of this repository: `packages/server/test/inbox/leads/leads.test.ts` (from
  `packages/leads/src/assess/leads.test.ts`) and `rules.test.ts` (from `rules.test.ts`). Every case
  whose subject the spec keeps passes with its expectation unchanged but for renamed keys and the
  settings mapping; cases of left-out subjects (decision role, property type, custom criteria,
  photos, emergency escalation, routing outcomes, the written report) are left out, each group
  named in one `- TINB4S05:` line of `docs/DECISIONS.md`.

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.67, "Decisions taken by default"
- `packages/server/src/inbox/leads/settings.ts`, `binding.ts` (TINB4S02)
- `packages/server/src/inbox/ai/prompt/text.ts`; `packages/scheduling/src/rules.ts` lines 85-100; `packages/server/src/inbox/text.ts`
- Source: `packages/leads/src/assess/{assess,criteria,merge,service-area,text}.ts`, `leads.test.ts`, `rules.test.ts`; `packages/core/src/contracts/lead.ts`

## Owns

- `packages/server/src/inbox/leads/contract.ts`, `packages/server/src/inbox/leads/assess/**` (new)
- `packages/server/test/inbox/leads/leads.test.ts`, `rules.test.ts` (new)
- `packages/server/src/inbox/locales/en.json` (keys under `lead.assess`); `packages/scheduling/src/rules.ts` and its test (only the ZIP rule, if needed)
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end)

## Do not change

- The tests of TINB4S01 and TINB4S02 (`settings.test.ts` keeps passing: a key the rules need and
  the schema lacks is added there with a default, never a test loosened); every frozen file; `e2e/**`.

## Interfaces

**From TINB4S02 (read its report, "Deviations", before the code):** the settings schema also has `serviceArea.excludedPostalCodes` and `services.notOffered`; `phone_or_email` can be chosen as a required fact but is not a default (the source has no such criterion). Its builder says ported cases with the timeline `later` need `urgency.acceptable: []` in their settings to keep the source's score: check that against the source, and change only the case's settings, never the expected score.

- Consumes `InboxLeadSettings` and `US_STATES` (TINB4S02).
- Provides `LEAD_FACT_KEYS`, `LeadFact`, `LeadAssessment`, `assessLead`, `mergeFields`,
  `checkServiceArea` to TINB4S06 (the facts) and TINB4S07a, S07b (the write, the job).

## Reuse and port (builder rules 14 and 15)

- Port only what main lacks; source, read-only: `/tmp/claude-0/s/147739543740/scratchpad/cs-src`
  at commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`; if gone, `gh api
  'repos/Abdes77/customer-support/contents/<path>?ref=5e75fe36b576617e6b0c1c77781239d5c18196c1' --jq .content | base64 -d`.
  Every ported file names its source in its header; every ported file and test gets a `THIRD_PARTY.md` row (file, `https://github.com/Abdes77/customer-support`
  branch `claude/autobuild` and path, that commit, licence "owner's own code", changes). Rename
  `contact` to `customer` (`pnpm check:no-crm-code`).
- The state list is TINB4S02's `US_STATES` (its DECISIONS line covers it).
- Lines at the end of `docs/DECISIONS.md`: `- TINB4 (18 December 2026), TINB4S05: reuse existing
  inbox/ai/prompt/text.ts (listOf, dataShort, data quoting, amountText) instead of port of the
  source's assess/text.ts listOf, plain, asData and usd: ...` and `- TINB4 (18 December 2026), TINB4S05:
  reuse existing zipCodeOf of @erp/scheduling instead of port of the source's zipIn: ...`.
- Rule 14: the state list is on main, postal codes are the tenant's own setting; search nothing else. The
  reviewer treats any duplicate of main's code as a MUST.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line)
- in that run `leads.test.ts` and `rules.test.ts` pass, and `settings.test.ts` still does; the report lists the source's cases kept and left out, by group, with counts
- the same facts and settings give the same assessment (a case runs `assessLead` twice and on shuffled facts)
- the two new test files take at most 20 s together inside that run
- `pnpm check:no-crm-code` passes; `grep -n "contact" packages/server/src/inbox/leads/contract.ts packages/server/src/inbox/leads/assess/*.ts | grep -v '^[^:]*:[0-9]*: *//'` prints nothing (code, not comments)

## Out of scope

- The model and the facts it finds (TINB4S06); writing the lead (TINB4S07a); no screen (rule 16).

## For the reviewer

**The scores (added by the orchestrator, 23 December):** the source weighs facts this product does not have (35 of its 95 points) and score adjustments, so its numbers cannot be kept as they are, and the builder computed new expectations. Tests whose numbers come from the code's own author prove little, so check them against the source itself, not by reading alone:

1. In the scratchpad clone (`TINB4-common.md`; run it there, outside this repository), call the source's own `assessLead` with every left-out criterion weighted 0, no adjustments and the same settings otherwise, on every case of `leads.test.ts` and `rules.test.ts` that has a score. Its score must equal the expectation here. Then do the same on at least 200 generated leads and settings (seeded; every fact present, missing, guessed, declined; the budget below, at and above the minimum; each action; service offered or not; area inside, outside, unverified).
2. A difference is a fault in our code or in our expectation, unless the brief asks for it. List each allowed difference in your report with its reason, and repair the others.
3. For the status, compare against the brief's three conditions (`qualified`, `not_a_fit`, null), and list where that differs from the source's outcome.

Write the numbers in the report: cases compared, equal, different and why. Nothing of the source is copied into this repository for it.

Check the cuts against the source case by case (no kept case with a changed expectation without a
reason in the report), that no fact without a quote counts, and that nothing duplicates main's
text, amount, ZIP or state data (a MUST).
