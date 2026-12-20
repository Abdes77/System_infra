# Plan review of track TFX1

Round 1: three critics on opus at high (completeness and architecture, step design, model,
effort and cost; Fable waits for the owner, 9 December 2026). The planning agent applied the
findings below; `node autobuild/ab.mjs validate` is valid with 0 errors.

## Applied

1. MUST, the gate's rerun counts a pass as "flaky" and breaks "20 in a row": every proof runs
   through `autobuild/steps/tfx1-proof.mjs proof`, which leaves a marker keyed to HEAD, the diff
   and the untracked files on any failure and fails at once on a rerun of the same tree; TFX1S07
   also fails when `autobuild/state.json` lists `flaky_checks` for a TFX1 step (`tfx1-proof.mjs flaky`).
2. MUST, proofs where the flakes never showed: every proof runs with `--load` (`pnpm test
   packages/server/test packages/db/test` in the background, restarted until the proof ends, its
   exit code ignored, the file under proof excluded); the browser proofs too (on `erp_test`, the
   browser suite on `erp_e2e`), timeout 3600 s. Every repair brief asks for the failure reproduced
   on the old code (command, runs, failures, message), and has a "For the reviewer" section: put
   the old code back, confirm the reproduction fails, restore, run one proof under load.
3. MUST, cases and assertions kept: `tfx1-proof.mjs kept` compares each owned test file with its
   version before the step (or before the track): case count, every title, `expect` count; the
   facts of `units.test.ts` (limit, operations, seed, title, `expectExactClosure(db)` inside the
   loop) and `ping.test.ts` (its three bounds); every string of the sink search of `leak.test.ts`.
   Proven by planted faults while planning.
4. MUST, grep holes: `tfx1-proof.mjs loosen` classifies added lines by path (e2e, tests, src and
   tools); the `timeout: 30_000,` exemption is for `units.test.ts` only; it catches `}, 60_000)`,
   `{ timeout }`, `vi.waitFor(fn, n)` and options, `setDefaultNavigationTimeout`,
   `describe.configure`, sleeps, retries and delays in `src`; it passes `idle_timeout:`,
   `connect_timeout:`, `.end({ timeout`. It reads every added line of the step, so tests TFX1S01
   adds under `packages/` are covered.
5. MUST, TFX1S06 (was S04): no case runs `checkReport()` on the repository (a check refuses it);
   the temporary-folder cases stay; `report.mjs` runs in TFX1S07 and TFX1S08; the report carries
   "run report.mjs in every docs step" for the chain session.
6. SHOULD, split: ping (TFX1S02), units (TFX1S03), cron (TFX1S04), isolation-probe and leak
   (TFX1S05), each with its own proof; reviews on opus at high by an agent that did not see the
   work, as for every review; TFX1S03 and TFX1S05 are the ones the rules require (permissions,
   isolation, secrets) and owe a Fable line.
7. SHOULD, owns: TFX1S03 may change `tools/db/global-setup.mjs`, `tools/db/prune-test-tenants.mjs`,
   `packages/db/src/**` (write path, pool, `testing.ts`) with a test; a frozen contract change is
   ruled out in this track (BLOCKED with the clause). TFX1S01 lists `codeFor` in `e2e/helpers.ts`
   as a lead. Repair steps protect `tools/**` (TFX1S03: all but its three `tools/db` files) and
   `.env.*`; `tfx1-proof.mjs owned <step>` refuses a changed file outside the step's paths
   (plus product-bug paths, its report, `docs/DECISIONS.md`, the KPI files).
8. SHOULD, TK4: TFX1S02 and TFX1S04 fetch `origin/main` and read what TK4 merged into their files
   before repairing; TFX1S07 reports whether TK4 merged without QK4.6 (`blocks-actions.spec.ts:61`).
9. SHOULD, TFX1S08 has `depends_on: []` (last by order) and writes from the reports that exist.
10. SHOULD, TFX1S08 adds the TFX1 rows to `autobuild/FABLE_OWED.md` (TFX1S03, TFX1S05, and any
    step that changed isolation, sign-in or permissions code) and the `docs/DECISIONS.md` lines of
    the departures from the spec; both checked by grep. The file is the build's one owed list
    (it already holds the whole build's table), so the rows go into it rather than a second file.
11. SHOULD, TFX1S01 at high; its builder runs the per-test `-g … --repeat-each 20` proofs, the
    whole-file proof is the gate's; the brief notes the board's `pageSize` 200 (repeats at most 24).
12. SHOULD, TFX1S07's builder runs only the short commands; the long proofs run in its gate and
    write `.tmp/tfx1-accept-*.log`, which TFX1S08 reads.
13. SHOULD, timeouts: K1 and K2 600 s, the accept test 300 s.
14. SHOULD, base diffs: step guards read the step's own work (tree against HEAD, untracked files
    included); the track-wide guards read `git log -p --no-merges <plan commit>..HEAD` plus the
    tree, so `main` merged into the branch is never flagged.
15. SHOULD, waiting in vitest: TFX1S04 and TFX1S05 say to await the write's own promise or
    handle, and allow polling only as `vi.waitFor(fn)` or `expect.poll(fn)` with their defaults
    (1 s ceiling); the guard refuses a number or an options object. The `e2e/README.md` line of
    TFX1S08 is required only if TFX1S01's report says `Generalises: yes`.

## Rejected

- Moving TFX1S01 after the other repairs: the chain session asked for `e2e/blocks-board.spec.ts:68`
  first because it turned `main`'s browser job red, and no step depends on another, so TFX1S01 stays first.

## Validate warnings

- No step of kind `harden`: a repair track with no new surface; the security-relevant repairs
  (TFX1S03, TFX1S05) have independent reviews and run K1 and K2.
- The last step is `docs`, not `accept`: `autobuild/CHAIN.md` puts the documents after the
  acceptance run; TFX1S08's checks include the report check.
- Milestone M1 has six steps and no `integrate` step: the repairs are independent of each other,
  and TFX1S07 runs them all together (every proof under load, verify, the browser suite, K1, K2).
- Replan (9 December, after TFX1S01a): M1 now has eight steps (TFX1S01c added), still without an
  `integrate` step for the same reason. TFX1S01b's brief is over 140 lines because it now holds two
  tests of one cause family (the board block's keyboard drags, crm :81 and board :88) in two
  parts, each with its own report line and check; splitting them would make two agents read the
  same sensor code and leads, and crm :81's cause is :88's first lead.

## Deviations from the spec's step outline

- Eight steps instead of three: the server tests of the spec's table had no step; ping and units,
  cron and the probe and leak tests are split so that a blocked repair does not lose another;
  `report.mjs`, the acceptance and the documents are separate steps.
- TFX1S01 runs at high (outline: medium) and TFX1S03 at high (the planning measurement showed a
  database performance problem); TFX1S02 stays at medium.
- The finding's `tools/accept/report.mjs` is `tools/checks/report.mjs`; it exits 1, not 0; the
  checker is right and QFX1.3 is met by adding the missing `kpi:jobs` row.
