# TOF2S10 · Acceptance, documents and measurements of prices with versions

S02 to S09 are built and reviewed on this branch, and `main` is merged in.

Depends on: all steps before. Requirement Q42.213, and every other one of `autobuild/SPEC.md` checked again.

## Outcome

It is proven, not assumed, that S02 to S10 can go into `main` as one pull request, and that afterwards staff may change a price. O1 to O8, which part 43 builds on, each have a test with their number. The documents say what is there and what a person does by hand.

## How this step is worked

- A command the permission check refuses is not tried in another form; the report names it. Documents and code are edited with Edit and Write.
- Everything here is public: no secret, no address, no account of how a limit could be passed.
- Only the stand-in is called. The commands for Stripe's test and live mode are written down for later, not run. Nothing is bought, no key is asked for.
- Everything long runs detached, one after the other, output in `.tmp/`. **You run once each, on the final tree:** the whole `pnpm verify`, `pnpm kpi:k4 --gate`, `pnpm kpi:k5 --gate`, `pnpm kpi:k6 --gate`, with a line for each: `Verify: exit 0 in <seconds> s`, `K4: exit 0, <reading>`, `K5: ...`, `K6: ...`. The gate does not repeat them. **The reviewer never runs a whole verify.**
- People are "they" in every document. No check, limit, floor or test is loosened, and this step's own checks are not changed.

## Read

- `autobuild/SPEC.md`; `docs/design/part-42.md` 3.1 to 3.3, 8; `docs/design/part-43.md` 10.2
- the reports and reviews of S01 to S09; `git diff --stat origin/main...HEAD`
- `autobuild/CHAIN.md` "A track is finished when"; `docs/HOWTO.md` "How to change a frozen contract"
- the parts of the documents named below, as S01 and TUI26 left them; `docs/HUMAN_TODO.md` 5.3, 6.3 and 12.1

## Owns

Documents, by new sections or lines, or by correcting a sentence that has become wrong:
- `docs/ARCHITECTURE.md`: `### Prices as lines (track TOF2)`: tables and what the database refuses, the three rules of `priceFor`, mode, making and taking over, the check before a sale, plan by line, who asks `prices.ts`. S01's sentence on "until then" goes
- `docs/RUNBOOK.md`: `## Change the price of a plan (track TOF2)`: take over today's price first and why (`take_over_first`), its tax set at Stripe before, that a draft stops no sale, make, look, use, stop, go back to the old one; what each refusal and the alert mean; what a customer on the old price is told; that the staff app and the client app need keys of the same mode
- `docs/HUMAN_TODO.md`: 5.3 item 2: S01's rule "one price per plan" is replaced by the way through the staff page (its button "Take over this price" named), in test mode and again in live mode; that the tax behaviour of today's price is set at Stripe before it is taken over; that Stripe's customer portal offers no change of price or plan; 6.3 (`stripe_price_id` of the plan) is no longer needed
- `docs/THREAT_MODEL.md` (CF-7 checked), `docs/BUILD_REPORT.md` (`## Final build, track TOF2`: table of the steps, measurements, what is open), `docs/DECISIONS.md` (a line `- TOF2S10: ...` with the defaults that have none yet), `docs/README.md` only if a document was added
- `docs/KPI_LOG.md`, `autobuild/kpi.json` by the KPI commands
- a fault the acceptance finds: the code of S02 to S09 that causes it, with a test that is red without the repair

## Interfaces

