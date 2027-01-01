Verdict: **accepted** (after the second look; the first asked for changes)

# Review of TOF1S08b

Independent review of `588af5ff0c`. The code was judged, not the report.

## Read and ran

- The brief, the report, `docs/design/part-42.md` 4.2, 8 and 10, `4201_offers.sql` (order of locks, `signup_mark_trial`, `tenant_take_offer`), the header of `4202`, `trials.ts`, the locks in `plans.ts`
- All of the commit; the staff pages `/trials` and `/plans` with their texts; the parts of the signup the browser test walks; the two other browser files that start a trial
- Ran only `node tools/checks/offer-names.mjs`: on this tree (ok), on about 60 one-line scratch roots, and on `packages` and `apps` of 24 branches at GitHub (all ok, so no track is refused today). No tests, browser, database or server, as asked.

## MUST

1. **`tools/checks/offer-names.mjs:42-46`: plain code that names the plan passes.** Each of these is "ok":
   - `plan?.key === 'limited'` (with `plan.key` it is found)
   - `['limited', 'standard'].includes(planKey)`: a list of plans, which the brief names
   - `switch (planKey) { case 'limited': ... }`
   - `const plan = { key: 'limited' }`, the form of the seed itself
   - SQL: `from platform.plans where key = 'limited'`; `insert into platform.trial_offers (..., plan_key, ...) values (..., 'limited', ...)`; the same into `platform.plan_features`

   A later step can build a branch on the free version and the check that is there to stop it stays green. Find these, with a fixture each.
2. **`offer-names.mjs:66-67`: a comment makes innocent code red.** The header says comments are not read, but `/trial|offer/i` is tried on `whole`, the text with its comments. `// The page offers a choice.` above `export const LEAVE = { days: 14 };` fails. So does `// industrial` above `const days = 14;`. Another track gets a red `pnpm check` for a word in a remark. Use the text without comments, and whole words or parts of names (`trial`, `offer`, `offers`), not any letters.
3. **`docs/HUMAN_TODO.md:603-604` (7.TOF1-2, step 2): staff cannot find the limit it names.** The list "Limit to add" on `/trials` shows names, not keys: `limits.enforce_quotas` stands there as "Enforce amounts such as records and storage (1 yes)" (`en.json:6430`, `limit-names.ts`). Beside it is "Enforce limits (1 yes, 0 only count)", which is `limits.enforce`, the one the design says not to set. Staff who look for the key most likely take that one. Write the name the page shows, then "Add limit" and the value 1, and say that it is not "Enforce limits".

## SHOULD

4. **`offer-names.mjs:54`: `start[-_]?free` also hits inside other words:** `startFreeze`, `start_freeze_at`, `restartFree`. Ask for the end of the word and its beginning.
5. **`offer-names.mjs:48`, days:** missed are `offer.days || 14`, `14 === offer.days`, `make_interval(days => 14)`, and 14 in the values of an insert into `trial_offers`. At least the first three are as plain as the fixtures. An offer of a customer's own (`QUOTE_OFFER_DAYS = 14`, "This job offer expires in 14 days") is refused; nobody has that today, but the header should say what to do then.
6. **`docs/RUNBOOK.md`, "Where staff change an offer"** (same section, older text): it says a change of the limits "also reaches running trials within 30 seconds". Since S06b a published offer's values never change, a save makes a new version, and 7.TOF1-2 rightly says that companies in a trial keep what they have. Two documents now tell staff opposite things. Correct the old sentence.
7. **`autobuild/reports/TOF1S08b.md`, "Runs":** the section holds only the word `RUNS`, and the text below speaks of "the one in the table". There is no table. Fill it from the gate before this lands.
8. **For S10: the browser suite has no room for another start without a card.** `plan-and-settings`, `signup-trial` and now `offers` each start one from the same address, which is as many as the server gives an address in a day. Today all three pass, in any order. The third offer S10 is to walk is also without a card, and one of the four would be refused. Put this in the closing block, so that S10 plans for it.

