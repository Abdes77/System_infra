# Runbook of the coordinator (first account)

State on 22 December 2026, 19:30 UTC. Rules between the chains: autobuild/COORDINATION.md on main. The board is the branch
`claude/coord`, written only with `node autobuild/coord.mjs ... --chain owner [--order <n>]` after `git fetch origin claude/coord`.

## What the owner asked of the coordinator
- One conversation is where he speaks; every account follows orders on the board (orders 8 to 11 are from 22 December).
- All three accounts at full speed; work passes to an account that still has usage.
- The first account coordinates and must never run out of usage: before he has used his one reset, never between 20:00
  and 10:00 GMT; after he says he used it, never until its reset (Tuesday 16:00 GMT). Then chain A's building stops and
  the two other accounts take its work.
- Fable only where it is required; the coordinator chooses the model for each job, nothing dearer than needed.
- While he is giving the plan: ask first when something is unclear. After he says "continue with this plan": no
  questions; record them for when he is back.

## Accounts
| Account | Chains | Weekly reset (UTC) | State |
| --- | --- | --- | --- |
| first | A | Tuesday 16:00 | running since 18:55; no five-hour limit any more |
| second | B (keeper of main), E | Thursday 21:00 | running; read the orders |
| third | C, D | Tuesday 21:00 | never joined the board; needs one pasted line in chain C's conversation after its reset |

Line for chain C's conversation: "Read autobuild/COORDINATION.md on main and join the board now, tell chain D's session
the same, then follow the owner's order 8 on the board (node autobuild/coord.mjs orders)."

## Holds that wait for the owner's word
T13B, TADP, TADA, TADX (order 8); TINB4, TKNW2, TSCH2, part 39 (order 6); TINT, TINT2 (order 5). TVSP2 was passed
from chain A to chain B (b claims it with `--order 8 --branch claude/final-build-tvsp2-b`).

## Chain A on this account
Chain session session_016VpDmofqeEMTHahKnhzyj4, check-in trig_019pUwX2b8YkLrGa6ebNnE4C. Running tracks and check-ins:
TINB2 session_016VpDmneYyxFyhp4iuMspVL trig_01Tc4C16toQr6oN8T4FjDCLB; TS6A session_016VpDmmYUaty63GoAJrArpd
trig_01GEmooSeNtKv1ofAj7M6RpH; TS10A session_016VpDmmSUvdwFYu7qaRSAy4 trig_01QEbNoF7AvBhJZKWtV5zFhA; TS7A
session_016VpDmm795ZB1KZbFQSyBGr trig_01Q2jrqxDaiCnYGoHEqMeK5n; TS9A session_016VpDmk2rLkBb6BY7pTjP86
trig_01P4JiBWKYyceY6BHvzSJovY; TS9B session_016VpDmm2L7CGB1ipcnLqRiv trig_01QDtfjgWZcRKucv1yNdjc1K.
Landing order: TINB2 (security point closed and reviewed first), TS6A, TS10A, TS7A, TS9A. Chain A also names the
isolation case that fails now and then. Other chain A check-ins stay off (list in autobuild/BRIEF_CHAIN_A.md on
claude/loving-knuth-flmax7).

## Scheduled tasks of the coordinator
- trig_01DdnWEqieqQFxzVL3pnNbAC "Coordinator watch of the three accounts": every 2 hours at :09, fresh session, Sonnet,
  read-only, messages the coordinating session only when something is wrong.
- trig_01MMeXeRjTxJNF6BJBP9nT2d "Usage guard of the coordinating account": hourly at :24, fresh session, Sonnet,
  read-only, alarm at 0.80 of the week or a fast rise. NOT YET PROVEN: its first test run was still looking for its
  tools at 19:25 UTC. If fresh sessions lack list_events and send_message, bind the task to a small standing session.
- Both send to session_016VpDmkshStw6cc2dZ2YMze: change that id in both prompts when the coordinating session changes.

## Reading the usage
`list_events(session, kinds ["rate_limit_event"])` on any session of the account that ran lately: in rate_limit_info,
`unifiedWindows.seven_day.utilization` (0 to 1) is the week of all models; `usageScopes.*.utilization` is a second meter
(scope 264d05e766ec, probably Fable's own). 22 December 19:16 UTC: 0.07 and 0.07; the week began at 16:00 UTC.

## On a usage alarm
1. By day while the owner still has his reset: tell him to use it. At night, or after the reset is used: go on.
2. Tell each running chain A session to commit a `PAUSE:` commit, push and stop; switch off chain A's check-ins, the
   chain session's included (order 11 allows it).
3. `node autobuild/coord.mjs away a --until <end of the night, or Tuesday 16:00Z> --chain owner --order 11`: the other
   chains take chain A's work at once.
4. After the owner says he used the reset: lower the alarm level in the guard's prompt to 0.70.
5. To come back: switch the chain session's check-in on; its first board command ends "away".

## Still to do when the owner says "correct the plan"
Write his corrections into docs/REQUIREMENTS.md and `OWNER:` lines of docs/DECISIONS.md; sort the remaining work
(unaffected, must change, waits for mock-ups); add parts for trials and offers, tests, websites, the assistant and the
self-improving automations; decide the model rules for the chains (the 9 December rule keeps Fable reviews for the end,
autobuild/FABLE_OWED.md); write orders 10 and 11 into autobuild/COORDINATION.md; lift or change the holds above.
