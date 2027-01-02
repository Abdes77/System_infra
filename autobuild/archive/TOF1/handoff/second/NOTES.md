# Second half of track TOF1: notes for the track session

`plan.json` and `steps/` take the place of the first half's in `autobuild/` once that is archived as `autobuild/archive/TOF1A`. `autobuild/SPEC.md` and `autobuild/steps/tof1-gate.mjs` must stay in place. Same project, branch, models, trailer and settings. `ab.mjs validate` was run on copies, also of the two plans of the early landing: valid, no errors.

After an independent review of the plan 14 findings were worked in: `PLAN_REVIEW.md`. **The order of locks stands in one place, in `steps/TOF1S06a.md`** ("The order of locks"), and becomes the header of `4201_offers.sql`; S06b and S09b name it, and the reviewers of S06a, S06b and S09b draw it from the code.

Read for it: the working branch at `30f73f70c9` (S01a done, S03 in the working copy), S02's draft, TUI26 at `75f01f5a0f` (its newest pushed state), TOF2 at `4636fc74e5`, `main` at `76bcacd23a`. Free there and on both branches: `4201` to `4203`, `5997` to `5999`.

## The steps

| Step | Needs | Build | Review | Gate, estimated |
| --- | --- | --- | --- | --- |
| S06a versions in the database (`4201`) | first half | Opus high | Opus high | 80 min |
| S06b staff's procedures, versions fixed (`4202`) | S06a | Opus high | Opus high | 80 min |
| S07a kinds of record in the access policy | S06b | Opus high | Opus high | 85 min |
| S07b `limits.enforce_quotas`, exact count, KOF1, KOF2 | S07a | Opus high | Opus high | 90 min |
| S08a the staff page | S06b, S07b | Sonnet medium | Opus high | 30 min |
| S08b second start offer, check on names, two offers in a browser | S08a | Sonnet medium | Opus high | 40 min |
| S09a an offer without an end (`5998`) | S06b, S07b, S08a, **TUI26 part 1** | Opus high | Opus high | 90 min |
| S09b `billing.takeOffer` (`4203`), `members.remove` and `members.revokeInvitation`, mails | S09a, **TOF2S09** | Opus high | Opus high | 90 min |
| S09c `/billing` | S09b | Sonnet medium | Opus high | 35 min |
| S10 acceptance | all | Sonnet medium | Fable high | 125 min, and about 4 hours of the builder's own runs |

A gate after a review is the same again when the review changed code, else about 15 minutes. The estimates come from the 640 s of a part at its slowest and from `tools/test/shard-durations.json`; none was measured for this plan.

