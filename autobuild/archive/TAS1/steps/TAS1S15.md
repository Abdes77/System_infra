# TAS1S15 · after TAS8: documents

Covers Q46.41. Build: sonnet, medium. Needs: TAS1S14.

**Precondition: TAS8 is merged into this branch (its reviewed head is cac16ad20). If it is not, report STATUS: BLOCKED at once and change nothing.**
Test: `cd packages/server/src/assistant && ls decide.ts run.ts card.ts permit-forms.ts && grep -q takeCovered index.ts`. Where the merged code differs from what is said here, the code is right: follow it and name it under `Deviations:`.

## Outcome

Somebody who has read none of the plan can use, extend, run and judge the assistant. Short sentences, English, only added lines in shared documents. Write what the code does, not what a brief said; name a file for each claim.

- **`docs/ARCHITECTURE.md`**, new section `## The assistant (track TAS1)`: a turn and its states; one call, its clock and its lease; going on; proposals and the one path that saves; permit, "yes" and the stop; what is stored and for how long.
- **`docs/HOWTO.md`**: `## Give the assistant a tool` (`registerAssistantTools`: name, input, feature, `kind`, grounds; a missing `grounds` withholds the answer later; a tool never saves; which tests to add) and `## Read an evaluation report` (KAS4, KAS5, KAS11, KAS16, "not live", what decides about `assistant.autosave`). One paragraph for the screens (TAS7): `loadAssistantRunner`, `lastSeq` is the last answer on the screen, `cardHash` goes back with a press, an answer that is withheld or in a closed conversation can still hold bare parts that say what was saved, text and marks from one `snapshot`, `heard(seq)` when the server's sentence was played to its end. **What is saved without asking**, for users and screens: one plain order typed as the whole message, with one value; five examples from `permit-forms.ts` in each of its four languages, and in one line each what is asked instead: a second sentence, "thanks" or a question, two values or two records, anything pasted, free text or a new name without quotation marks, amounts and dates in a form the reader refuses (try them, do not guess). For the rules point to TAS8's section "Let the assistant read a sentence as an order"; do not write them a second time. Give the two counts TAS1S12b measured, apart: orders saved, and requests in free wording that were asked (KAS11, target missed, and why).
  "Add a proposal kind" there: its recipe puts `add constraint ... not valid` and `validate constraint` into one file, which holds the lock through the scan; correct it to two files as migrations 4611 and 4613 do, and add `action` to its list of kinds (found by the review of TAS1S01b).
