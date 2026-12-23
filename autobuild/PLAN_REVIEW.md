# Plan review, track TADC

Round 1, 23 December 2026. Read by three critics on Opus at high effort: A completeness, B step design, C model and cost. 43
findings; the decisions are the coordinator's, the work the planning agent's. "D" is a default of
`autobuild/steps/TADC-common.md` section 4. After it: 29 steps, 9 free (before: 32 and 11).

## Decided by the coordinator

- A and B are accepted whole. C15 (Fable reads the nine requirements earlier) is no step: critic A read them, round 2 reads them again,
  Fable reads them at TADCS12b as the spec says.
- The changed key, the extra columns and tables in 4160 and the consent job under `core` are fine. `tieConversion` in TADS's `callWire` is
  asked of the chain session; the default (TADCS10b does not start without it) holds.
- From the second attempt on every build runs on Opus; no attempt goes to Fable by itself.

## A. Completeness

- A1 applied. D5: every gap empties `people_done` and `people_cursor` with the cursor (09b `onGap`, 09c, 09d); 12a claims nothing on a gap or
  with a feed not read to its horizon. Cases in 02a, facts in KAD5 and KAD36.
- A2 applied, seen in `records-import-sweep.ts` (30 days). D28: table `ads_result_imports`, copied daily under `core` and before a page is
  judged; kept as long as the settings row.
- A3 applied. D29, 12a and 13b. `not_qualified` and good again keeps its instant, because it is the first by definition; a made-up
  `qualified` row not sent yet moves with its `won` (column `made_up`).
- A4 applied. D14, 09c: `roleFor`; no role that fits: again every hour with alarm; with one, "not found" means gone.
- A5 applied. D30, 09a, 09c; the gap that is left is in TADCS17b and `41-TADC-1`.
- A6 applied. D27, 09b, 09d; generator of KAD5 in 16a.
- A7 applied. D15, 10b, 12a; cases through the real door at Google and LinkedIn.
- A8 applied. D31, 04 (`nextLook('transient')`), 05a, 12b; the outage in KAD5 and the simulator.
- A9 applied, and stricter: D32. Google's `listConversions` asks for `type = UPLOAD_CLICKS` only (`packages/ads-wire-google/src/conversions.ts` on
  TADG's branch), so it never shows the customer's website conversions and an empty list proves nothing. In a connected Google account
  `qualified` always goes to staff, who pick one of the list or "make ours" (`new`, column `chosen_at`).
- A10 applied. D33, `adGroupUnknown`; the simulator judges by the campaign of the click, also when we do not know it.
- A11 applied. D34, 13a.
- A12 applied. D35, 09d, 14a; column `lead_shape`.
- A13 applied. D36, 09d.
- A14 applied. 03 has all named columns. Found besides on rereading the later briefs: `claim_id` (an attempt taken back could let a late
  record match again), `alarmed`, `daily_cursor`, `made_up`, `chosen_at`.
- A15 applied. D37, `originCountries` in `LeaveInput`, 02b, 04, 09a.

## B. Step design

- B1 applied by C11.
- B2 applied: `decidedBy` in `doubt.json` (02b); 04 runs the rows of the rules, 12a those of the claim, both counted.
- B3 applied, 09b.
- B4 applied: `scope` refuses the frozen files to every step but the one that made them, whatever "Owns" or a report says; tried.
- B5 applied: `protect` lists only paths that exist when the step is issued; section 6 says that 02a is committed before 02b is issued.
- B6 applied with A14 (`missing_since`).
- B7 applied: 05a stands on 04; `attempt` is the number of counted claims, this one included.
- B8 applied: `attacks` runs the test files that name the cases, comments left out, and compares the ids `resultAttack` served; tried with a
  skipped test, a comment and a good one. KPI files are not counted: a case has to be a test.
- B9, B10, B11 applied (09b, 10a, 10b).
- B12 applied: 09a runs `attacks --free`; a case can be moved only to a step with a star.
- B13 applied, section 6.

## C. Model, effort, cost

- C1, C7 applied: section 1 and every brief. `save` writes the line `Verify:` for one id too and wants a report that says DONE.
- C2 applied: section 6, `since-review` and `late-review`; asked in the gate of TADCS17b. `correct.ts` was read by no Fable review, so the
  late one is held whenever that file exists.
- C3 applied. C4, C5 applied: batches in section 6.
- C6 applied: TADCS00 is gone; `chain.test.ts` in 09a, doubled helpers in 12c.
- C8 applied: `kpi <name>`. Each measurement is a file of its own that the frame finds by name, so that adding KAD36 does not void the
  reading of KAD5.
- C9 applied: TADCS18 is part of TADCS17b. C10 applied: 08 beside 09c, 09d beside 10b, 07 alone. C11 applied: one TADCS04.
- C12 applied: `models` without `fable`; the three reviews are written as Opus, high; brief and section 6 say Fable.
- C13 applied: no `pnpm test packages/db` in 03 and 07; no isolation folder beside K1 in 15; `isolation/jobs.test.ts` in place of K1 in 09c,
  09d, 13a. K1 stays in 03, 10b, 12a, 12b, 15, 17b, and in 07, whose new platform functions the spec's step outline proves with it.
- C14 applied: `names` and `provides` print the few lines a builder needs; no brief sends anyone into the whole docs/DECISIONS.md;
  CHAIN_C.md and CHAIN_E.md are out of 17b's reading.
- C15 not taken (above).

# Round 2, 23 December 2026

Read by one fresh critic on Opus: `TADC-common.md`, 02a, 02b, 03 and `tadc-checks.mjs`. Ten findings, all accepted. The coordinator also
confirmed A9 as built: `qualified` of every connected Google account goes to staff.

- 1 applied, checked in the wires: `transient` is `unknown` in all five, `billing` is `not_applied` but at Meta. D31 goes by the outcome and has a table of
  expected ends; D11 has the two causes; `doubt.json` has cause and attempts; 05a, 12b and KAD5 follow. Added: after an `unknown` answer a run claims
  nothing more of that account, else an outage would make every due LinkedIn result `unsure`.
- 2 applied. `people_shape`: three types with their fields, compared in the scan and in `lookAtBatch` (D35, 03, 09d, 12a).
- 3 applied, 02b, 12a.
- 4 applied. D38, 11, 12a, 02a, 02b. The 24 hours count from the instant `readyAt` gives the `won` row, so no column is needed.
- 5 applied. `sale_hash` (D1, D2, 03, 09d, 13a); a row of either kind blocks both, because a `won` alone could not follow its erased `qualified`. Deleting a row does free case (a) again; safe way taken: rows with `record_id` null go 25 months
  after the **later** of `won_at` and `erased_at`. Copies are kept 30 days (`tools/backup/live.mjs`), so no restore reaches behind that.
- 6 applied, 02b. 7 applied: D33, 12b, 13b, 14b, 16a. 8 applied: 03, 09a, 13a. 9 applied: D27, 09b, 09d.
- 10 applied, 02a: section 5 in its reading, every member of the input in a case of a free step, and the reviewer checks that.
