# The keeper of main: hand-over of 2 January 2027

For the chain that goes on as keeper on 5 January 2027. The duties are `autobuild/COORDINATION.md`, section 4. This file says only what stands today. Where it and the board differ, the board is right.

## State

- main is 9b0cbaafe0; its `ci` run 53277886265 is green.
- Pushed, each read by an independent Opus agent, given to chain F's chain session for its bundle, not in main when this was written: keeper-81 (1b0df99c2d), keeper-82 (005e4e35dc), keeper-83 (792a973c40), keeper-84 (ea29b07f50), keeper-85 (6450c5cce9), keeper-86 (the head of `claude/chain-f-keeper-86`, which holds 81 to 85 too). Look with `git merge-base --is-ancestor <head> origin/main` which have landed.
- No repair is half done. Repairs never merge themselves: the chain bundles them.

## What runs by the clock

| When (UTC) | What | What the keeper does |
|---|---|---|
| minute 23 of every hour, in practice a few times a day | `generated-migrations` | red: read the job. It reaches the hosted database |
| 05:41, in practice up to seven hours later | `slow-tests`, parts `unnamed` and `suites` | red or cancelled: repair the cause |
| the 24th of a month, 03:17 | `finder-catalogue` | red: repair the cause |
| each push to main | `ci` | red: repair the cause at once; nothing is merged on a red main. Its job `migrate` reaches the hosted database too: when that one is red, look first how far the migration came |

The keeper's own hourly check-in of chain F is off. Set one for the new keeper's session if it works alone. Each round: the runs of main, the last `slow-tests`, the orders and findings on the board (`node autobuild/coord.mjs`).

The slow run 53298493953 (2 January, on main) is red in three intake tests. The cause is known and repaired in keeper-85; run 53304515200 on that branch is green in both parts. Until keeper-85 is in main the nightly run can be red there again: that is no new fault.

## Reds that came by chance, and where they stand

| Test | Cause | State |
|---|---|---|
| `e2e/second-factor/a11y.spec.ts`, "setting a password" | pressed "Send code instead" of the page before | keeper-86 |
| intake tests of `slow-tests`, at their `vacuum` | too little shared memory in the container | keeper-85 |
| `files-work.test.ts` (leads), K2 invoicing matrix case 6 | read by the clock; an older transaction held the feed | keeper-84 |

A red of one of these on a branch without the repair needs no search. Not repaired, seen as weak by reading only, never red on main as far as known:

- `packages/server-admin/test/restore/swap.test.ts:942` waits for the feed up to 10 s in a case with no limit of its own.
- the "sync-burst" case of totals-sync (120 s), `restore-loop-race` (10 s), the 100 rounds of `payments-cancel.test.ts`, and ai-business "takes 50 prices": time limits that a busy machine can reach.
- tests that roll back planted companies as the migrator can be slow for the reason keeper-84 names.
- many tests of `apps/client` open the router and do not wait for the chunk of the page.
- intake's decide step: `chain-f-repairs-19.md` beside this file.

A red is never repaired by a longer time limit, a retry or a weaker test. Since keeper-86 a red browser job prints the page of each failed test at the end of its log ("The page when it failed"); the words of fields and codes are left out because the logs are public.

## Open findings of the keeper

In `autobuild/FINDINGS.md`, whole there:

- **F-KEEPER83-1**: two staff pages read every active company's whole configuration. Due before the platform has 500 active companies. The plan, one grouped read, is in the finding. A new read across companies is tenant isolation: independent review.
- F-KEEPER65-3: a name can stay at the hosting with no row of ours. By hand today (`docs/RUNBOOK.md`); the job that compares the two lists is not ordered.
- F-KEEPER49-1 and F-KEEPER49-2: low, a held deletion with an open refund, and prepaid advertising money that arrives late.
- F-KEEPER59-1 (belongs to KEEPER-PLANS-1), F-KEEPER57-2, F-KEEPER68-3, F-KEEPER79-1: low.

## Readings owed

`autobuild/FABLE_OWED.md`, two rows: "F (keeper)", keeper 80, and "Keeper repairs 2", of which the cuts to K2 and the worker rule are left. keeper-81 to 86 add none; each was read by an Opus agent that did not see the work.

## For a release

- `autobuild/COORDINATION.md`, section 4, still names chain B, whose cloud environment alone reaches the hosting. A failed deployment that needs the hosting itself goes to a session with that environment.
- Platform migration 6012 (keeper-80, in main) runs before the servers of that build.
- On the hosted main database migration 6192 works only after the owner role's statement of `docs/HUMAN_TODO.md`, item 3.1. Whether it has been run was not checked.
