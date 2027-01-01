# TUI23: review of the plan

Three critics read the first plan (commit 984e08c44) on 30 December 2026: completeness (C1), steps (C2), model and cost (C3). Each finding was checked against the code. 42 findings: 40 applied, one applied in part (C2.15), one not needed (C3.13). Step numbers in this file are the new ones (21 steps).

## C1, completeness

- C1.1 MUST: applied. S09 adds the general option `poll: false` to `createRuntimeQueryClient`, honoured by `pollEvery` (`me`, computed values), with its own test and `gate client`; spec fact 17.
- C1.2 MUST: applied. Spec fact 16 holds the limits, also the three codes a person gets from one network, which the finding did not name; S04 plans a session kept for each worker, a customer of its own for each test that signs in or out, and a helper that stops before the limit. No limit changes.
- C1.3 MUST: applied. QU23.10 and S05: sign-out goes to `/signin?left=1`; there `portal.me` is not asked and nothing leads on, also after a reload; tests for each.
- C1.4 MUST: applied. QU23.5: `NOT_FOUND` or `TENANT_LOCKED` of `portal.me` or `portal.config` empties the caches and reads bootstrap again; S01, S05, S08, browser tests in S10 and S17.
- C1.5 MUST: applied. S18 owns `tools/accept/test/accept.test.ts`: one id added to the exact list, one line in `docs/DECISIONS.md`, no cap and no other limit touched.
- C1.6 MUST: applied as settled by the track session, not with a step in `ci.yml`: spec section 7, S20 (`docs/HUMAN_TODO.md` item 1, `docs/RUNBOOK.md`) and S21 say that the screens reach nobody until the hosting project exists and is deployed.
- C1.7 MUST: applied. QU23.16 and S08: `reference` without a name and `legalEntity` never show an id, for members as well; the seeded quote has an unreadable deal.
- C1.8 SHOULD: applied. QU23.21 and .22, S09, S10: the token stays until another link comes or its end has passed, with "Try again". The page cannot tell suspended from ended, so its sentence is true for both.
- C1.9 SHOULD: applied. Fact 11 corrected; texts are found by action, path and code (S12, S13), both meanings tested.
- C1.10 SHOULD: applied. A quiet line after 4 s of waiting (QU23.6, S01), scanned in S10.
- C1.11 SHOULD: applied. Fact 13 corrected; `verify` has a sentence for both causes; names stay listed and removable (S14, tested).
- C1.12 SHOULD: applied. S08: one answer of `portal.me` for session and runtime, a test counts one call in each period.
- C1.13 SHOULD: applied. Spec section 9 point 11: the welcome is a `text` block on the company's own home page; seed (S04), HOWTO and RUNBOOK (S20).

## C2, steps

- C2.1 MUST: applied, see C1.5.
- C2.2 MUST: applied as settled: spec section 10, "Whole verify": runs on GitHub, started and read by the track session, recorded in `autobuild/archive/TUI23/reports/TUI23-verify.md`; no line of a report stands in for one.
- C2.3 MUST: applied. `TUI23S-gate.mjs tests <file> …` fails on a missing file or one without a test, and stands in the gate of each step that makes test files.
- C2.4 MUST: applied. `TUI23S-gate.mjs kpis TUI23S21` runs K1, K2 and K6 with `--gate` and writes the three rows of the step.
- C2.5 MUST: applied. `pnpm i18n:test-language` in each brief that adds keys, `packages/i18n/test` in the gates of S05, S07 to S18.
- C2.6 MUST: applied. No gate runs two test commands at once; the helper `both` refuses them and stays for typecheck beside lint.
- C2.7 MUST: applied. S01's gate has `packages/server/test/design`, `test/branding` and `tools/build/test`, and S01 owns the line of `vercel.json` with its check and fixture.
- C2.8 SHOULD: applied. S11 runs all form tests of the blocks and `e2e/blocks-form.spec.ts`.
- C2.9 SHOULD: applied. `suite <seconds>` and `recorded <seconds>`: 300 s from S08 on, 200 s for the portal's half (S10).
- C2.10 SHOULD: applied. S08 and S09 run the whole suite.
- C2.11 SHOULD: applied. `apart` fails on changed spec files too, and the specs called unchanged are protected in every step.
- C2.12 SHOULD: applied. `expiredLink` in S04; the seed and its test belong to S10 and S17 too; `docs/BLOCKS.md` to S07 and S10.
- C2.13 SHOULD: applied. S03 and S04, S11 before S12, S17 and S18.
- C2.14 SHOULD: applied. All named files stand in `autobuild/archive/TUI23/steps/TUI23-fable-review.md`.
- C2.15 SHOULD: applied in part. S21 owns the row of `test:portal` and runs `report.mjs --extras`. `run.mjs --floor` is no gate: it asks about every suite and is red on main today, because the last whole `test:e2e` here ran into its limit. `recorded` holds the number of tests of this suite instead.

## C3, model and cost

- C3.1 MUST: applied, see C2.2.
- C3.2 MUST: applied. S21 has no whole verify and waits for none; the last run is on the final head, by the session. The rule is written in the spec instead of a pointer to the board.
- C3.3 MUST: applied. `models` is haiku, sonnet, opus; so a retry after BLOCKED and a third review end on opus.
- C3.4 MUST: applied. S02 on opus at high; the former S11 and S12 are one opus step, S14.
- C3.5 MUST: applied. The files and the 70 % rule stand in the Fable brief.
- C3.6 MUST: applied. The Fable reviewer has a brief of its own and runs single test files only.
- C3.7 MUST: applied. The script raises only the effort (`sonnet/high`) and checks no model; spec section 10 says how the session starts attempt 2 of a Sonnet step on opus at high. `max_attempts` stays 2.
- C3.8 SHOULD: applied. Two workers, kept sessions, a moved clock and a company of its own for what changes settings, planned in S03 and S04. The entry gets 1.5 times the measured time within the 351 s that are free; the four older extras keep their limits.
- C3.9 SHOULD: applied. The reviewer runs what they doubt or changed; whole suites, K1, K2 and K6 are marked "(gate)"; S19 records its suite through `accept:run`.
- C3.10 SHOULD: applied. S17 and S18. S18 is on opus, because it also repairs client and builder after scans and pictures.
- C3.11 SHOULD: applied. The seed is S04 on sonnet; address and links are one opus step. The change of bootstrap stays in S01: two fields and one moved function, read by nobody else (spec, section 9 point 12).
- C3.12 SHOULD: applied. S06 makes room of at least 1 kB before the first step that touches the client (tried: 1.71 kB by loading the PDF code of a page at the press); the base is a file the session measures anew after each merge of main.
- C3.13 SHOULD: not needed. `selftest` is the last entry of `tools/checks/index.json`, so `verify.mjs --only check`, which is in every gate, runs it already.
- C3.14 SHOULD: applied. Reports end with "For the documents", which S20 reads; folders were replaced by named files; S12 opens no board.
