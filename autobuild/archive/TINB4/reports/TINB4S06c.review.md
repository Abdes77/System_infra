# Review of TINB4S06c: who can approve the work (repair of KINB10)

No changes needed.

I wrote down my own findings before opening the builder's report. No product code, test or document was
changed, so the full `pnpm verify` was not run again (`TINB4-common.md` section 4). The builder's log ends
in `exit 0 in 1637 s`.

**KINB10: 34 of 35 (97.1 %), target 95 %.** I ran it again. The one wrong case is `remodeling.renter`:
score 66 under our 70, where the source calls the lead qualified at 68. The builder reports and names it.

## The labels and the bar

- `kpi.test.ts` is unchanged since 45857deb0. The hash of ids, labels and routes is `35 4492d683a20df7de`.
- Every changed line of `labelled.ts` was held against the source at 5e75fe36:
  - **Weight 10:** the source's default. No preset, business or profile changes it.
  - **Required in ten cases:** I worked the profile of each scenario out again from the rotation in
    `matrix.ts`. `strict` falls on `plumbing.tire_kicker`, `hvac.renter`, `roofing.out_of_area`,
    `pest_control.out_of_area`, `hvac.spam` and `remodeling.ready_to_book`. The preset of remodeling
    requires it in its five. Together these are exactly the ten in the list.
  - **"we own the house":** added only to `ready_to_book` and `out_of_area`, whose `revealed` has
    `decision_maker`. The words and the role are the defaults of `truth()`.
  - **The two tire-kickers** got no role and no line. They come out right because the fact is required
    and not known.
  - The renters' role and line were there before this step.

## The rule

- It does what the source's does: an accepted role or `accept` earns the full weight without a finding,
  any other role earns nothing and gives `not_decision_maker`. The roles, the default list and the place in
  the reading order (before the budget) are the source's.
- **Comparison with the source**, the builder's script with another seed, decision maker on in both:
  4,975 of 5,000 generated leads have equal scores. All 25 others have the address in Puerto Rico, a
  known difference.
- **A business with the defaults gets what it got before.** Rules of 0d5b39dde against the new ones, with a
  role added on the new side: 90 of 90 calls of `leads.test.ts` and 3,000 of 3,000 generated leads give the
  same assessment. The extraction's prompt is the same for all 3,000 settings.

## The tests

I broke the code in nine places and ran the tests each time. Eight were noticed: `accept` earning nothing,
the rule left out, the role read while off, offered while off (extraction tool, catalogue, reply tool), the
reply job not passing the settings, and a weight not switching the fact on.

One was not: reading the role after the budget. It only decides which of two reasons is given when both
turn the lead away. The code follows the source and the brief asks for no such test, so I left it.

## Also checked

- The two files outside "Owns" (`ai/reply/generate.ts`, `ai/reply/job.ts`) are needed: without them the
  reply tool would offer the role to every business. With the fact off its text and its list of facts are
  as before. It costs one small read per reply, and only when leads are assessed.
- No frozen contract file changed. No migration, no lead field, no screen. `THIRD_PARTY.md` and
  `docs/DECISIONS.md` say what was ported and what was not.

## Known limits, already in the builder's report

- The code checks that a quote is the customer's, not that the role follows from it. Only the prompt
  forbids guessing from a name or an address. This holds for a name and a service too.
- The AI does not ask who decides, so a business that requires the fact waits until the customer says it.

`docs/KPI_LOG.md` holds the three `kpi:ai` rows of this step twice, with the same values. That is harmless.

## Commands

- `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads/kpi.test.ts`: 2 passed.
- `decision-maker.test.ts` with `settings.test.ts`: 126 passed.
- The plan's list of existing suites: 61 files, 1,274 tests passed.
- `pnpm kpi:ai --gate`: KX1 20 of 20, KX2 19 of 19, KX7 12 of 12 (the rows this run wrote were removed).
- `pnpm check:no-crm-code`: ok. The `generateText` grep prints nothing.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
