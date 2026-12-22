# Pause brief: the coordination between the chains

Written on 22 December 2026 at 16:55 UTC by the owner's conversation "Multi-chain coordination
strategy" (second account, `session_01LiNex3GjNTZZi2XZJxnUDV`). This conversation is not a chain:
it built the rules between the chains (`autobuild/COORDINATION.md`, `autobuild/coord.mjs`). This
file may be deleted when work resumes.

## Why everything stopped

The owner, 22 December 2026, 16:46 UTC, in chain B's conversation (order 7 on the board; the
same words reached the first account at 16:33 UTC, order 6):

> pause all the sessions for now until I coordinate the work between the 3 accounts working on
> that repo and resume with a unique plan, create a brief that I can have there to let the
> coordinator know exactly where you are at and not loose or have to redo any work

This conversation stopped at once: it merges nothing, pull request 115 included, and it no longer
watches that pull request. Chain B switched off (did not delete) every scheduled task of the
second account, this conversation's two reminders among them.

## What is finished and in `main`

| What | Where | State |
|---|---|---|
| The rules between the chains | `autobuild/COORDINATION.md` | in `main` (pull requests 101 and 113), in force since 22 December by the owner's order |
| The board tool and its selftest | `autobuild/coord.mjs`, `tools/autobuild/coord.test.ts` | in `main` |
| The tracks of parts 40 and 41 in the shared catalog | `autobuild/tracks/part-40.json`, `part-41.json`, `parts.json` | in `main`; made from chain D's and chain E's own tables, to be checked by those chains |
| The owner's words and the choices made | `docs/DECISIONS.md`, section "Coordination of the chains" | in `main` up to pull request 113 |
| One line for every session | `CLAUDE.md`, section "More" | in `main` up to pull request 113 |

None of this has to be redone. A coordinator can use it as it is, change it, or replace it.

## What is open: pull request 115

Branch `claude/adoring-mendel-vby2j0`, not merged. It holds:

1. The board commands inside the "Check-in" bullet of `autobuild/CHAIN.md`, `CHAIN_C.md` and
   `CHAIN_D.md` (before, the note about the board sat only at the top of those files).
2. `autobuild/COORDINATION.md` section 5 and one line of `CLAUDE.md`: the owner speaks in one
   conversation; that session records the words on the board; every chain reads them within the
   hour and passes them to its running track sessions.
3. A repair of the board selftest, which ran out of its 5 s limit twice on GitHub beside the
   whole suite: the commands run in the test process, the long case is two cases, and the
   throwaway repository is built once. No assertion was removed and no limit was raised. The
   slowest case takes 0.6 to 0.7 s alone (1.6 to 1.9 s before).
4. This brief.

Checks: `verify` and `e2e` were still running on commit bc7d38885 (items 1 to 3) when the pause
came; their result is on GitHub under that commit. The commit that adds this brief ran no checks.
To land it after the pause: merge `main` into the branch, wait for `verify` and `e2e` green on
that head, merge. It is at the head of the lane; pull requests 116 and 117 (chain E) wait
behind it. Item 3 is worth landing early, because that selftest is in `main` and can turn any
pull request's `verify` red.

## The board at the pause

The board is the file `state.json` on the branch `claude/coord` (head f73688928). Read it with
`node autobuild/coord.mjs board`.

| Chain | Account | On the board | At the pause |
|---|---|---|---|
| A | first (limit reset Tuesday 16:00 UTC) | joined 16:12 UTC, by itself, 12 minutes after its reset | 10 tracks claimed; TINT and TINT2 held by order 5; its tracks and part 39 held by order 6 |
| B | second (reset Thursday 21:00 UTC) | joined 14:06 UTC | 10 tracks claimed; keeper of `main` |
| E | second | joined 14:06 UTC | 10 tracks claimed, T06D and T20C of chain B's list among them; pull requests 116 and 117 in the lane |
| C | third (reset Tuesday 21:00 UTC) | not joined | no commit from this account since 13:41 UTC |
| D | third | not joined | the same |

