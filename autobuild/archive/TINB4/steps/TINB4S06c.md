# TINB4S06c · Who can approve the work: a fact a business may ask for (repair of KINB10)

**If you review this step: do not open `autobuild/reports/TINB4S06c.md` until you have written down your own findings. Read this brief and the diff first, each with a command of its own.**

Read `autobuild/steps/TINB4-common.md` first.

## Outcome

The review of TINB4S06 measured KINB10 honestly: 33 of 35 (94.3 %), target 95 %. The two misses
(`plumbing.tire_kicker`, `remodeling.tire_kicker`) are businesses that hold a lead back until they know
that the person can approve the work. The source has that rule (`decision_maker`); TINB4S02 and S05 left it
out. This is the one repair plan `autobuild/CHAIN.md` gives a missed target. Port the rule:

- **Fact** `decisionMaker` in `QUALIFICATION_FACTS`: one of the source's roles (`DECISION_ROLE_VALUES`), as
  camelCase or as they are, whichever this folder's other choices do; only with a quote, like every fact. The
  extraction (`leads/fields.ts`) offers and describes it as the source's `lead-fields.ts` does ("the
  customer's relation to the property, which tells whether they can approve the work"). It is never
  guessed from a name, an address or a tone.
- **Settings** (`leads/settings.ts`), from the source's `qualification.decision_maker.*`: a section with the
  accepted roles (the source's default list) and what happens when the customer cannot approve
  (`accept`, `contact_later`, `disqualify`; the source's `ask_for_owner` acts as `contact_later` in its
  rules, so it is `contact_later` here; default `contact_later`); the fact may be chosen in the required
  facts; its weight starts at **0** and it is **not** required by default. `ask_about_others` is not ported.
  **On** means: the fact is required, or its weight is above 0. Off, the role is not offered to the model, not
  read, and gives no reason (`lead-fields.test.ts` expects exactly the seven facts under the defaults).
- **Rule** (`assess/criteria.ts`), as the source's: an accepted role earns the weight; any other role gives
  the finding `not_decision_maker` with the chosen action, except with `accept`: full weight, no finding.
  `contact_later` adds its reason and does not keep a lead from `qualified` (TINB4S05). Required and not
  known: missing, so the lead is not `qualified`. Texts from the catalog (`lead.assess.*`), no customer text.
- **Nothing changes for a business that does not turn it on:** with the defaults every score, status and
  reason is as before. No field of the lead record, no template change, no migration: the role shows in
  the reasons and the missing facts only. `LEAD_ASSESSMENT_KEYS` stays as it is.

## Read

- `packages/server/src/inbox/leads/{settings,contract,fields}.ts`, `leads/assess/{assess,criteria}.ts`
- `packages/server/test/inbox/leads/{kpi.test,labelled,lead-fields.test,rules.test,settings.test}.ts`
- `autobuild/reports/TINB4S06.review.md`; the source: `packages/settings/src/registry/qualification.ts`
  lines 404 to 450, `packages/leads/src/assess/criteria.ts` lines 289 to 315, `packages/ai/src/lead-fields.ts` lines 205 to 217

## Owns

- The five source files above; `packages/server/src/inbox/locales/en.json` (keys under `lead.assess`)
- `packages/server/test/inbox/leads/decision-maker.test.ts` (new); `PROMPT_VERSION` of the extraction is raised (the text changes)
- `settings.test.ts`: only the new keys added to the exact defaults it lists; every other assertion stays
- `labelled.ts`: only what the source's own scenarios say about this rule, for every persona case alike:
  - settings: the criterion's weight as the source's scenario has it (its default **10**, not our 0), and
    required exactly where the source's scenario requires it (ten of the 35: `roofing.out_of_area`, `hvac.renter`,
    `hvac.spam`, `plumbing.tire_kicker`, `pest_control.out_of_area` and the five of remodeling);
  - role and customer line: only where the customer reveals it in the source (`revealed`, `roleWords`, such as
    "we own the house"). **Never in the two tire-kicker cases**: that customer does not reveal it, although
    `truth.role` names it.
  - **No label, route, `isQualified`, other fact or other line changes; no case is added or left out.**
- `THIRD_PARTY.md`, `docs/DECISIONS.md` (lines), `docs/KPI_LOG.md` (its rows)

## Do not change

- `kpi.test.ts` (its count of 35, its labels' origin, its 95 %), `leads.test.ts`, `rules.test.ts`,
  `lead-fields.test.ts`, every other test, every frozen file; the scores of the review of TINB4S05.

## Done when

- `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/kpi.test.ts` passes with n = 35 and at least 95 %, by
  the labels as they were (the gate compares ids, labels and routes with a fixed hash). **Expect 34 of 35
  (97.1 %):** with the source's weight of 10, `remodeling.renter` scores 66 under our 70; the source calls that
  lead qualified at 68. That case stays wrong and is named. 35 of 35 means the weight was left at 0: a fault. If a case still differs, find out why; an honest miss is reported as such
  (`STATUS: BLOCKED` with the numbers), never repaired in the labels.
- `decision-maker.test.ts`: each role with each action; required and unknown, declined, guessed without a quote;
  the defaults give the same assessment as before for every case of `leads.test.ts`; the settings' bounds; the
  extraction keeps a quoted role and drops an unquoted one.
- The comparison of TINB4S05's review once more, in the scratchpad clone: at least 500 generated leads, now with
  the source's decision maker switched on in both, equal scores (known differences: Puerto Rico, budget bands).
- The checks of `autobuild/plan.json` for this step, and the full verify of `TINB4-common.md`.

## Out of scope

- Asking the customer who decides (the reply prompt of TINB3 is unchanged; name it in the report as open),
  who else decides, a field on the lead, a screen. For the settings screen: one row for `UI_DEFERRED` in the report.

## For the reviewer (independent: you did not see the work)

Compare `labelled.ts` and `kpi.test.ts` with the version before this step: any changed label, dropped case
or lowered bar is a MUST. Is the role really in the source's own case data, with a quote, or was it put
there to pass? Check every changed line of `labelled.ts` against the source's scenario: weight, required,
revealed words. Is 34 of 35 reported, with `remodeling.renter` named? Does a business with the defaults get exactly the results of before?

## For the orchestrator

No FABLE_OWED row (no isolation, sign-in or permission change). If KINB10 stays under 95 %, it is
reported as missed in the pull request.