- **O1 to O8**, by file: O1, O2 `packages/db/test/platform/plan-prices.test.ts`; O3 `packages/server/test/billing/prices.test.ts`; O4 `packages/server/test/signup/price.test.ts`; O5 `packages/server/test/billing/plan-by-line.test.ts`; O6 `packages/server-admin/test/prices/make-price.test.ts`; O7, O8 `packages/server/test/billing/held-price.test.ts`. Open each and compare it with the sentence of 10.2: a number in a title is not yet a proof.
- **Names part 43 will look for** (`priceFor`, `salePrice`, `storedPrice`, `makePrice`, `plan_price_use`, `signups.price_id`) stand in the closing block with their files; also that a price an offer or a test gives needs `signup_set_price` to take a line that is not in use, which is TOF3's and TAB5's change.
- **The whole browser suite** is GitHub's run on the final head of the pull request (board order 1031); you do not run it. Report: `Browser suite: GitHub's run on the pull request`. Nothing is called ready before it is green.
- **The floor** is raised only from a recorded run of the whole suite: `Floor: unchanged`, with the number of tests added.
- `KPIs:` your three with their readings, and `TOF2-KOF3, K1, K2: by the gate` (`KOF3` alone is the offline track's).
- **The proof before the merge** is GitHub's verify and browser suite on the head after the review: the review may change code after your run. The closing block says this in one sentence.
- `Deploy:` the migrations of this track before the new code; no variable, no online step; then by hand 5.3 item 2. `Deleted files:` each, or none. `Not verified:` what only Stripe can show: tax behaviour, idempotency, a change of seats on an archived price. `For the chain session:` the text of the pull request in plain words, and that no price was changed anywhere.

## Notes of the steps before (they correct the text above where it says otherwise)

- S06 to S08 came from a sister branch: their reports `autobuild/reports/TOF2S0{6,7,8}*.md`, the hand-overs `autobuild/handoff/TOF2/*.md`. The repairs S08a and S08b stand in `TOF2S08.md`, each reviewed.
- "what is left of the closing" in `autobuild/handoff/TOF2/S05-S09-S10.md` is the chain session's, not yours; "Before it goes live" and "Never tried at Stripe" there belong into `docs/HUMAN_TODO.md` or `docs/RUNBOOK.md`.
- `e2e/admin/plan-prices.spec.ts` was measured at 10.7 to 14.8 s, over the 10 s its step allowed. Make its one case cheaper, or cut it in two (for instance the four scans apart from the journey), so that each case stays under 10 s with room. Nothing it proves is left out and no limit is raised; write both times into the report. `e2e/plan-prices.spec.ts` took 19 to 23 s alone; both files together stay at most 40 s.
- Every commit and push of this phase carries `[skip ci]`; GitHub's run comes once, on the final head, by the chain session.
- The required review of this step reads the whole diff. Nobody of the steps before did.

## Done when

- a table in the report names for each of Q42.201 to Q42.213 the test that proves it, by file and title, each opened and read
- `pnpm verify` ran to its end with exit 0 on the final tree; K4, K5 and K6 pass, each run once
- TOF2-KOF3 (200 of 200), K1 and K2 pass in the gate; browser time of both new files is at most 40 s together: `Browser time: <seconds> s`
- `node tools/checks/frozen.mjs --reviewed` and `node tools/checks/e2e-gate.mjs --reviewed` pass
- a search shows: no price shown or charged past `prices.ts`, no seller, amount or currency as a constant in code or in any catalogue (`packages/*/locales`, `packages/*/src/**/locales`), no lookup key set or moved, no price archived; the commands and their results are in the report
- every document has its part, and every command, path and name in it was tried, except what is marked as for Stripe
- the diff against `origin/main` holds no file outside the briefs without a reason in the report
- the report `autobuild/reports/TOF2S10.md` holds all lines named above and `## Closing block`
- every short command of this step in the plan exits 0; no server is left running

## For the reviewer

This is the one required review of money before the merge. You did not see the work. **Read the whole diff, `git diff origin/main...HEAD`**, not only the last step's, and the specification first. Ask above all: is there any path on which somebody is charged another amount than they were shown, or moved off a price they hold? Can a line's amount change, or two be in use? Can a price of one mode be used in the other? Is a plan given for a price of another? What does somebody who is not staff learn of prices that are not in use, and what does a client process with the database rights it has? What is left if the process dies at each step of making, using, signing up and paying? Did the merges with TUI26 and TOF1 lose a line of theirs? Repair with a test, run the checks that cover it, and name every changed frozen file by its full path, or write that none changed.

## Out of scope

- The pull request, merges and the release (the chain session); any price at Stripe; TOF3 and TAB5.
