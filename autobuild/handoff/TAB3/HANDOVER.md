# TAB3: hand-over at the park of 25 December 2026

**Taken over by chain F on 25 December, 18:04 UTC, on the copy `claude/final-build-tab3-e-f`.** Check-in trig_01Lu8qZNnid1SddqDMDCKQqW; reports go to session_016RdqYhGuzd8qWTWriut11c. What chain F does differently is at the end of `autobuild/steps/TAB3-notes.md` and wins over the lines below.

Branch `claude/final-build-tab3-e`, chain E. Written by the track session session_01LiNewyYEAuadggz98x8ksH for itself or for a stranger. The account is parked until the chain session writes after the weekly reset, Thursday 31 December, 21:10 UTC. If the board gives the track to another chain before that, this branch is not pushed any more: continue on a copy (COORDINATION.md section 2).

**20 of 26 steps done. Next: TAB3S12.** Nothing is unfinished, no patch is waiting.

## To go on

1. Read this file, `autobuild/steps/TAB3-session.md`, and in `autobuild/steps/TAB3-notes.md` the part "Notes of the track session in chain E".
2. New machine: `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`, then with `--target test` and `--target split`.
3. The same session: check-in trig_01UhDjh9gxTABYf1LNH7fato on again (update_trigger, enabled true). Another session: `node autobuild/ab.mjs takeover`, a check-in of its own, `ab watchdog <id>`.
4. `node autobuild/ab.mjs resume`, then `start`. Reports go to the chain session of chain E, session_01LiNex3EWvEKm6pVDSwp3dq (board, order 888).

## What is done and proven

- Merged: `main` b069e2035 (autobuild/reports/TAB3-merge-main.md), TAB1 whole, TAB2 up to its S11b.
- TAB3S09c: platform tick 1,783 and 1,836 ms (limit 2,000), a round of the watch 9 ticks (limit 10).
- TAB3S09d: orders 530 and 610, point 3, reviewed on Fable.
- TAB3S10b: seven alerts, reviewed. TAB3S10a: staff procedures, reviewed, K2 100 %.
- TAB3S11: KTB 7, 0 broken in 1,000 histories, 12 of 12 planted faults found. It found and repaired one fault of the product: two ticks at once, the loser failed instead of changing nothing.
- The last full `pnpm verify`: exit 0 in 3,475 s, on the code of TAB3S11. The limit of 1,000 s is missed; that is the keeper's work.

## What is left

S12 (KTB 8, KTB 9), S13 (attacks), then one pause with the merge of `main` and of TAB2's closing (`claude/final-build-tab2-e`, when it is there), S14a, S14b, S15, S16, closing (CHAIN.md step 6).

- **Reviews owed**: none until now. S14a and S14b are the required reviews of the guard: on Fable while the account's Fable usage of the week is under 70 %, else Opus with a line in FABLE_OWED.md (`tab3-checks.mjs fable on|skip|off`).
- **After S14b is reviewed**, before S15: tell the chain session branch and head at once; chain F's TAB4 and TAB6 wait for it.
- **In 'ready' also**: P7, P8, P9 of part 44, section 8.1, each with file and test (all given; the notes have the two remarks on P8); whether this track pages records by a time (none known).
- **Open and safe**: a tenant's test that ends as `changed_since` tells no staff member, and one tenant's silent watch raises no alert (both in the brief of S14a). A disk stall of more than 0.2 s late in a platform tick can still miss the 2 seconds. `KTB4 --part ask` has not been measured since index 4329 (S15 does it).
- **Red once by chance, not this track's, green on the second run**: packages/db/test/migrate/invalid-index.test.ts, "written with names in capitals" (5,286 ms of 5,000, in the gate of S11); packages/server/test/billing/revenue-webhook.test.ts, "Stripe that answers after 6 seconds, or slowly each time, holds an event for 5" (TAB2's, once in a full verify). Both go into the message "ready".
