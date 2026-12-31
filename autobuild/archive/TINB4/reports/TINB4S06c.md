STATUS: DONE

# TINB4S06c: who can approve the work, a fact a business may ask for (repair of KINB10)

Verify: exit 0 in 1637 s

**KINB10 is met: 34 of 35 (97.1 %), target 95 %.** One case stays wrong: `remodeling.renter`, score 66
under our 70 (the source calls that lead qualified at 68). The two misses of TINB4S06 now come out right.

## Done when

- **KINB10.** `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/kpi.test.ts --silent=false`: passes,
  `KINB10 n=35 (18 qualified, 17 not) by lead status: agreement=97.1% wrong=[remodeling.renter]; by routing
  (does not count …): 77.1%`. `kpi.test.ts` is unchanged (its `git diff` against 45857deb0 is empty), and
  the label hash is `35 4492d683a20df7de`.
- **`decision-maker.test.ts`.** 78 tests pass; 32 of them are those of `leads.test.ts`, which the file runs
  again to record its leads. Its own 46 cover:
  - each of the 7 roles with each of the 3 actions; required and unknown, declined, without a quote, with
    little confidence;
  - all 30 assessments of `leads.test.ts` equal to those of the code before this step (score, status, code,
    reasons, missing), also when a role is recorded;
  - the settings' bounds; a quoted role kept, an unquoted one dropped, and one only the business said dropped.
- **Comparison with the source** (scratchpad, its `assessLead` at 5e75fe36), 5,000 generated leads with the
  decision maker on in both: 4,977 equal scores. All 23 others have the address "San Juan, PR 00901", the known
  Puerto Rico difference. The budget bands were set to "ideal" in the source, as in the review of TINB4S05.
- **Defaults, before against after** (old rules from `git show HEAD:`): 90 of 90 calls of `leads.test.ts` and
  3,000 of 3,000 generated leads give the same assessment, with a role added on the new side. The
  extraction's system text is the same for all 3,000 settings.
- **The plan's checks.** The list of existing suites: 61 files, 1,274 tests passed. `pnpm check:no-crm-code`
  ok. The `generateText` grep prints nothing. `pnpm kpi:ai --gate`: KX1 20 of 20, KX2 19 of 19, KX7 12 of 12.
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- **Full `pnpm verify`:** 58,457 passed, 50 skipped, 0 failed.

## What changed

- `leads/settings.ts`: the fact `decisionMaker`, the section `decisionMaker` (`acceptedRoles`,
  `notDecisionMakerAction`) and `weights.decisionMaker` (0). `assessedFacts(settings)` is the one place that
  says whether the fact is on; the rules, the extraction and the reply tool all ask it.
- `labelled.ts`: weight 10; required in the ten named cases; "we own the house" in `ready_to_book` and
  `out_of_area`, where the source's `revealed` has `decision_maker`. Nothing was added to the tire-kickers.

## Deviations

- **Two files outside "Owns" are wired in:** `inbox/ai/reply/generate.ts` and `reply/job.ts`. The reply turn's
  tool `update_lead_fields` lists the fact keys, so without this it would have offered the role to every
  business, also with the fact off. It now names only the facts the business uses, and the reply job reads
  the lead settings for it when leads are assessed (one more small read per reply then).
  The reply prompt is unchanged.
- **Weight 10 is on all 35 cases, not only the 26 persona ones.** The five scripts, the three
  `leads.db.test.ts` cases and the dry-run renter run under the same default in the source. Their result is the
  same either way.
- **One reason text** for a customer who cannot approve ("The customer cannot approve the work."). The
  source's longer text belongs to `ask_for_owner`, which is `contact_later` here.
- **`settings.test.ts`:** the new keys are also in its "full value" example; the type and the test's equality
  need them there.

## Known limits

- The code checks that the quote is the customer's, not that the role follows from it. Only the prompt
  forbids guessing from a name, address or tone, as for a name or a service. No live model was asked.
- The new defaults take about 160 of the 16,384 bytes a tenant's lead settings may have. Nothing on this
  branch saves these settings yet.
- Open: the AI does not ask the customer who decides. A business that requires the fact waits until the
  customer says it or a member asks.

Searched and used (rule 14): nothing generic in this step; the rule, roles and settings are ported from the
owner's repository (`THIRD_PARTY.md` rows updated).

Skipped: none.

## For the orchestrator

- Row for `UI_DEFERRED`:
  `| TINB4 | TINB4S06c | Lead qualification settings: who can approve the work. Switch it on (required, or a weight), the accepted roles, what happens when the customer cannot approve (accept, contact later, disqualify) | none yet: no procedure saves tenant.inbox_settings.leads |`
- `docs/KPI_LOG.md` has the row of KINB10 and the three rows `kpi:ai` wrote.