## NOTE

9. **Publishing the draft.** With what S09ab removes, `trials.offers.save` takes exactly this draft: the code is long enough, the plan is active and has `records.csv`, nothing is off, the kinds and limits are valid. Until then the page answers two sentences, not one: also "Offers with chosen kinds of record cannot be saved yet." (`trials.ts:358`). HUMAN_TODO quotes only the one on the end.
10. **Step 3 of 7.TOF1-2** needs the feature `billing.offers`, which does not exist before S09b, and a hosted database knows a new key only after `pnpm seed:platform` (`docs/HOWTO.md`). Say so in S09b or here.
11. **"Running it again changes nothing" has one exception.** Staff may give a draft another code. The next run then adds a second draft `start-free`. That is what the brief asks for, and nobody gets a draft; the runbook's "while an offer has its code" is exact, HUMAN_TODO is not.
12. **A plan `limited` that staff retired, or that has no export, is kept and the draft is still added on it.** Publishing is then refused with a clear sentence. Harmless.
13. **`e2e/offers.spec.ts`, `finally`:** the contexts are closed before `endPlan`. If a close fails, the offers stay active. Call `endPlan` first. Only this test's own plan is concerned.
14. **`e2e/offers.spec.ts`, second link:** the comment says "with the trial of this offer", but only the button "Pay" and the port are looked at. Check the days there or drop the words.
15. The title is not read on the visitor's page. The server does not send it yet, as the report says; S09ab owes it.

## What is right

- **Values:** plan and draft equal the brief and 4.2, field by field, and the test compares whole rows. The first offer is unchanged.
- **Nothing of staff's is overwritten:** the plan is added only when its key is new, and only then its features; an offer with the code is kept in every status.
- **Locks:** plan before code, as in `4201`. After them the seed can wait only for the row of a plan, and who holds that waits for no offer. Two runs wait for each other and the second keeps. Both are tested with a lock that is really held.
- **Nobody gets the draft:** every function that resolves, reads, marks or takes an offer asks for `active`; the test goes by code, plan and id.
- **Changed tests** lost no assertion.

## Not looked at

Whether the tests, the gate and the browser file pass, their times, and the red run the report describes: nothing heavy was run. `tenant_take_offer` with the draft's id was read, not tried.

# Second look

At `fe3ffecb60`. Read the whole commit. Ran `pnpm test tools/checks/test/offer-names.test.ts` (1 passed), the check on this tree and on `packages` and `apps` of 30 branches at GitHub (all ok: no track is refused), and on 12 more scratch roots. The browser file was changed after its recorded runs and was read, not run: the gate has to show it.

- **MUST 1, 2 and 3: repaired.** Every form named above is found and has a case; comments and parts of words no longer count; 7.TOF1-2 names the limit as the page does and warns of the one beside it.
- **SHOULD 4, 5, 6 and 8: repaired.** The runbook and 7.TOF1-2 now say the same of a change; the closing block warns S10.
- **SHOULD 7** (the table of runs) is open until the gate has run. It must be there before this lands.
- Notes 9 to 14 were taken up as well. Ending the offers before the pages close is right.

Left, none of it in the way:

- **SHOULD, `offer-names.mjs`, rule 1:** `isStartFree` was found before the repair and passes now, because a small letter may not stand before `Start`. Allow it there, so that `restartFree` still passes.
- **NOTE, innocent code still refused, in no branch today:** a `switch` over something else that follows a `switch (planKey)` within 600 characters and has `case 'limited'`; `{ plan_key: key, state: 'limited' }` in TypeScript, because the rule for SQL is tried on every file; `{ offers: 3, days: 14 }`. Trying the SQL rules only on SQL and on text in quotes would settle the second.
- **NOTE, still missed:** `planKey={'limited'}` in JSX, and `const plan: Plan = x ?? 'limited'`.
- **NOTE, 7.TOF1-2, step 2:** after choosing the limit staff must press "Add limit" before there is a field for the value. One word more would say it.
