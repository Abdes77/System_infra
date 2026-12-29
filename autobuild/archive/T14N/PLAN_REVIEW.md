# Plan review of track T14N

Round 1 (22 December 2026): three read-only critics on Opus at `high` (A completeness and architecture, B step design, C model and cost). Each finding was checked against the
code. 38 findings: 33 applied, 5 applied in part with the reason (A9, A14, B10, C1, C9), none rejected whole. `node autobuild/ab.mjs validate`: valid, 0 errors, 1 warning (the last step is `docs`, as in T14F).
`S01` to `S05` are the briefs `autobuild/steps/T14NS01.md` to `T14NS05.md`; "script" is `autobuild/steps/t14n-checks.mjs`; "ruling" is a decision of the track session.

## Rules for the track session

The track session merges T14F. No brief waits for it or reports BLOCKED for it; `waits` in the gate is a guard only.

**When.** Only while no agent is running and no step is issued.

1. T14FS05 (built; its review is open): if `T14FS05: review` is on `origin/claude/final-build-t14f` before T14NS01 is issued, merge it first. T14NS03 then has nothing left to wait for.
2. Else before T14NS03: run `node autobuild/ab.mjs pause "merge T14F"` before the gate of T14NS02's review. `gate` still judges the step and closes it, and prints `paused` in place of the next step (read in `ab.mjs`: `emit`
   calls `nextAction`, which answers `paused` first; `pause` renews the guard). Merge, run the commands below, `node autobuild/ab.mjs resume`, `next`.
3. Before T14NS04 the same way, before the gate of T14NS03's review: T14FS06 and T14FS07 with its review. This merge changes documents, so T14NS04 then needs its own full verify.
4. If T14F is not ready, the run stays paused. Never issue the step to see whether the guard passes.

**How.** `git fetch origin claude/final-build-t14f`, `git merge --no-ff --no-commit origin/claude/final-build-t14f` (never a squash: `waits` reads the commit subjects). Conflicts today (`git merge-tree`): FABLE_OWED, DECISIONS, THREAT_MODEL, `state.json`.

| Files | Rule |
| --- | --- |
| `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` | our side, always (`git checkout HEAD -- <file>`); T14F's `state.json` would corrupt this run |
| `docs/DECISIONS.md` | both sides: the `- T14FS` lines and record lines under T14F's heading, ours under T14N's |
| `autobuild/FABLE_OWED.md`, `docs/KPI_LOG.md`, `docs/THREAT_MODEL.md`, `autobuild/UI_DEFERRED.md`, `autobuild/FINDINGS.md`, `docs/HUMAN_TODO.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md` | both sides, T14F's lines first |
| `autobuild/kpi.json`, `docs/acceptance/*` | T14F's side, except K1 and K2 of `kpi.json` when T14NS02 or T14NS03 measured later (our side); T14NS04 measures all of them again |
| `tools/contract-frozen.json` | either side, then `pnpm contract:record`; add the `merge of:` lines it prints |
| code and tests | both sides by meaning; a conflict in packages/records or packages/server/src/money is a change to isolation or permissions and gets an independent review of its own |

**After.** `node tools/checks/frozen.mjs`; `node autobuild/steps/t14n-checks.mjs surface`; `... waits <the steps just merged>` after the commit; `node autobuild/ab.mjs validate`; `node tools/verify.mjs --only typecheck`, `--only lint`,
`--only check`; when code came in, `pnpm test packages/server/test/csv packages/server/test/money packages/records/test/entity-field`. Then commit and push. `.tmp-k3.log` and `.tmp-k6.log` are never committed.

**K1 over its cap.** When the T14NS04 report has a line `K1 over its cap:`, pass it on word for word in the ready message, as missed.

## A. Completeness and architecture

- A1 (MUST) `for share` allows a deadlock: applied. Confirmed: `setDefaultEntity` holds the new default `for update` and then updates the old one; `for key share` conflicts with `for update` only among the locks used here, and the partial unique index
  makes `is_default` no key column. `updateEntity` takes `for update` first, so the fiscal lock holds. S01 (reader, `KN1 lock`), S02, S03 (`hardening race` with two entity fields), S05, script `docs`.