Split, because of more than nine points or two kinds of risk: S06 (database; staff's procedures and the trigger, which must come together), S07 (permissions; amounts), S08 (page; seed, check and browser), S09b (server; page).

## Whole runs

After S07a, S08b and S09c the track session starts one run of GitHub on the draft pull request and writes its line into `autobuild/reports/TOF1B-whole-runs.md`, in the form `TOF1S07a: GitHub run <number>, every job green at <40 characters>`. The next step need not wait for it; S10 does. The whole verify and the recorded browser run are S10's builder's. Closing: `ab.mjs finish`.

## What must be in `main` first

**S06a to S08b: nothing.** Only the first half in this branch.

**S09a: TUI26's first part.** By file:
- `packages/db/migrations/platform/5990` to `5996` (`billing_state` is replaced in 5990 only, `workspace_end` made there and replaced in 5996), and `packages/db/src/{contract,platform-api}.ts`, `packages/db/src/schema/platform.ts`, `docs/contracts/tenancy.md`, `tools/contract-frozen.json`
- `packages/server/src/middleware/{runtime,tenant-state,context}.ts`, `packages/server/src/billing/{index,end,events,store,types}.ts`
- `5998` must still be free and above every file of TUI26. If TUI26 replaces `billing_state` once more, S09a starts from that body.
- Whether or not TOF2S06 is there decides nothing: `procedures/signup.ts` is merged by whoever comes second.

**S09b: also**
- of TUI26: `packages/server/src/procedures/{billing,me}.ts`, `packages/server/src/billing/{cancel,cancel-record,ask-end,end-wish,paid-period}.ts`, `packages/api-contract/src/contract/{billing,me}.ts`, `packages/server/src/jobs/billing-notice.ts`, `packages/server/src/emails/billing-notice.tsx` and `emails/locales/en.json`, `packages/server/src/assistant/rules/billing.ts`
- of TOF2 up to S09: `procedures/{billing,shell,signup}.ts`, `billing/{prices,sale-price,checkout,open-checkout,events,change}.ts`, `contract/{billing,shell}.ts` (`toPay`, `held`), its migrations `42[2-3]x`

**S09c: also** `apps/client/src/views/billing/**` and `views/shell.tsx` of TUI26, `views/billing/{billing-page,plan-cards,change-plan,trial}.tsx` and `e2e/plan-prices.spec.ts` of TOF2S09.

**S10:** all of these.

TOF2S06 to S09 themselves wait for TUI26's first part and for this track's first half. S09a, S09b and S09c are read again against the merged code before they start: they name functions, not lines.

## Fable reviews: one, joined

The outline gives Fable to S07, S09a and S09b. Board order 877 allows one required review per change, before the merge. **Confirmed by the coordinator:** each of these steps is reviewed by Opus at high effort, and the review of S10 is the one on Fable, over the whole diff against `main`, for permissions (S07a, `members.remove`, `members.revokeInvitation`) and money (S07b, S09a, S09b), as S05's was for the first half. A Fable finding can so come late; to keep that small, the four Opus reviews are asked for the drawing of the locks and for what the last reviewer should open first, and the last reviewer starts from the closing blocks. The pull request is merged only after a green run of GitHub on its final head.

- When the week's Fable usage is at 70 % or more: Opus high, and a line in `autobuild/FABLE_OWED.md`.

## Landing S06a to S08b first

Only if S09b would wait for TOF2S09 for more than about two days. It costs one more acceptance and one more Fable review, and makes the difference to `main` smaller. Nothing half-built can be given to anybody: until S09a `trials.offers.save` refuses an offer without an end. `early-landing.json` holds the parts; `ab.mjs` does not read it.

1. Before S09a starts, keep a copy of `plan.json`. From `autobuild/plan.json` take out the steps in `first_plan.remove_steps`, add `first_plan.add_step` (TOF1S08c; its brief is `steps/TOF1S08c.md`) as the last one, keep only the requirements, KPIs and milestones named there, and give every KPI the step TOF1S08c. `node autobuild/ab.mjs validate`.
2. GitHub's lines of S07a and S08b as always, then TOF1S08c, `ab.mjs finish`, the pull request, the merge after a green run on its final head. Archive the plan as `autobuild/archive/TOF1B`; `autobuild/reports/TOF1B-whole-runs.md` stays where it is.
3. When TOF2S09 is in `main`: the second plan is the kept copy with only `second_plan.keep_steps` and the milestones named there, the `depends_on` given there, all requirements and KPIs, and `whole_runs_check_of_S10` in place of S10's command on that file. Briefs that name S06a to S08b's reports find them in the archive.
4. In `steps/TOF1S10.md` change: "three lines" and "three runs" to the one of TOF1S09c, the browser floor and the documents to what is added, and the heading `### Offers: versions and kinds (track TOF1)` becomes the one S10 names. S10's Fable review then covers the money and `members.*` of S09a to S09c.

## Where the code differs from the specification, and what the briefs say

1. `4200` is taken by `offer_get`: S06a is `4201_offers.sql`, S06b `4202_*`, a later repair `4203_*`.
2. "Uses are written to every row in one statement" cannot be done by the procedures alone: `provision_tenant` (3111, and 4502 elsewhere) adds to one row. A trigger keeps the numbers equal over a family. A trigger alone would leave two provisionings waiting for each other, so a lock per family is taken before `provision_tenant` by a statement of its own. A signup with a card is always provisioned; only those without a card are held to the room left.
3. `valid_until` and `ended` are kept equal over a family too, because 5986 reads them from any active row. Code, address and plan are fixed once an offer is published.
4. The trigger that fixes a version must let the one repair of 5984 and `pnpm db:repair-5984` through, which stores the limits against abuse with the old object laid over them, not the object itself. It is in S06b, with the procedure that would otherwise break; five test files that change an offer in place are adapted there.
5. The specification says `trial.days` null. The contract check refuses a type that now also says null for 30 days after an export (the newest: 23 December 2026). So `days` becomes optional in `signup.start` and in the staff's `TrialOffer`: absent means no end. No check is touched.
6. `records.count` is asked in one more place than the specification lists, `api-keys/stage.ts`, and `imports/start.ts` asks nothing itself.
7. `packages/jobs/src/account.ts` goes by `trialing` as `applyTrial` and `shell/locks.ts` do: S09a changes all three through one function.
8. `reached()` also serves the ceilings of the portal and of links: with `limits.enforce_quotas` these refuse too, as the design's words say.
9. "An earlier version is offered again" had no procedure: `trials.offers.reoffer`.
10. `tools/kpi/plans.mjs` did not exist: S07b makes it. The check on names (Q42.114) is made in S08b, the check on the exact count in S07b.
11. TUI26's `workspace_end` has its newest body in 5996. No step here replaces it. `platform.meter_note` has one body, 0670; 5998 replaces it beside `billing_state`, so that use before a first subscription stays free.
12. The number of users is compared under the lock, but read just before it (S03b). For `takeOffer` beside an invitation S09b reads it under the lock.
13. Nothing tells a page that is open that the kinds changed: `me.get` gets `kindsKey` in S09a. It is not put into `permissionsVersion`, by which shared pages and files are kept. If S06a to S08b land first, a colleague's page shows the old buttons until it is loaded anew; the server decides rightly.
14. The client role cannot read what the next offer holds: S09b adds the read `tenant_next_offer` in `4203_next_offer.sql`, by the rules of `tenant_take_offer`.
15. The specification names `members.remove` alone for a locked workspace (Q42.109, Q42.111). Open invitations count as people, so S09b opens `members.revokeInvitation` too: one more change of permissions, with its own DECISIONS line.

## Defaults taken

- A draft may be changed in place; the first publishing fixes it.
- An offer with an end may name one that follows; one without an end names none on the staff page.
- Kinds are typed as keys on the staff page: the platform has no list of all record types of all companies.
- An offer with days is taken by one company once, also when offers name each other in a circle.
- After `takeOffer`, `nextOffer` is one read of `billing.status` and only for the person who pays.
- The mails are in S09b, so that S09c is a page only.
- No step publishes the free version or switches `billing.offers` on: `docs/HUMAN_TODO.md` 7.TOF1-2, by staff.

## To work into the brief of S09a before it starts (from the first half, 1 January 2027)

The review of S02 left two points that need the answer of `signup.terms`:

1. For an offer without an end, `after` must not say `read_only` as it does for every offer without a card: null, or what really follows. Otherwise the page says both that the offer has no end and what happens when the trial ends (`apps/client/src/views/signup/{terms.ts,offer-terms.tsx}`).
2. When a visitor's code gives nothing and the plan has an offer for everyone, the answer is that offer, without saying that the code was not applied. A field that says so, without telling why (Q42.103), lets the page say it.

## Who builds what from 1 January 2027, 06:30 UTC

Chain E builds S07a, S07b, S08a and S08b on `claude/final-build-tof1-s07-e`; this branch builds S06b, S09a, S09b, S09c and S10. So S09a is cut in two (`s09a/`: the two briefs, and `changes.md` with the reasons, the merges and the script that changes `plan.json`): S09a after S06b, TOF1S09ab after the merge of chain E's branch. S09a, S09ab and S09b go into `main` together.

Order: `ab.mjs pause` before the last gate of S06b ends; merge the first half and TUI26's first part (from `main`), with an independent review of the merge (`auth/instance.ts`); the script, the briefs, `replan`, `resume`; S09a; pause again before its last gate ends; merge chain E's branch, mark its steps done in `state.json`; S09ab.
