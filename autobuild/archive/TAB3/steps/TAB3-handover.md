# TAB3: hand-over at the pause of 24 December 2026

Written by the track session (session_016VpDmmoYh1MG3Pqa9udGgg) for itself or for a new session on this branch. The account pauses at about 08:30 UTC until 29 December.

**Since then** (24 December, evening): `main` is merged up to b069e2035 (as dcf8366bc, 72a6fb265 and b069e2035), with TAB7, all of TAB1 and `staffTenantDb` (autobuild/reports/TAB3-merge-main.md). Of the lines below only TAB2's closing (branch claude/final-build-tab2-e) is still to be merged, before S14a.

## Where the track is

- 15 of 23 steps done, each gated and pushed: S02a, S02c, S03a to S03c, S01, S04 to S07 (S07 with the required review, on Fable, nothing high), S08a, S08b, S09a, S09b.
- Merged in: TAB7, TAB1 up to 936058acf, TAB2 4d5f72dd1 and its S11b af7090a31. Not merged: `main` after 869ea4c4 (TAB7's part of it is in), TAB1 after 936058acf (its closing, 11f972ad9: staff access through `staffTenantDb`, the log row before the tenant is opened), TAB2's closing (S12).
- The run is paused (`ab.mjs pause`). No step is issued and no agent runs.
- `autobuild/state.json` counts the steps of the old S14; the plan has S14a and S14b now, so **`ab replan` comes before `ab resume`**.

## The last full verify is not green

`pnpm verify` on 6e82c5ab2 (07:30 to 08:01 UTC): **exit 1** after 1,897 s. 65,822 tests passed, 48 skipped, one failed: tools/db/prune-test-tenants.test.ts, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)", timed out at 120 s. Alone right afterwards the file passes (40 of 40, 27 s). This track changed nothing in tools/db, but the same file timed out once in the first verify of TAB3S07 too (that report does not name the case). Look for the cause before the next step, do not just run it again: it deletes tenants while other files run, so a lock is likely, for example a long open transaction of an experiments test, or the `for key share` on the tenant in 4323. `pg_locks` and `pg_stat_activity` during a run of tools/db beside packages/server-admin/test/experiments would show it. No timeout is raised.

## What to do first, in this order

1. Read TAB3-session.md, then this file. `git fetch`; look for messages of the chain session (session_016VpDmofqeEMTHahKnhzyj4). Switch the hourly check-in on again (trig_01V74FcvLWnHNbPN43wxprXj; a new session makes its own and records it with `ab watchdog`).
2. New machine: `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, migrations for dev, test and split.
3. **Plan one repair step before TAB3S10a (id TAB3S09c, opus high, reviewed by TAB3S14a and S14b), then `ab replan`, `ab resume`.** Its two targets are missed at the moment, both measured on 24 December at 200 open tests:
   - KTB4-tick: the longest platform tick 2,457 ms, limit 2,000. Tick 29: due-units 438, watch 970, mend-index 1,042. Tick 54: due-units 912, verdicts 491, watch 571, mend-index 56. The other 58 ticks took at most 1,903. Why single pieces were slow is not known: find the cause first (one statement, a cold cache, the machine), do not guess. An idea nobody tried: the watch stops earlier, so that a slow piece does not come on top.
   - One round of the watch over 200 tests takes about 12 ticks, 6 minutes. Design 5.6 and KTB 8 allow 5 minutes from a worse figure to the undo. The first pass of the verdicts takes 13 ticks (TAB2 alone: 8, its brief allowed 10).
   - No limit is raised. A wanted return stays first, a confirmation stays last, no test that nobody looked at is confirmed.
   - Figures and shares: autobuild/reports/TAB3-merge-TAB2.md, section "TAB2S11b"; packages/server-admin/src/experiments/pace.ts.
4. Then the plan as it stands: S10a, S10b, S11, S12, S13; `main` and the last commits of TAB1 and TAB2 in one pause before S14a; S14a, S14b (required reviews, on Fable while the week's usage is under 70 %; the reading is in this session's rate-limit events, scope 264d05e766ec); S15, S16; closing (CHAIN.md, step 6).

## Learned, not to be learned again

- Never commit or edit a brief or plan.json while an action is issued: the gate takes it for the agent's change and throws the attempt away. Pause while the agent works, edit after its gate.
- A step whose `protect` list names a file its brief may need fails its gate and loses that work.
- `su postgres -c "vacuumdb --full --analyze -d erp_test"` before each step, while no test runs.
- In a merge of TAB1 or TAB2 keep our plan.json, state.json, SPEC.md, PLAN_REVIEW.md, and all of TAB1's run files, so that TAB1's own closing can move them.

Older notes, kept as they were written: TAB3-notes.md (most are done).