- A2 (MUST) the raise cannot audit the old value: applied by the order of the ruling (insert, else locked read, compare, update), with a test beside an open create (S02).
- A3 (MUST) a gate can pass without the proof: applied. Fixed title starts in S01 to S03 and `cases` checks with least counts for KN1, `numbering.test.ts`, `numbering-hardening.test.ts`, K1 and K2.
- A4 (MUST) new behaviour contradicts §6.8: applied by the ruling. §3.1, §3.2 and the one sentence of §6.8 change with one record line; the table of the SPEC names §6.8.
- A5 `{YYYY}` to `{FY}` repeats printed numbers: applied. `hardening year token` pins it and the remedy (S03), DECISIONS, HOWTO warning (S05, checked), "For the chain session" (S04).
- A6 a restore can freeze the wrong month: applied as a known limit with its remedy (S03 `hardening restore`, DECISIONS, threat-model row; S04, S05; SPEC).
- A7 = B5 nobody owns the export file: applied. `packages/records/src/entities.ts` is in S01's "Owns". The extended `patternPeriod` and `formatPattern` are exported already.
- A8 `more` and the bound: applied. Read access first, order fixed, `more` never depends on dropped rows, asserted in K2 case 7; `more` is recorded as going beyond the design.
- A9 the edge-day issue may name a hidden field: applied in part. The path is empty, as `checkRules` already does, not the numbered field's id: that field is hidden too when its date field is. The CSV dry run is not changed (it takes no number for any field); the difference is
  stated, and the import's row error is tested (S03).
- A10 a permanent number under a guessed company: applied by the ruling. Design 4.6 is silent (it asks a `required` field and calls `per` "the entity id, as for any `perFieldId`"). Left unnumbered, counted, logged once per run, numbered by a later fill.
- A11 any sentence passes K3 and K6: applied. Script `measure` takes a second reading by itself; over in both, the report line must hold both numbers, and the review of S05 rules on it. Tested in a scratch clone.
- A12 a company without a counter is not listed: applied. The current scope of every live company without a row, bounded.
- A13 the caller that omits the field's type: applied. `PatternRow.perType`, set by both callers; the obligation is in S04's line for part 15. The function cannot refuse a caller without it: T07D's own tests call it so.
- A14 the claim about country packs has no proof: applied in part. `KN1 packs` runs the three patterns and a mixed one through the parser and the schema. Not compared with the packs' validator in one test: `@erp/records` may not import it, and its own tests already refuse the mixed pattern
  (`packages/country-packs/test/validate-cases.ts`).

## B. Step design

- B1 (MUST) the waiting steps start by themselves: applied by the ruling: "Rules for the track session"; `pause` was read in `ab.mjs` and holds the next step back. The "Check first" lines are gone.
- B2 (MUST) K1 at its cap blocks acceptance: applied by the ruling (script `k1`, see C1 and C2). 229 s corrected to 235 s.
- B3 (MUST) the merge conflicts and nobody says how: applied (the table above).
- B4 (MUST) missing tests pass: applied with A3; K2 case 1 asks four cases.
- B5 (MUST) the export route: applied with A7.
- B6 (MUST) one statement cannot give both: applied with A2.
- B7 shared files with T14FS05: applied. S01 and S02 name them, "only your own lines"; T14FS05 is merged first if it lands in time.
- B8 where schema, policy and store come from: applied. `TenantContext`, the wider context type, the exemplar, the new error class for `mapped`.
- B9 the ordered key list: applied (S02 "Owns").
- B10 split T14NS02: applied in part, by the ruling: not split (one coherent set with an exemplar commit; a split costs another full verify, K1, K2 and review). The exemplar commit 1fed96384 and the reading ranges are taken.
- B11 `waits` and exact subjects: applied. A letter after the id is allowed, `blocked` refused; tested in a scratch clone.
- B12 false sentences in 24.7a: applied; the script checks that 24.7a names `legalEntity`.

## C. Model, effort and cost

- C1 (MUST) K1 will pass its cap: applied in part, by the ruling: no extra step. S02 uses light tenants and reports the seconds; S03 owns the cheaper setup of `isolation/part-14.test.ts`; script `titles` compares the case titles and the count of `expect(` with the file before the step
  (tested on the real file: 32 titles).
- C2 (MUST) a cap stop can never turn green: applied. Script `k1`: `accept:run` first; stopped by its cap only, one complete `pnpm kpi:k1 --gate` counts, and the report needs the fixed line. `acceptance` accepts nothing else. No other suite has the rule.
- C3 (MUST) BLOCKED as the planned outcome: applied with B1. By the ruling T14NS03 waits for T14FS05 only.
- C4 (MUST) cheap checks after 50 minutes: applied, in the order proposed.
- C5 `test:legacy` too wide in S02: applied (the narrow command); S01 and S03 keep the full one; order K2, K1, legacy.
- C6 a repeated full verify: applied. `verified T14NS04` accepts T14NS03's run on the same tree; typecheck, lint, check and the KN1 file left its gate.
- C7 the frozen suites twice: applied. `tools/contract-pending.json` is `[]`; `verified` is the proof.
- C8 K2's cap of 100 s: applied (seconds in the reports, one setup per file, named in S02 and S04).
- C9 two flaky checks: applied in part. Both are named in the gate notes. The names of the failing tests are not to be found: T14F's gate log is not in git, and its report and FINDINGS do not hold them. A builder who sees one fail writes its name down.
- C10 reading lists without ranges: applied.
- C11 the wait loop: applied (240 s a call).
- C12 verify times: applied (1,500 to 1,900 s; one repeat, then the track session).
