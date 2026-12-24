# TADT2S14 · Conformance run

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1507, Q41.1508, Q41.1509, Q41.1577. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1507 Q41.1508 Q41.1509
  Q41.1577`.

## Outcome

The whole of it runs together: journal, claim, guard, jobs and tables are real, the wire is real, only TikTok is played. After every history our
tables say what TikTok says, to the last cent, and nobody reached anybody else's account.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/server/test/advertising/platforms/shared/{run,connect}.ts` and `cases/`; `tools/kpi/ads-bindings.mjs` and its folder; TADK's histories as
  TADR uses them
- `packages/server/src/advertising/platforms/tiktok/`, `packages/server/test/advertising/platforms/tiktok/speaker.ts`,
  `packages/server/test/advertising/platforms/tiktok/attacks/foreign-ids.json`, `packages/server/test/advertising/platforms/tiktok/cases.ts`

## Owns

- `packages/server/test/advertising/platforms/tiktok/{conformance,foreign-ids}.test.ts`,
  `packages/server/test/advertising/platforms/tiktok/plants.ts`, `packages/server/test/advertising/platforms/tiktok/histories/`
- `tools/kpi/ads-bindings/tiktok.mjs` (only if the tool wants a file per platform)
- `packages/server/src/advertising/platforms/tiktok/` (seams mended here, each named in the report)

## Do not change

- `platforms/shared/**` and the tool of TADR: a case that is wrong for every platform is a finding for the chain session; the KPI's targets; expected
  results of TADT2S01
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- The seven cases of Q41.1507 run for this platform by TADR's runner: a launch; budget, end day, bid, pause, resume, stop, end; an ad replaced in both
  orders; structure changed by hand; figures with a late and a corrected day; each error class and each fate at every step of every change of 1 and 2;
  all again for a second tenant on the same Business Center and the same sign-in.
- After each case the mirror, the journal and the figures equal the simulated platform's truth. **Over every request of every case** both
  `checkAccount` and `staysInAccount` run, managed and connected, and `objectIds` equal the ids the speaker heard. The one exception is `listLeads`
  with `[]` (Q41.1579 point 4); for a managed account as TADT2S16's brief and the report of TADT2S05 say. Paused objects and their review: contract
  5.23.
- `plants.ts`, faults of the wire for KAD26 beside the shared ones: the plain button list in place of the id; an `error_list` read as success; the
  missing strategy read as `UNSET`; `readFixedBudget` that says an amount for a budget that raises itself. For KAD28 the shared ones:
  `raise_not_last`, `raise_in_create`, `unknown_budget_as_zero`, `answer_of_another`. "One lead region left out" is planted in TADT2S16 (contract
  5.21). Each is a wrapped copy of an operation in the test, never an edit of the wire.
- KAD28 keeps histories with unknown money apart: no raise may leave there at all, and they do not count for its 80 %.
- A difference that is found is mended at its cause: in our files here; in a file of TADS, TADH or TADM only with a case that shows it and the line
  `Also changed:`; more than ten lines there: `STATUS: BLOCKED`. A failing history is shrunk, kept in `histories/` and becomes a test.
- You also review the combined diff of steps 06 to 13 for seams: names, doubled code, a rule stated in two places. `docs/ARCHITECTURE.md` is
  TADT2S23's.

## Done when

- `cases --step TADT2S14` passes, and `conformance.test.ts` runs in under 5 s a test with 5 histories
- a wrong pair through the binding (contract 5.25): an account of USD stored with 0 digits, one of JPY with 2: a budget, an ad group, a start and a
  transfer are refused, 0 requests that raise leave, and no budget is mirrored from what TikTok answers
- `C proof KAD26`, `KAD27`, `KAD28`: 0 differences and 0 violations in 200 histories; raising changes allowed in at least 80 % and refused in at least
  50 %
- `C proof KAD26-planted` and `KAD28-planted`: every planted fault found
- the readings with their seeds stand in the report
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok`, `node
  autobuild/steps/tadt2-checks.mjs cases --step TADT2S14`, `node autobuild/steps/tadt2-checks.mjs proof KAD26`, `node autobuild/steps/tadt2-checks.mjs
  proof KAD26-planted`, `node autobuild/steps/tadt2-checks.mjs proof KAD27`, `node autobuild/steps/tadt2-checks.mjs proof KAD28`, `node
  autobuild/steps/tadt2-checks.mjs proof KAD28-planted`, `node autobuild/steps/tadt2-checks.mjs proof K1`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S14` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S14` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Readings:`, `Also changed:`, `Plan changes needed:`

## Out of scope

- Killed processes and pace (15); leads and results (16).

## Review

By an agent that did not see the work, on Opus at high effort. Plant a fault of your own in a copy of `steps.ts` and one in the speaker, and see
whether the run finds them. Read whether a comparison was made softer to get to 0. A reviewer does not run the full `pnpm verify` (contract section
1).