- Orders of the owner on the board: 7. Orders 6 and 7 are the pause.
- Lane into `main`: 115 (this conversation), 116 (TADL), 117 (TADT). Nothing lands during the
  pause.
- The board refuses to give away a track of a chain that has not joined (C and D) or that
  another chain has claimed. This was tried on a private copy on 22 December.

## Progress at the pause

From `node autobuild/coord.mjs progress` at 16:51 UTC:

- In `main`: 86 of 225 tracks. Left: 1,235 build steps, about 3.7 weeks of one account's weekly
  usage (3.4 to 4.1), or about 1.2 calendar weeks with three accounts at full speed.
- By account: first 209 steps left (0.63 weeks of its usage), second 420 (1.3), third 606 (1.8).
- One week of one account's usage builds about 330 steps (300 to 360), measured from the weeks
  in which the first account ran into its limit.
- Not counted: part 39 (design in pull request 50, no tracks yet), the screens put off until the
  mock-ups (`autobuild/UI_DEFERRED.md`), the owner's own list (`docs/HUMAN_TODO.md`).

## Known problems, for whoever resumes

- **`main`'s own `verify` is red at 6befe96f** on two time limits
  (`packages/server/test/feed/memory.test.ts`, `packages/server/test/request-path/request-path.test.ts`).
  Different files run out of time in each run since the suite grew to 57,620 tests:
  `packages/server/test/ai-eval/builder.test.ts` on pull request 115,
  `packages/db/test/contract/sql-isolation.test.ts` at 5.0 to 5.5 s a case against 5 s.
  Chain B, as keeper, has the list in its log and in `autobuild/PAUSE_BRIEF_B.md`
  (branch `claude/final-build-b`). Chain A's track TVSP2 (verify speed, 4 of 9 steps) is about
  this.
- **Chains C and D have not read the rules.** They get them the next time they merge `main`,
  or at once from one sentence in chain C's conversation: "Read autobuild/COORDINATION.md on
  main and join the board now, and tell chain D's session the same."
- **The accounts cannot message each other.** Only git is shared: the board is the one place
  all three can read and write.

## For a coordinator and a single plan

What exists already and can carry one plan, without new machinery:

- **The plan is the catalog**: `autobuild/tracks.json` and `autobuild/tracks/part-<NN>.json` in
  `main`. Each track names its part, what it needs first and its size in steps.
- **Who builds what** is on the board: `pass <track|part:NN>... --to <chain> --chain owner
  --order <n>` moves work, `hold` and `unhold` stop and release it, `away` marks an account at
  its limit.
- **Each chain's ordered list** comes from `next --chain <c>`: what another chain waits for
  first, then its own tracks, then help for the others.
- **One conversation is enough to direct all accounts**: `order "<the owner's words>" --chain
  owner` (`--scope <chain>` for one chain). Every joined chain reads it at its hourly check-in;
  the board shows how many orders each chain has read.

## To resume

1. In any one conversation, record the owner's word to resume:
   `node autobuild/coord.mjs order "<the owner's words>" --chain owner`, then
   `unhold` what orders 6 and 7 hold (`--order <n>` of the new order).
2. Switch the scheduled tasks of each account back on (chain B lists those of the second
   account in its brief).
3. Land pull request 115 as described above, or close it if the new plan replaces these rules.
4. Get chains C and D on the board (the sentence above).
5. Ask any session "how much is left": it runs `node autobuild/coord.mjs progress`.

Scheduled tasks of this conversation, switched off by chain B and not needed again unless work
resumes under these rules: `trig_01MhsmrfHYCtCJLoqWS34A7v` (re-check pull request 115) and
`trig_01EM7FDgABkk8T7nSzvuKehW` (are chains C and D on the board).
