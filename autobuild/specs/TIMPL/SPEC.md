# Spec of track TIMPL: offering and using learned profiles

Part 40 (`docs/design/part-40.md`, M11). The detailed design is `docs/design/part-40-changes.md`
("the design" below), L1 to L10 and section 7. This track lets a person offer how an unknown file
was understood, without any value, and gives a published profile to the next workspace with the same
file. Step ids are `TIMPLS01` to `TIMPLS07`. No migration. Branch `claude/final-build-timpl`. Needs
in `main`: TIMPL1, TIMPS (with TIMPS1), TIMPP (with TIMPK, TIMPR). Not TIMPD. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- TIMPL1: `learnedBodySchema`, the four `platform_api` functions, the staff side.
- TIMPS1: `plan.propose` with rules, TIMPP's profiles and the AI; the setting module `intake`;
  staging with `signature` per table. TIMPS: `intake_runs` with the counts of a load.
- `@erp/intake`: `normalizeHeader`, `signatureOf`, the dictionary, the plan's format.
- TIMPD2 may change `checkPlan` in the same file `intake/plan.ts`: this track adds one call in
  `plan.propose` and nothing else there.

## Requirements

- **Q40.675 The setting.** `intake` / `profiles.share`, `off` or `on`, default `off`, only with
  `customize`; its text says in plain words what leaves (names of columns) and what does not.
- **Q40.676 Making the body.** `intake/learned/make.ts`: L2 and L3; every left-out thing of L3 has a
  test; the result passes `learnedBodySchema` or the table is refused with a code.
- **Q40.677 Headers.** Unfamiliar headers of columns that are not in the body are not sent. The three rules of L4 on every column of a table, on the text of the file before
  normalizing and on the stored form; the unfamiliar ones listed.
- **Q40.678 Check and offer.** `intake.profiles.check` shows exactly what is sent; `offer` only for
  the hash that was shown; project's owner only, never in a support session (`actor.staffId`), setting on, load ended with a record written, tables
  that came from no profile and no connected source.
- **Q40.679 The job.** `intake.profiles.send` as section 7: makes the body again, compares the hash,
  asks the setting and the membership again; the event holds ids and the hash; twice is once.
- **Q40.680 List and withdraw.** As section 7 and L9; works with the feature key off and with
  sharing off, so that nobody is kept from withdrawing.
- **Q40.681 Using.** `intake/learned/use.ts` as L8: exact signature; a header found by its
  normalized form; the body read through
  `readLearnedBody` (an invalid one is ignored and logged by id); the workspace's template must be
  the body's; after TIMPP's profiles, before the rules; then `checkPlan`.
- **Q40.682 The lists fit.** Every date format and pair of words that the rules and TIMPP's profiles
  propose is in the fixed lists of TIMPL1, or its table is refused with a code (a test over the fixtures).
- **Q40.683 No value, proven.** L6 points 2 and 3.
- **Q40.684 Feature key.** `intake.profiles`, off, needs `intake.core`: covers `check`, `offer` and
  using.
- **Q40.685 Isolation and permissions.** K1 rows for the four procedures and the job; attack cases
  19, 20, 21, 23, 25, 33 (its procedures), 36 and 38 of section 9; K2 for `customize`.
- **Q40.686 Documents.** The lines of the acceptance step.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIMP54 no value | 2,000 generated imports with planted words: 0 found in body, event, audit, call, platform tables; 40 files without headers: 0 offered | `pnpm test packages/server/test/intake/learned` |
| KIMP56 learned | the second workspace: at least 95 % of the first one's mapped columns, 0 calls to the model | `pnpm test packages/server/test/intake/learned-path.test.ts` |
| K1, K2 | whole | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing: the key and the setting are off and there is no screen.

## Independent review

Step TIMPLS06, by an agent that did not see the work (opus at high; its line in
`autobuild/FABLE_OWED.md`). It examines the TIMPL points of section 9 and tries to get a cell into an
offer. The track carries text from one workspace to others, so it does not merge without the review.

