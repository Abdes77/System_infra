# TINB4S06: independent review

Verify: exit 0 in 1860 s

**KINB10 is missed at this step: 33 of 35 (94.3 %), target 95 %.** Its full form
(`INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/kpi.test.ts`) is red. Everything else is green.
My findings were written down before I opened the builder's report.

First gate (23 December): red on that command only; the orchestrator then moved the full KINB10 check to
TINB4S06c, with the bar still at 95 %.

Second try: all my changes are still in the tree and no code, test or document of mine changed after the
full verify above, so that run counts and was not repeated. The changes to `autobuild/plan.json`,
`PLAN_REVIEW.md` and the briefs are the orchestrator's, not part of this review.

## KINB10

| Reading | Agreement | Counts |
| --- | --- | --- |
| by the source's lead status (`qualified`, `meeting_requested`, `meeting_booked` = qualified) | 94.3 % (33 of 35; 18 qualified, 17 not) | yes |
| by the source's routing (`book_meeting` only = qualified) | 68.6 % (24 of 35) | no: it says who follows up; `contact_later` leaves a lead `qualified` |

- The seven left-out cases are back and all come out right (n = 32, 100 %).
- The persona labels are the source's: I ran its `assessLead` at commit 5e75fe36 on each scenario's
  reference record, beside its own `scenarios.test.ts` (which passed). A comparison of the 26
  persona cases in `labelled.ts` with that output found no difference.
- **n is 35, not the 32 the brief expects.** Three more labelled cases had no admissible reason to stay
  out, so I added them:
  - `dry-run.renter` (`packages/leads/src/dry-run.test.ts`, status `qualified`): right.
  - `plumbing.tire_kicker` and `remodeling.tire_kicker`: the source expects one outcome only, no decision
    yet, status `qualifying`, so by the brief's rule "not". We qualify both: **wrong**.
- No fault in our code explains the two. The source holds them back only because the settings there
  require the decision maker, whom this customer never names. The inbox does not keep that fact
  (TINB4S02). It is an honest miss. The orchestrator planned the source's rule as TINB4S06c.
- The scenario settings this inbox also has (timelines and budget weight of plumbing and remodeling) are
  now applied; before, only the area was. No result changed by it.
- Left out, each with its reason in `LEFT_OUT` and `docs/DECISIONS.md`:
  - no label: scripts emergency, injection, off-topic, angry; the `handed_off` case of
    `leads.db.test.ts`; personas emergency and angry (any routing allowed);
  - several outcomes allowed: price shopper, one-word, injection, broken-English, silent, and the
    tire-kicker at the other four businesses;
  - the seven demo-seed conversations: status typed in for the screens, not given by the rules;
  - the calibration probes: replies written over a scenario that is in the set;
  - fields without a conversation: `leads.test.ts`, `rules.test.ts`, `store.db.test.ts`.

## Problems found and fixed

All in `packages/server/src/inbox/leads/fields.ts`; each was reproduced first and has a case in
`lead-fields.test.ts`.

1. **Medium: a budget in another currency was stored as the tenant's.** "$5,000 cad" and "budget€500"
   became US dollars; by reading, "5 000 $ CAD" and "CAD$5,000" too. All are refused now.
2. **Medium: a budget with a scale before the sign was lost** ("4k$", "10k€").
3. **Medium: an international phone number followed by other digits was lost**, with its key
   ("+1 512-555-0123 80215", or a ZIP code on the next line).
4. **Medium: an address with an apostrophe gave a wrong key.** "o'brien@…" was refused, while
   "brien@…", another person's address, was accepted.
5. **Low: a local phone number could be made of the digits of two numbers** ("80215 512-555-0123" bore out
   "215-512-5550").
