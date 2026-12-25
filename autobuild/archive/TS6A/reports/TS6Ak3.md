STATUS: DONE

# TS6A K3 against main

23 December 2026, branch claude/final-build-ts6a at 57b76fdc, base main 6befe96f, database erp_perf. No product code, test, limit or tool was changed.

## Result

**The track does not measurably slow K3.** The two "worse" readings came from the noise of this machine, which the comparison does not average out in 10 rounds. The final run says "not worse": 626 ms against 632 ms, ratio 0.991.

What this does not prove: that the cost is exactly zero. Over 64 rounds the reported total of the branch is 4.5 ms above main's, 95 % interval -11 to +20 ms. A real cost of up to about 3 % would fit these readings; the 5 % allowance or the 59 ms seen before would not.

## The readings that started this

| Run | Branch | Main | Ratio | Verdict |
| --- | --- | --- | --- | --- |
| 3 rounds | 753.8 ms | 706.6 ms | 1.067 | worse |
| 10 rounds | 741 ms | 682 ms | 1.087 | worse |
| 10 rounds, final, after this work | 626 ms | 632 ms | 0.991 | not worse |

The tool keeps only its last result, so the first two are no longer in docs/acceptance/k3-vs-base.json and have no row in docs/KPI_LOG.md. Weigh the final run together with the evidence below, not alone.

## Evidence

**1. Whole harness, both trees in worktrees, order shuffled in each round.** Reported total (`totalMs`), branch minus main, paired by round; intervals are 95 % bootstrap intervals.

| Batch | Rounds | Difference | Interval |
| --- | --- | --- | --- |
| 1 (two copies of each tree) | 16 | +27.0 ms | +0.1 to +55.5 |
| 2 | 32 | -5.3 ms | -27.6 to +16.1 |
| 3 | 16 | +1.5 ms | -31.7 to +34.4 |
| All | 64 | +4.5 ms | -11.4 to +20.0 |

Batch 1 alone looked like a real effect; batches 2 and 3 were run to test it and did not show it again. List p95 over all 64 rounds: 0.0 ms (-1.1 to +1.1).

**2. The check switched off, everything else kept.** The branch with `hosting.enter` taken out of the read prologue (32 rounds, in batch 2): with the check minus without it +13.0 ms (-11.5 to +36.4). Not distinguishable from zero.

**3. One process, one connection, the check switched per call, alternating, 78 timings each (mean, standard error).**

| Total | With `hosting.enter` | Without |
| --- | --- | --- |
| Count and sum by status | 549.2 ms (5.4) | 548.3 ms (4.8) |
| Count by month | 437.0 ms (4.6) | 426.5 ms (4.0) |

**4. New connections for each variant, the harness's SQL, 72 timings each (mean, standard error).** This finds a cost that stays in the backend after the first call.

| Total | With `hosting.enter` | Without | PL/pgSQL loaded, no check |
| --- | --- | --- | --- |
| Count and sum by status | 536.1 ms (5.8) | 535.4 ms (5.6) | 529.4 ms (5.1) |
| Count by month | 414.0 ms (4.3) | 413.1 ms (4.2) | 413.0 ms (3.2) |

**5. How often the comparison is wrong about one and the same commit.**

- Main against main through `k3-compare`, 10 rounds, twice: ratio 1.008 and 0.985, both "not worse".
- Two copies of main in batch 1, their labels swapped at random within rounds, 10 rounds drawn: "worse" in 20 % of draws, ratio 1.087 or more in 6 %. Two copies of the branch: "worse" in 5 %, 1.087 or more almost never.
- The level itself moves: single runs of main went from 806 to 511 ms within batch 2.

## Ruled out

| Suspect | Finding |
| --- | --- |
| Changed plan or lost parallel plan | Same plan with and without the call: parallel scan of `records_v2_p15`, 3 workers planned, 3 launched (`explain (analyze)`) |
| Settings or snapshot left by the function; PL/pgSQL library loaded into the leader and its workers | The library is loaded only with the call, but the times are equal (evidence 4) |
| Statement text, preparation | From the code and a log of the branch's statements: only the first statement of the transaction changed. The totals SQL is built in `packages/records`, which the track does not touch |
| More statements or transactions | The logged read sends the 2 statements KDB1 pins, then the store's own |
| Registry, `databases_list` or credential lookups | By reading the code: a database named in the environment gets its pool at once, with no registry call. Not timed on its own; evidence 1 includes it |
| Work in Node | Not timed on its own; evidence 1 includes it |
| Location of the tree (repository against worktree, same commit) | 48 rounds: +10.5 ms for the repository (-6.6 to +27.7). Not shown, not fully excluded; it would count against the branch |
| Run order | The tool alternates it; my batches shuffled it |

## What changed

- docs/DECISIONS.md: one line, `TS6A K3 against main:`.
- docs/acceptance/k3-vs-base.json and one row of docs/KPI_LOG.md, written by the final run. The tool named the row TS6AS13, the step now open.
- This report.

The isolation path is unchanged, so this work gives nothing new to review there. No test was added, since there was no repair.

## For the owner of the comparison tool

At 10 rounds and a 5 % allowance `k3-compare` can call one commit "worse" than itself on this machine. I left it as it is, as the brief asks. More rounds, or comparing the runs in pairs, would make it steadier.

## Commands

| Command | Result |
| --- | --- |
| `python3 arms.py base1,base2,head1,head2 16` (batch 1) | 64 runs, no error |
| `python3 arms.py base1,head1,head2+noenter 32` (batch 2) | 96 runs, no error |
| `python3 arms.py repo,head1,base1 16` (batch 3 and location) | 48 runs, no error |
| `python3 arms.py repo,head1 32` (location) | 64 runs, no error |
| `tsx tools/perf/micro.ts 80`, `tsx tools/perf/fresh.ts sql.json 24` (scratch copies) | evidence 3 and 4 |
| `node tools/kpi/k3-compare.mjs --base 6befe96f... --rounds 10` in a worktree of main, twice | exit 0, exit 0 |
| `node tools/kpi/k3-compare.mjs --base 6befe96fab74804e31a4403c2c526f53e54653ec --rounds 10`, final, once | exit 0, "not worse" |
| `pnpm check` | exit 0 (84 s), "check ok", 203 self-test fixtures ok |

Scripts, raw readings and logs are in /tmp/claude-0/s/231429757415/scratchpad/k3iso (not in the repository; lost when the container is cleaned). The harness copy in the worktrees differed only by lines that print every timing.

## Not run

`pnpm typecheck`, `pnpm lint`, the hosting, registry, tenant and write-path tests and the full `pnpm verify`: the brief asks for them when product code changed, and none did.

The four worktrees are removed and nothing I started is still running.