- **`docs/THREAT_MODEL.md`**: rows for the turn, the permit, the switch and the job, each with a test as proof (the form `findings.mjs --schema` checks). And what is accepted: the browser's `typed` marks protect the user from other people's text in their own message; they are **no authorisation**: a signed-in user who forges them can do nothing they could not do directly, only the audit word "switch" is then untrue. A keyboard that inserts its clipboard as typed text of up to 30 characters passes as typed. The model that answers the permit's request cannot widen an order: TAS8's reader must read the same in the sentence itself. What is left: letters of another alphabet that look the same in two names. The mark that a sentence was heard (`spoken.heardSeq`) is of the same kind.
- **`docs/RUNBOOK.md`**, new section `## The assistant`: costs run up (where to read `ai_tokens.assistant`, the limits of a day and a month, `ask_always` and `off` and how fast they act); **what `off` does not stop**: the old chat (`ai.ask`, `ai.converse`, and the proposals of the chat), whose stop is the key `ai.chat`; the provider is down (turns stay `working`, the user goes on later); turns stuck in `working`; `assistant.autosave` is switched on for nobody but the test tenant until a live report has KAS4, KAS11 and KAS16 at their targets, and KAS11 cannot reach its target with the closed forms of today, so this is its owner's decision (`46.TAS1-2`); before limits are enforced (`LIMITS_ENFORCE=1`) item 12.T06C-3 must be settled, because thinking turns count as requests in flight.
- **`docs/HUMAN_TODO.md`**: one line with the item `46.TAS1-3`: the monthly allowance `ai.tokens_month` is priced before the key goes into a plan. `46.TAS1-1` (the message form of going on, checked live) and `46.TAS1-2` (the live evaluation) are there from S03b and S12b: make them right if the code has moved on.
- **The KPI table of the track**, in your report, one line each from the first character: `KPI: <id> <reading>, target <target>, <met|not met|not live>` for KAS3, KAS4, KAS6, KAS7, KAS8, KAS10, KAS16, K1, K2, K4, and K3, K5, K6, K7 beside the numbers of `Before (branch start):` in `autobuild/archive/TAS1/reports/TAS1S14.md`. The numbers come from the rows of `docs/KPI_LOG.md` that acceptance wrote and from its gate log below `autobuild/logs/`; copy, never estimate. KAS5, KAS11 and the live parts: `not live`. A reading of the list above that missed its target or is worse than before is `STATUS: BLOCKED`; KAS11 is known to miss (TAS1S12b) and blocks nothing: beside its `not live` write how many of the 40 are asked on the stand-in.
- One DECISIONS line: this step's review ran on Opus at high (COORDINATION section 13), where the spec's table says Sonnet.
- **`docs/plan/COSTS.md`** may not be edited by a step (`docs/plan/**` belongs to the owner's plan). Put the figures into the RUNBOOK section, and the finished text into the report under the line `For the track session: docs/plan/COSTS.md`; the session adds it. The figures of the design, calculated from `ai/prices.ts` and not measured: a question of 3 steps about US$ 0.07, the first of a conversation 0.045 more, a conversation of five about 0.40, a permit about 0.005; the model's own thinking may add half; 10 questions on 21 days about US$ 15 a user and month. Work them out again with the prices in the code and say so where they differ.
- `docs/BUILD_REPORT.md` and the map `docs/README.md`: as the last tracks did.
- **The key `assistant.autosave`** (order of chain F's chain session): in `docs/DECISIONS.md` and in the release notes of the key (where the repository keeps them; look how other keys do it): it goes to no account before TAS1 is in `main`, and stays off outside the test tenant while KAS11 is missed.

## Read

- `packages/server/src/assistant/turns/**`; of the reports only `Deviations:` and `Names:` (`grep -A20`), and those of S10a, S10b, S12b and S14 whole; `docs/DECISIONS.md` under `## Final build, track TAS1`; how track TAS9's sections in the same documents look

## Owns

- The documents named; `autobuild/archive/TAS1/reports/TAS1S15.md`

## Do not change

- Code, `docs/design/**`, `docs/plan/**`, `docs/REQUIREMENTS.md`, `CLAUDE.md`.

## Commands

`node tools/checks/findings.mjs --schema`, `--report`, then `node tools/verify.mjs --only check`. No full `pnpm verify`: no code changes here.

## Done when

- Each section above is there; every name of a function, file, limit and code in it exists (searched for one by one)
- The rows of the threat model name tests that exist; `node tools/verify.mjs --only check` passes
- The report has the text for `docs/plan/COSTS.md` and a `KPI:` line with a number for each id above

## For the reviewer

You did not see the work. Take every sentence that states a number, a name or a behaviour and find it in the code. Correct what is wrong; do not soften it. If you change a file, run the commands of this step again; not the full `pnpm verify`.
This replaces reviewer rule 4 and the line of your prompt about keeping `pnpm verify` passing: no code changes here, and acceptance (TAS1S14) had its full run.

## Out of scope

Screens’ help texts (TAS7), prices of plans.

## Rules for this step

- **Rule 14 and 15:** nothing is built here. Copy nothing from Twenty, NocoBase, ERPNext, Odoo, Budibase, ToolJet, Plane, Midday, IDURAR, Directus, HyperFormula, Teable, Baserow, Dub, Medusa or n8n; allowed: MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL. A copied file gets a row in `THIRD_PARTY.md`.
- Tenant data only through `getTenantDb`; writes only through `commitChange` (at least one event); records only through the caller's store; ids from `newId()`; no model call inside a transaction; no `eval`.
- No screens (TAS7 builds them). Never raise a limit, skip or loosen a test or a check. No text of a user, a record or a model in a log, an error text or an audit row.
- Nobody can be asked. An open point takes the simplest safe reading (in doubt: ask the user, do not save) and one line `- TAS1S15: ...` in `docs/DECISIONS.md` under `## Final build, track TAS1` (add the heading at the end of the file when it is missing). Write at least one, for the choice that mattered most.
- Marks like (S3) or (P7) name points of `autobuild/reviews/TAS1-security-reading.md` and `TAS1-turn-protocol.md`: background only, the brief says what to do. Stop every server and program you started.
