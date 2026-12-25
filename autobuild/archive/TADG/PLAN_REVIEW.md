# Plan review, track TADG

One round, 22 December 2026: three critics (A completeness and architecture, B step design,
C model, effort and cost), 40 findings. The decisions are the orchestrator's. The plan had 20 steps before the
round and has 23 after it.

- Remaining warning "the last step should be kind accept": the documents step TADGS16b follows the
  acceptance step TADGS16a, as `autobuild/CHAIN.md` step 3 orders and as T14C, T15J and T14U did; it only
  writes down the readings of TADGS16a.
- No step runs on fable, and `models` does not name it, so no retry can reach it. What Fable would have
  reviewed is in `autobuild/FABLE_OWED.md`, section TADG.

## A: completeness and architecture

Claims about Google were read again in the v26 discovery document, Google's proto files and its pages.

1. MUST, `upgradedTargeting` the wrong way round. Confirmed (definition and criteria page). Now `false`, always
   sent: `SPEC.md`, OP17, TADGS03c, TADGS07 with its generated test and reviewer list. If Google refuses false, the kind is refused.
2. MUST, Google widens the audience of Demand Gen ad groups. Confirmed (definition; Ads Help 10537509). `optimizedTargetingEnabled: false`
   always: `SPEC.md`, OP18, TADGS03c, TADGS08. `excludeDemographicExpansion` is not sent: it is ignored then.
3. MUST, a missing cost read as 0. Confirmed for metrics: `cost_micros` is `optional` in the proto file, so a zero is written; a row
   without it is unreadable (OP20, TADGS04b, TADGS11, TADGS12a). **Not applied to `amountServedMicros`:** that field is not
   `optional`, so a real zero may be left out, and throwing would make every new budget unreadable; a value too low only lowers the cap.
4. MUST, open points without an "if not". Branches for OP6, OP9 and OP19 (new: negative keywords on Demand Gen) are refusals, as proposed.
   **OP5 differs from the proposal:** leaving `PRESENCE` out gives Google's default, which also reaches people outside the places
   (Ads Help 1722038), so it is always sent, and a kind that cannot take it is refused.
5. SHOULD, cap too high for a first budget. Applied: without a budget `spentMinor` must be 0 (`SPEC.md`, TADGS11, TADGS14, notes).
6. SHOULD, a Performance Max ad found by its marker. Applied: kind `ad` searches the suffix (`SPEC.md`, TADGS03b, TADGS06).
7. SHOULD, TADGS15b enforces overtaken rules. Applied: `SPEC.md` itself is corrected (list under "Corrected in this run");
   the form key in `createLeadForm`'s request is excepted.
8. SHOULD, corrections do not reach the code builders. Applied: every code brief reads section 6 of the research document, which wins.
9. SHOULD, the same lead id by both ways. Applied: OP21, notes, a line for TADI.
10. SHOULD, shared budgets in `setBudget`. Applied: TADGS10, its reviewer's question, notes, `SPEC.md`.
11. SHOULD, `currency` unchecked in `sendResults`. Applied: refused per result as `currency_not_valid` (`SPEC.md`, TADGS11, TADGS13).

## B: step design

1. MUST, the KAD14 line is hidden by vitest's reporter for agents. Confirmed here with `packages/formula`; `--reporter=default` in the check and the briefs.
2. MUST, the full verify in TADGS16a's gate. Removed; the report line and the three phases stay.
3. MUST, nothing proves that every fixture is used. Applied: TADGS15a runs every file on disk and compares the count.
4. MUST, the test tools are frozen too early. Applied: not protected in the fixture steps; corrections only, each named in the report, checked.
5. MUST, 200 kB. Applied: 400 kB, compared after `biome check --write`. The named start types give about 140 kB (measured).
6. SHOULD, the tools can be loosened unseen. Applied: the "Fixture corrections" check watches the three files too.
7. SHOULD, path format. Applied: full path from the repository root.
8. SHOULD, cursor stages only in TADGS06. Applied: in TADGS03b.
9. SHOULD, the token rule contradicts the fixtures. Applied: the placeholder and two invented tokens are excepted.
10. SHOULD, TADGS03a too big. Split: TADGS03a tools, TADGS03b errors and reading; the old TADGS03b is TADGS03c.
11. SHOULD, TADGS12 joins unrelated risks. Split: TADGS12a figures, TADGS12b leads and notification.
12. SHOULD, the deletion check passes when git fails. Applied with a fetch.
13. SHOULD, two definitions of "full entry". Applied: one, in TADGS11 and TADGS13.
14. SHOULD, the version's end is fixed in a check. Applied: any day that stands in section 1 of the research document.
15. SHOULD, TADGS11 reads a folder it does not depend on. Applied: `getAccount`.

## C: model, effort and cost

1. MUST, as B2. Applied.
2. MUST, `import-start.test.ts` fails on a new test database. Confirmed by the orchestrator; every brief that runs verify names it and the remedy.
3. MUST, reviewers run a full verify. Applied: a line in every review section.
4. MUST, as B5. Applied, with the start types.
5. SHOULD, verify in documents-only steps. Applied to TADGS01a, TADGS01b and TADGS16b (lint and check stay).
6. SHOULD, sonnet for TADGS09, TADGS10, TADGS14. Not applied: they create or change what spends money, so opus builds them. The `why` texts are corrected.
7. SHOULD, merge TADGS02 or review it on opus. Kept separate, review opus/medium; TADGS15b may make `imports.test.ts` stricter.
8. SHOULD, TADGS01 too large. Split into TADGS01a and TADGS01b; only TADGS11 and later need the second.
9. SHOULD, Google's pages read six times. Applied: reviewers of code steps open a page only for a shape that is not confirmed, a correction, or a named point.
10. SHOULD, K6 and `accept:run` run twice. Applied: the builder runs each once; the gate compares the recorded results.
11. SHOULD, TADGS16a on medium. Applied.
12. SHOULD, repeated verify runs. Applied: at most two, then BLOCKED for an outside test that passes alone.
13. SHOULD, wait in calls of four minutes. Rejected by the orchestrator: the prompt cache here lives longer.
14. SHOULD, review of TADGS05 on medium. Applied.
