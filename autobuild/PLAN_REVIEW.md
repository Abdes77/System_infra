# TUI08 · Plan review: what became of each finding

Three critics read the plan on 23 December 2026: completeness (C), cost (K), step design (S); their texts are in `autobuild/specs/TUI08/review/`. Each finding was checked against the code first. Where findings met, the chain session's decisions hold.
**Applied: all 44, five of them in another form than the critic proposed** (K1, K3, K13, S9, S14; marked "applied, differently"). No finding was found to be wrong. No test, suite or server was run for this review; every gate command was parsed, and the new checks were tried on made-up reports.

"SPEC" is `autobuild/SPEC.md` (the same file as `autobuild/specs/TUI08/SPEC.md`); S01 and so on are the briefs `autobuild/steps/TUI08S01.md` and so on, with their checks in `autobuild/plan.json`.

## Completeness

| Id | Result | Where, and what the code says |
| --- | --- | --- |
| C1 | applied | SPEC QU08.3; S06 (`signupLink(code, planKey, location)`), S14 (`planKey` is sent; test on a plan that is not the default), S16 (the offer stands on a fixture plan). `trial_offer_resolve` needs `plan_key = p_plan_key` (0642) |
| C2 | applied | SPEC QU08.4, QU08.10, section 5; S07b (`restrictedAt` not null), S12 (`readOnlyAt` not null); the trial with a card is a named case in both component tests (0641: `restricted_at` stays null for it) |
| C3 | applied | SPEC QU08.9 "Stopping", default 2; S12 (what the payment page may be said to do), S13, S17 (`Deploy:` names the portal setting), S18 (operator's line in docs/HUMAN_TODO.md, the deviation in BUILD_REPORT). **Stopping alone does not exist** in the server and is listed as missing. No server change |
| C4 | applied | SPEC section 1 (plan versions and kept prices stay with TOF2) and QU08.1; S05 asks before features, limits, seats, policy, visibility and status while workspaces are on the plan. Consequence: `e2e/admin/plans.spec.ts` switches a feature of the live plan `standard`, so S05 owns the one click that answers the question and runs that file in its gate |
| C5 | applied | SPEC table of QU08.9 (new row); S12, with a named case (`createPortalLink` throws `no_customer`, the handler answers `NOT_FOUND`) |
| C6 | applied | SPEC QU08.5; S07b: a reason for every change, `stageAfter` decides whether to ask once more, both tested |
| C7 | applied | SPEC QU08.12, section 6; S15 keeps a small stand-in without a price, S16b registers `soldApart` and removes it, S17 and S18 report the cost as not proven until then; QU08.12 in plan.json no longer claims it |
| C8 | applied | SPEC section 6; S16b: `/billing` stays in `router.tsx`, only its entry is registered, `settings.modules.$module.tsx` exports `entry`; tests with an ordinary member and a locked workspace |
| C9 | applied | SPEC section 5; S18 writes three rows to `autobuild/FABLE_OWED.md` (S01, S12, S13) and a check looks for them; the opus reviews run at once |
| C10 | applied | SPEC QU08.11 and section 5 (left to TOF1); S14: one fixed sentence on the unpaid end, no number of days; sign-up server code untouched |
| C11 | applied | SPEC QU08.10; S12 (sentence and test), S13 (the same sentence at "Continue to payment") |
| C12 | applied | SPEC QU08.11; S14: `sessionStorage`, tested with exactly `/signup?cancelled=1` |
| C13 | applied | SPEC QU08.5; S07a: the question has both sentences, tested |
| C14 | applied | SPEC sources; S18's list of rows to strike (T09FS11, the row on the staff plan tab) |

## Cost

| Id | Result | Where |
| --- | --- | --- |
| K1 | applied, differently | By decision the gate accepts `Verify: exit 0`, or the line on time limits alone with its line in DECISIONS, with the one addition for `files.test.ts` that the chain session ruled. The form "known reds of the baseline" is gone everywhere. The check refuses any other form (tried on seven samples) |
| K2 | applied | S17: one noted second run after a red on time only, then `BLOCKED`. No repair step was added: main 84d043c3 repaired `window.test.ts` (3 of 3 alone since), and the chain session ruled on `files.test.ts` for step gates. **The risk stays**: that file's 1 s bound can still turn the acceptance red, and there it does not count as passed |
| K3 | applied, differently | By decision steps land one at a time and may be pre-built; SPEC section 10 has the rule and the pairs, line 5 of each brief names them |
| K4 | applied | S03, S07a, S07b, S12, S13, S14 on sonnet at medium. S03: every text, code and control is now written out, so no decision is open. S04 stays on opus as the exemplar |
| K5 | applied | S16: the workspace recipe (fixture plan, `POST /mock/prices`, the signer is the billing user); SPEC section 8 has the row "customer workspace" |
| K6 | applied | First reading by the chain session (`facts/baseline.md`); second in S10, with a line the gate looks for |
| K7 | applied | S17 and the KPIs of plan.json: `accept:run --strict` with the limits of `suites.json`; `--gate` only for a suite that was stopped on time, which stays recorded as not met; verify over 1,000 s is reported as missed |
| K8 | applied | S16c (pictures, sonnet) before S17; S17 runs the verify first |
| K9 | applied | `ab.mjs` runs a step's checks again after the review, so it is a check: when code differs from the commit of the build, the review report needs the `Verify:` line. Also in the gate note of each brief |
| K10 | applied | S04 writes `e2e/plan-pages.ts` and the policies part of the staff journey, with its own limit (15 s, since order 112: 12 s) |
| K11 | applied | S04, S10, S16: `test.setTimeout(120_000)`, one `test.step` per screen that prints its seconds |
| K12 | applied, then cut by order 112 (below) | SPEC section 8: number and state of every scan; the two pages that `plans.spec.ts` scans at desktop are scanned at phone width only |
| K13 | applied, differently | By decision the move is its own step **after** the browser step (S16b), not before it |
| K14 | applied | S10: passes once, alone; every made name uses `unique()` |
| K15 | applied | The fixed closing block in every gate note, looked for by the gate; S10, S16, S17 and S18 read only those blocks |

## Step design

| Id | Result | Where |
| --- | --- | --- |
| S1 | applied | S07b: the exact instant to the millisecond, today's texts stay, no `expect` line changes except its locator; SPEC QU08.5 and section 3 |
| S2 | applied | Checks: `overrides.spec.ts` in S07b, `nonpayment.spec.ts` in S12, `signup.spec.ts` in S14 |
| S3 | applied | The same line on the five states in S05 to S09 and S12 to S15; S15 also "without `customize`: not found and no call" |
| S4 | applied | A named keyboard case in S05 to S09, S11 to S15; S16 has S10's line |
| S5 | applied, then cut by order 112 (below) | SPEC section 8: `scanOpen` on the policy drawer (the part all staff drawers share) and the customer's confirm step; the plan and offer drawers and the extend dialog: component tests with `accessProblems` |
| S6 | applied | S03, S04 and S11 say how 44 px is reached below `md`; the scans of `e2e/plan-pages.ts` measure it; SPEC QU08.16 |
| S7 | applied | S10 and S16 own `meter.tsx` and `setting-field/**`; both gates run the tests of `packages/ui`, `apps/admin` and `apps/client` |
| S8 | applied | Own checks with own time limits: six staff files in S10, `seats.spec.ts` and `navigation.spec.ts` in S16 |
| S9 | applied, differently | No lock: nothing that shares a database, port or browser runs outside the main tree (see K3) |
| S10 | applied | Every step with a new test file has a check that the file exists and passes |
| S11 | applied | S04, S10, S16: the check adds up the seconds from Playwright's JSON report of its own run |
| S12 | applied | S06 depends on S05 and uses `limitName` |
| S13 | applied | With K5 |
| S14 | applied, differently | S16b, conditional, with checks on `packages/server/test/shell` and a case for right, feature and second tenant. When the registry is in the tree the gate refuses the way out |
| S15 | applied | S07a and S07b; S08 and S09 depend on S07a, S10 on both |

## After the review: board orders 112, 118 and 119 (23 December 2026)

- **112, at most 60 s of browser time instead of 120** until chain A's split of the browser suite is in main: 30 s staff, 30 s customer, S04 12 s. All ten screens keep their scans at both widths and in both languages; readings fall from 56 to 42. What fell out are second states (drawers, plan tab, two lists); each is a named component case with `accessProblems`. Contrast is not proven there.
- It holds only with the quick reading of `e2e/plan-pages.ts` (SPEC section 8). The estimate is 53 s, from times of the baseline and a trial on static pages, not from the pages themselves; S04 measures it first and reports a reading over 0.65 s. Without the quick reading the honest number is about 75 s.
- **118**: every `fc.assert` awaited or returned, in the standing rules of S02 to S18. S01 was out when the order came and its brief is unchanged: its reviewer needs the rule from the chain session.
- **119**: `roles.perUser`, limits and features from the data, unknown keys shown as they are (S05, S07a), each with a test on an unknown key. An unknown feature has no switch, because `plans.setFeature` answers `unknown_feature`.

## The validator's two warnings

`node autobuild/ab.mjs validate`: valid, 21 steps, 0 errors, 2 warnings.

1. **No step of kind "harden".** The track opens no new way in: one new tenant procedure that reads no tenant row, one staff procedure and optional fields. Each has permission, isolation and, for M5, race tests in its own step, and an independent opus review. A separate step would repeat them.
2. **The last step is not of kind "accept".** The order of the track is acceptance, then documents. S18 changes documents only, and its protect list holds `packages`, `apps`, `e2e` and `tools`, so what S17 measured stays true.

## Left open for the chain session

- The other screen tracks together plan more browser time than `test:e2e` has left (SPEC section 8); this track cannot settle that.
- The operator's setting of the billing portal, and stopping a subscription alone, which no planned step builds.
- `files.test.ts` of ads-wire-tiktok passed alone 2 of 3 times in the baseline. Chain A repairs it in main; S17 merges nothing by itself, so without that repair in the tree `BLOCKED` there is a real possibility.
- If the second reading in S10 is over 2,400 s, the acceptance will be too.