6. **KINB10 set and labels** (above): `labelled.ts`, `kpi.test.ts`, `docs/KPI_LOG.md`, `docs/DECISIONS.md`
   (the builder's n = 25 line is replaced), `THIRD_PARTY.md` (one more source file).

A test also holds the checks to 1 s on messages of 20,000 characters (measured: 37 ms for all five).

## Checked, no change needed

- **What reaches the model:** bodies, side, author, time and platform. No lead field, id or stored name.
  Customer text is only in the messages, with angle brackets neutralized.
- **Scope:** a website visitor and the proven person are kept apart both ways (`leadScope`).
- **Seam:** one forced step through `inboxModelTurn` and `runModelSteps`; no other model call, no second
  harness. Without the new options the adapter behaves as before; tokens of a refused forced step count.
- **Prompt quality** (judged by reading, no live run): stated facts only, business messages never quoted,
  corrections, refusals as null, exact quotes, urgency by date, no guessed country code. I would expect a
  real model to follow it. Only live evaluation cases can prove that (F-TINB4-S06-1).
- **`update_lead_fields`:** offered only with the feature in the runtime row and a fitting binding.
- TINB3's and the adapter's tests are untouched. No frozen contract file changed.

## For TINB4S06c

I checked the brief against the source at commit 5e75fe36 and against this tree. The roles, the default
accepted roles, `ask_for_owner` acting as `contact_later`, and "not required by default" are right.

**Ways to pass KINB10 without earning it**

1. **The 35 cases and their labels are not frozen by anything a machine checks.** The brief says
   `kpi.test.ts` holds "its count of 35". It does not: it asserts at least 20 cases and
   `LABELLED.length`. `labelled.ts` belongs to the step and no check of the plan looks at it. A check for
   the plan, tried here; it must print `35 4492d683a20df7de` (ids, statuses and routings):

   ```
   npx tsx -e "import('./packages/server/test/inbox/leads/labelled.ts').then(({LABELLED:l})=>{const h=require('crypto').createHash('sha256').update(JSON.stringify(l.map(c=>[c.id,c.status,c.routing]).sort((a,b)=>a[0]<b[0]?-1:1))).digest('hex').slice(0,16);console.log(l.length,h)})"
   ```

   It does not cover `isQualified`, `recordedFacts` (what the scripted model answers) or the customer
   lines, all in the same file. The reviewer has to read those in the diff.
2. **The weight decides whether the result is 35 or 34.** The source's default weight of this criterion is
   10, and every scenario uses it. The brief starts it at 0 and does not say what the cases carry. I
   added the rule to our scores in a scratch test:

   | Weight carried by the cases | Agreement | Wrong |
   | --- | --- | --- |
   | 0 | 35 of 35 | none |
   | 10, as in the source | 34 of 35 (97.1 %) | `remodeling.renter`, score 66 under our 70 |

   Both pass. "The settings of the source's own cases" means 10, so 34 of 35 is the honest number to
   expect. A report of 35 of 35 has to say that the weight was left at 0. (The source calls that renter
   `qualified` at its own score of 68, because a warm lead is qualified there; we ask for 70.)
3. **"Required" must follow the scenario, not the trade or the wish to pass.** Of the 35 cases the source
   requires the role in ten: `roofing.out_of_area`, `hvac.renter`, `hvac.spam`, `plumbing.tire_kicker`,
   `pest_control.out_of_area` and the five of remodeling. Setting it for the two tire-kickers only, or for
   all of plumbing, is not the source's data.
4. **The two misses may only turn right because the role is unknown.** The source's record of the
   tire-kicker says `homeowner` in `truth.role`, but the customer never reveals it. It must not be added to
   those two cases, and nothing else about them may change.

**What is wrong or unclear in the brief**

5. **Customer lines have to be added, which "only the role and the settings" does not say.**
   `ready_to_book` and `out_of_area` reveal the role in the source ("we own the house", `homeowner`), but
   our cases have neither that line nor that field. Without them `remodeling.ready_to_book` becomes a new
   miss. Adding exactly these words is right; they are `roleWords` of the source.
6. **The role cannot always be in the catalogue.** `lead-fields.test.ts` is frozen and expects exactly the
   seven facts for the default settings. The role can be offered only when the business uses it. That is also
   the source's rule (a criterion that is switched off is not offered).
7. **"Off" needs a definition.** The settings have no switch, and the default action is `contact_later`. If
   the role were read under the defaults, a renter would get a new reason, against "nothing changes".
   Suggested: used only when the fact is required or its weight is above 0.
8. **`accept` gives no finding and the full weight** in the source. The brief says any other role gives the
   finding.
9. **`contact_later` must not hold a lead back from `qualified`** (TINB4S05, `docs/DECISIONS.md`). The six
   persona renters and `dry-run.renter` are labelled `qualified` with exactly that action.
10. **A raised `PROMPT_VERSION`** belongs to the step, because the text the model reads changes.
11. **The plan's check on `kpi.test.ts` passes on nothing** when no commit starts with
    `TINB4S06: review`: `git diff` then compares with the index. There is no such commit yet; make sure
    this review is committed under that name.

## For later steps

- **TINB4S07b:** without a live model key the stand-in answers text only, so `extractLeadFacts` always
  throws `LeadFactsMissingError` (tried). Local and browser runs with `inbox.ai.leads` on will show failed
  assessments unless a model is scripted.
- **Limit that stays:** only the quote of a name, address or service is checked, not that the value
  follows from it (as the brief asks).
- `runModelSteps` with a `task` and `toolChoice`: by reading, a declined step throws instead of asking the
  fallback model. Nothing calls it so today.

## Commands

- Full `pnpm verify`: exit 0 in 1860 s; 58,379 passed, 50 skipped, 0 failed. The two new test files took
  8.8 s together (limit 20 s).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- `packages/server/test/inbox/ai`, `test/ai`, `test/knowledge` and `packages/knowledge`: 860 passed.
- `pnpm kpi:ai --gate`: KX1 20 of 20, KX2 19 of 19, KX7 12 of 12 (its repeated log rows were removed).
- The `generateText` grep prints nothing; `pnpm check:no-crm-code`: ok.
- `INBOX_KPI=1 …/kpi.test.ts`: **1 failed, 1 passed** (KINB10, above). `pnpm verify` runs the short form
  of five cases, which passes.
