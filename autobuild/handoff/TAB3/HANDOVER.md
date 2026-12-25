# TAB3: hand-over (kept current after every closed step)

Branch `claude/final-build-tab3-e`, chain E. The run is `autobuild/plan.json` and `autobuild/state.json`; `node autobuild/ab.mjs status` prints it. A new session: read this file, `autobuild/steps/TAB3-session.md`, the last part of `autobuild/steps/TAB3-notes.md`, then `node autobuild/ab.mjs takeover`, `start`, and a check-in of its own (`ab watchdog <id>`).

**25 December 2026, 11:20 UTC, 19 of 26 steps done**

- Merged: `main` b069e2035 (autobuild/reports/TAB3-merge-main.md), TAB1 whole, TAB2 up to its S11b.
- Closed since the take-over: TAB3S09c (platform tick 1,783 and 1,836 ms of 2,000; a round of the watch 9 ticks of 10), TAB3S09d (orders 530 and 610 point 3, reviewed on the stronger model), TAB3S10b (seven alerts, reviewed). TAB3S10a (staff procedures, reviewed, K2 100 %).
- Then in the order of the plan: S11 (being built), S12, S13; one pause with the merge of `main` (and of TAB2's closing, branch `claude/final-build-tab2-e`, when it is there); S14a, S14b (required reviews; the account's Fable usage was 79 % on 25 December, so `tab3-checks.mjs fable skip <step> <usage>` until the reset on 31 December 21:00 UTC, and the line in FABLE_OWED.md); S15, S16; closing by CHAIN.md step 6.
- When the last building step is reviewed, before S15: tell the chain session branch and head at once (chain F's TAB4 and TAB6 wait).
- What the next merge of `main` has to do is collected in TAB3-notes.md under "Notes of the track session in chain E": K1's fingerprint, what the hourly job says of an account that does not pay (order 684), tenant lock order, money digits, known reds of main.
- A full `pnpm verify` takes 50 to 56 minutes on this machine (limit 1,000 s, missed; the keeper's work). Never two vitest runs side by side.
- Parked in the middle of a step: its unfinished work is the patch `autobuild/handoff/TAB3/<step>.patch` (if there is one: `git apply` it on the head it names in its first line, then start the step's builder again with `ab next`). Without a patch the step begins anew.