## Frozen clauses changed

None. If one seems needed, stop and report.

## Out of scope

- Offers from a connected source; new fields and options in a profile; an exchange between
  workspaces without staff; `staff.intake.run` (L10: `support.start` does it).
- Any screen (builder rule 16): the line of section 8 marked [TIMPL] goes to
  `autobuild/UI_DEFERRED.md`.

## Decisions taken by default

L1, L2, L4, L6, L8 to L10 of the design, with their reasons there.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPLS01 | What exists, key and setting | build | A report comparing the merged code with the design's names; the feature key; the setting with texts and `pnpm settings:docs`; the test of the lists | sonnet, high | opus, high | Q40.675, Q40.682, Q40.684 |
| TIMPLS02 | Attack cases and planted values first | test | The cases of Q40.685 in `test/isolation/intake-profiles.test.ts`, inputs for procedures and the job, the generator of L6 and the 40 files; they fail | opus, high | opus, high | Q40.683, Q40.685 |
| TIMPLS03 | Making the body | build | `learned/make.ts` | opus, high | opus, high | Q40.676, Q40.677 |
| TIMPLS04 | Check, offer, withdraw | build | `procedures/intake/profiles.ts` and contract, `jobs/intake-profiles.ts` | opus, high | opus, high | Q40.678 to Q40.680 |
| TIMPLS05 | Using | build | `learned/use.ts`, one call in `plan.propose`; `learned-path.test.ts` through the staff procedures | opus, high | opus, high | Q40.681 |
| TIMPLS06 | Harden: independent review | harden | Findings repaired, each with a test; K1, K2 whole | opus, high | opus, high | Q40.675 to Q40.685 |
| TIMPLS07 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; ARCHITECTURE (intake), HUMAN_TODO (the privacy text), DECISIONS, BUILD_REPORT, UI_DEFERRED; the "ready" message (nothing to migrate, no variable) and the deleted-files reading | sonnet, medium | opus, medium | all |

What proves each step, beside the gates below (`T` is `packages/server/test`):

| Step | Command |
| --- | --- |
| S01 | `pnpm check`; the test of the lists |
| S02 | `node tools/verify.mjs --only typecheck`; the cases run and fail, listed in the report |
| S03 | `pnpm test T/intake/learned/make.test.ts`; cases 21 and 38 |
| S04 | `pnpm test T/intake/learned/offer.test.ts`; cases 19, 20, 25, 33 and 36 |
| S05 | the command of KIMP56; case 23 |
| S06 | `pnpm kpi:k1 --gate`; `pnpm kpi:k2 --gate` |
| S07 | the commands in its row |

Order: as numbered; S05 needs only S01 and may run beside S03 and S04. The gates of the build steps are the step's own
checks plus `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and the report
line `Verify: exit 0` (`autobuild/CHAIN_C.md`, difference 8).

## What only this track can prove (added by TIMPL1R1, 24 December 2026)

The four platform functions of TIMPL1 have no caller in product code until this track. They trust their caller in five things, so each needs
a test here, in step S04:

1. **The tenant is the session's own.** The tenant id given to `intake_profile_offer`, `intake_profile_offers_of` and
   `intake_profile_withdraw` comes from the session or the job's own tenant, never from an input.
2. **No offer in a support session.** `actor.staffId` is set: `FORBIDDEN` (L1), before anything is queued.
3. **The header is checked as the file has it.** `headerIssue` gets the text of the file, for every column of the table, before
   `normalizeHeader`; the platform sees only the stored form, in which an e-mail address is three harmless words (L4).
4. **The sharing setting is obeyed**, when the offer is made and again in the job; withdrawing works with it off.
5. **The offer id comes from `newId()`** on the server, never from an input: an id that is taken answers like a new one and stores nothing.

Two answers to handle: `SHELF_BUSY` of a withdrawal means that nothing was changed, so the job sends it again; and
`intake_profiles_by_signature` finds nothing, without an error, when it is asked with more than 20 signatures, so a project with more tables asks
in parts of 20.
