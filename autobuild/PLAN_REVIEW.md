# Plan review of TBLK1, 29 December 2026

One round, three critics (opus, high), read-only; findings worked in by the planning agent after a check against the code.

## Completeness and architecture

1. MUST, labels and schema of params and args: applied (S05, S06, S07; `PartField`, DECISIONS line in S05).
2. MUST, the settings seam: applied (S07: `params?`, `status`, `error`, `refetch`, `sources`).
3. MUST, missing planned screens: applied after reading the branches (TUI04 four addresses, TPO1 `/posts`); route is 69.
4. MUST, "no request more" had no check: applied (S07 writes `packages/runtime/test/modules/cost.test.tsx`; gate, KB4, S09).
5. SHOULD, room for TBLK4's two procedures: applied (`catalogueProcedures` in S06, used by `call` in S07).
6. SHOULD, `toInput`: applied (S06 writes `toInput: true`).
7. SHOULD, host of a redirect: applied (`redirectHosts`, S05).
8. SHOULD, `confirm.typed` without `row`: applied (S05).
9. SHOULD, blocks and tables on running branches: applied as `expected` lines after reading the branches: TUI10 three blocks (stays), T15I, T18L, TADS, TADC one table each (TBLK12); table is 17.
10. SHOULD, narrower acceptance: applied; K1, K2, K3, K4 and K7 are run in S09.
11. SHOULD, merge base against `origin/main`: applied (S02 warns with both figures; S08 tells the chain session).

## Step design

1. MUST, times instead of content: applied (fingerprint in `tblk1.sh`).
2. MUST, `coord.mjs` and deleted files not seen: applied (the same fingerprint).
3. MUST, S10 refused a review fix: applied (compares with the state before the step).
4. MUST, `--count` could be missing: applied (S02, S09, test in S02).
5. SHOULD, the gate repaired a stale catalogue: applied (S06 checks first, then regenerates and compares).
6. SHOULD, registration of a check unproven: applied (S01, S06).
7. SHOULD, old or dead verify runs: applied (pid, new run by itself, path of the log).
8. SHOULD, two `ensure.mjs` at once: applied (a check of its own before the lanes).
9. SHOULD, install beside typecheck: applied (before the lanes, S05).
10. SHOULD, the trial could not run: applied (S08 installs, copies uncommitted changes, first runs without a case).
11. SHOULD, diff after main moved: applied (S08 uses the merge base).
12. SHOULD, "no request more": applied, as completeness 4.
13. SHOULD, tool timeout: applied (S01 to S09).
14. SHOULD, too many heavy commands at once: applied (S03, S04, S05: two lanes).
15. SHOULD, 70 s, not 60 s: applied (S01).

## Model, effort, cost and time

1. MUST, 5,400 s for verify: applied; S09's builder runs it to its end, the gate reads that run.
2. MUST, browser limits: changed; the suites run through `pnpm accept:run`, which holds the repository's 2,400 s and 566 s, and the gate reads the records, so each still runs once. A suite stopped on time alone is run to its end and both readings are reported; the same is allowed for the KPIs, since `kpi:k1` was last stopped at its 240 s on main.
3. MUST, "no limit is raised" was untrue: applied (now true).
4. MUST, shallow clone: changed; the clone was unshallowed on 29 December and `frozen.mjs --reviewed` exits 0. A note covers a new container.
5. MUST, review of S10: applied (opus, high).
6. MUST, S08: applied (opus, high).
7. MUST, S03 and S04: applied (opus, high).
8. SHOULD, S01 on sonnet: refused; `why` names the judgments the brief leaves open.
9. SHOULD, dead and old runs: applied, as step design 7.
10. SHOULD, the same check twice at the same time: applied after reading `tools/checks/index.json` and `run.mjs`: `pnpm check` runs selftest, frozen, imports, licences and both new checks in full with the same arguments, in the same gate on the same content.
11. SHOULD, lanes that disturb each other: applied, as step design 8 and 9.
12. SHOULD, S07 in turn: applied (one test command).
13. SHOULD, repeated tests: changed; only the time is corrected (75 minutes). Builders still run the package tests as often as before.
14. SHOULD, Fable: applied (note in the plan; S10 tells the chain session about TBLK2S11).

## Changed after the review, 29 December 2026

- The full verify of TBLK1S02 to TBLK1S08 runs on the committed code in a git worktree of its own while the step is reviewed, no longer in the main tree before the gate. The first run of TBLK1S01 had done 1,908 of 3,272 test files after 98 minutes and was cut off when the container stopped; its builder could only wait. Same command and tests, once per step as before; no step ends on a red, cut off, unfinished or missing run. This replaces "up to 75 minutes" (cost 1 and 13).
- From TBLK1S05 on the full verify of a step may be GitHub's run (order 1031 of the board, 29 December, 23:20 UTC): it covers the same tests and the browser suite, takes 20 to 55 minutes where this machine takes 116 to 123, and `publish` starts exactly one per step, after the review, on the reviewed code. The local worktree run stays as the other way. No step ends on a red, unfinished, cancelled or missing run.

## Warnings of `ab.mjs validate`

- No step of kind "harden": the track has no server code, no right and no tenant data; the reviewers of S01, S02 and S07 are told to break what they review.
- The last step is not "accept": documents follow the acceptance, as the spec's outline orders; they change no code.
- 30 December: the shell figure of S07 to S09 (346.25 kB) was main of 29 December plus 2 kB. Main itself is at 348.30 kB, so main plus 2 kB would be 350.30; the product's limit of 350 kB is lower and is the figure now. That limit is not changed.
- 30 December: TBLK1S09 shares the whole run of TBLK1S08 while the code is the same (orders 159 and 1123), and its gate gets the phase `check` for the records it writes.
