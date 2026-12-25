# Hand-over of track TIMPVJ (Jobber)

Kept by the track session; the state itself is `autobuild/state.json`.

- **Loop:** `node autobuild/ab.mjs start`, then `autobuild/ORCHESTRATOR.md`. Reviews and builds one at a time; reading agents beside them.
- **Plan:** 12 steps. Briefs were corrected in six rounds (`PLAN_REVIEW.md`). A brief is changed only while no agent works: put the files in, `node autobuild/ab.mjs replan`, or, when the next step is already issued and no agent runs, `node autobuild/ab.mjs takeover --lean`, then `watchdog trig_012MqVNyKEPi42EdxUmaSyQH`, then `start`.
- **Done and reviewed:** see `git log` (`<step>: review`).
- **No full verify yet.** The first belongs to TIMPVJS07b, then S08 and S09. A red only in a test that compares ids or their times, green alone, has a known cause (order 591, `packages/db/test/id/id.test.ts`): record it, run once more.
- **Second reading of the connector** (order 588, Fable, high) was started on commit 06fd992c8 beside the review of TIMPVJS05. If no result is noted below, start it again: independent, read-only, tokens and isolation.
- **Closing:** `CHAIN.md` step 6 a to e with `CHAIN_F.md` point 10; report to `session_016RdqYhGuzd8qWTWriut11c` only. The owed screens go to the closing report. The findings about main's shared code (`oauth/refresh.ts` and others, the P rows of TIMPVJS08) go to the chain session.

## Notes
- 25 December 2026, second reading of the connector (Fable, 06fd992c8): no high. Medium in main's `connectors/call.ts:188,662`: the secret search is built anew for every text of an answer, 23 to 59 s of blocked thread for a hostile 4 MiB answer, about 0.16 s for an honest page; for the keeper, together with TIMPVGS10a. Low, this track, for TIMPVJS08: rows of an answer not bounded by what was asked; `import_account` id and label unbounded; a 302 with a JSON body counts as an answer; three tests that prove less than they say (token echoed only in plain form, depth case, wait of `import_fields`).
- TIMPVJS05b done and reviewed. TIMPVJS06 runs on opus/high (rounds seven and eight of `PLAN_REVIEW.md`: two silent losses of rows found by a trial source, closed in the briefs before the build).
- 25 December 2026: P1, P5, P6 (main's shared sign-in code of connectors) proved: `autobuild/wip/TIMPVJ-shared-proof/`, reported to the chain session. The repair belongs to the keeper, not to this track. Before closing: the folder goes into the archive.
- 25 December 2026, 03:52 UTC: TIMPVJS06 is being built (opus/high, started 03:16, base a4945993e); its files are uncommitted in the working tree until its gate. The account may stop at about 05:05 UTC. After it: if the agent is gone and wrote no report, start it again with the prompt of `node autobuild/ab.mjs next`; if it wrote `autobuild/reports/TIMPVJS06.md`, run the gate.
- One change of a brief waits for the next pause: TIMPVJS08, `## Shared code`, a line before `- P14`: "P1, P5 and P6 were proved on 25 December 2026: autobuild/wip/TIMPVJ-shared-proof/shared-proof.md. Read it, judge the severity, quote it in the three rows; do not build the tests again unless you doubt a line." Repairs of the shared faults: `claude/chain-f-repairs-7`, not here.
- Then: TIMPVJS07a (sonnet/medium), 07b (first full verify), 08, 09, 10, closing.
- TIMPVJS06 built and reviewed; the waiting change of TIMPVJS08 is in. Next: TIMPVJS07a.
- 25 December 2026, 04:25 UTC: second reading of the source of TIMPVJS06 done, no high; its points go into TIMPVJS07b and TIMPVJS08 (ninth round of `PLAN_REVIEW.md`) at the end of TIMPVJS07a's review. TIMPVJS07a is being built.
- TIMPVJS07a built and reviewed (gate of the review from about 04:50 UTC). In a throwaway random test of the reviewer 3 of 50 reads failed, the error shown being the kit's limit of 80 runs; not looked at one by one. To be settled by a reading agent before TIMPVJS08. Next: TIMPVJS07b, with the first full verify; not begun before the account's reset.
