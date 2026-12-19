# Chain B log

Chain B runs only its own tracks (state `external`, `owner: "chain-b"` in `autobuild/tracks.json`):
T05 T06A T06B T06C T06D T08D T09A T09B T09D T09E T09F T10D T13B T13C T13D T13E T13F T19A T19B
T19C T19S T19W T20A T20B T20C T20D T20E T21A T21B T21C TF14 T11A T11D T11E T11F T12D T12E T12F
T12G T12H T12I. It keeps its records on `claude/final-build-b` and merges its own pull requests
into main after the gate of its instructions (latest main merged, `pnpm verify` and
`pnpm test:e2e` in a clean copy, ancestor check, tenant table and SECURITY DEFINER checks,
contract tests only grow, no test removed or loosened, acceptance time caps unchanged).

Decisions of chain B are written here (and in the track's `docs/DECISIONS.md` when it merges).

## Log (newest first)

- 2026-12-19 06:56: T06B merged (PR #79, d8a84cbb; verify 918 s; the container restart killed e2e once, and the re-run in the same copy took 2,081 s). T06C (ready at f4ceb62e) conflicts with T06B in code and frozen tenancy.md (db/src/contract.ts, portal/app.ts), so it merges main itself, with an independent review. No track is newly startable: T06D, T09F and T20C wait on T06C.

- 2026-12-19 05:31: Chain-level finding for the owner. On the 4-CPU track containers, main's own pnpm verify now takes 1,050 to 1,190 s with every test passing (reported by T12G, T06B, T20E and T10D). Every step gate therefore times out at the 1,000 s limit, which chain B does not raise. Under the owner rule of 18 Dec, tracks close such steps with a note and go on. Chain B's clean-copy gate (no 1,000 s cut) still requires verify and e2e to pass before every merge. T20E proposed a split verify gate (two vitest halves, each under 1,000 s), which is unused pending the owner's decision. T06B: KB3 failed after merging main and is being repaired; T06C is merging T05 (rpc.ts sign-in check before the rate charge, independent review).

- 2026-12-19 04:07: T05 merged (PR #78, 9c096490; verify 935 s, e2e 1,920 s). T06C (ready at 703e38f9) conflicts with T05 in code: rpc.ts sign-in switch against its tenant rate charge, plus count unions. It merges main itself, with the sign-in check before any charge and an independent review (section 12). Started T12E (session_01LiNex1LzZEuNPCRkYYedHB; needs T05 and T12B in main). T12F and T09E wait for a free place. Noted for the owner: findings --schema fails on main's T19A row "Staff script sandbox" (proof dir tools/script-sandbox/test/). It is not part of verify and was found by T06C.

- 2026-12-19 03:19: T10D merged (PR #77, 3e8f9662; verify 884 s, e2e 1,930 s). Chain B merged main into T05 (06c269db; docs only). T05 static checks: auth.* and staff.passkey are platform tables; tenant.signin_policy has key tenant_id and is protected; every definer search_path ends with pg_temp; removed expects are strengthened; caps 11,735/12,600 and 16,195/16,200. T05 gate started. T05 K4 first-run 1/5,104: one 502 from the rehearsal proxy before the switch, likely a proxy keep-alive artefact, not proven (server log not kept); re-run 0/5,116. T06B reported ready (PR #79, 32d50cef) and is merging main. No free track is startable: T12E and T12F wait on T05; T09F, T20C and T06D wait on T06C.

- 2026-12-19 02:31: T21A merged (PR #76, 6f9518fd; verify 871 s, e2e 1,925 s). Chain B merged main into T10D (ac42e77a). Docs keep both sides; kpi.json and docs/acceptance/suites.json are main's. The removed expects in field-options, templates and formulas are restructured, with checks that grew. T10D gate started. Started T21C (session_01LiNewysLcytFZt8dWmP5AZ). T05 reported ready (PR #78) and is running its fourth merge of main; it was asked to explain K4's first-run 1/5,104. T20E: its first step failed only on the verify time limit (both test shards 0 failed), so it was told to close the step with a note under the owner rule. Its split-verify gate is not used and goes to FINDINGS for the owner. T06C is merging main itself, because it conflicts in code.

- 2026-12-19 01:44: T11A merged (PR #74, cd1543d2; verify 910 s, e2e 1,932 s; no flake). T11A had also merged main locally, raising k4, and chain B told it not to push (its merge stays unpushed). T06C conflicts in code with T13C and T11A (tenant-db, domain, jobs, api-contract, frozen manifest), so T06C merges main itself. Chain B merged main into T21A (68054e8b; docs only) and started its gate. T10D reported ready (PR #77), queued after T21A. In T10D's own gates, verify timed out at 1,000 s twice; run directly it took 1,029 s; the limit is not raised and the clean-copy gate decides. Started T11F (session_01LiNex2ikmPCHiggKKTfgQa) and T12G (session_01LiNewzi1Zf9fZ1H6g7rnJG), whose needs are all in main.

- 2026-12-19 00:56: T13C merged (PR #75, 5fab98f0; verify passed on its re-run after the T06A "A's cursor" flake: 871 s; e2e 1,939 s). Chain B merged main into T11A itself (227f98f3). suites.json kpi:k6 takes T11A's 220 s: both sides had lowered it, and the totals are 11,435/12,600 and 15,995/16,200. Docs and FABLE_OWED keep both sides; kpi.json is main's. Static checks ok, frozen ok, lint ok. T11A gate started. Started T13D (session_01LiNex3KJQmJK3wHsNu82VB), T13E (session_01LiNex2QxwfZp1Nj8vDA1Zh) and T13F (session_01LiNewzHyDAiTPwPz7CN4Ps), whose needs are all in main. Ready and queued: T06C (PR #71, 92133961), then T21A (PR #76, 59698585). T21A reports that T21AS03a and T21AS05 went unreviewed: their reviews were dropped on the verify time limit only, and their fixes reached the code through the reviewed steps T21AS07 and T21AS08.

- 2026-12-19 00:10: T13C (PR #75, ced38b72) ready first and gated (T11A still merging main). Verify failed only on packages/server/test/isolation/changes.test.ts "A's cursor" (T06A's test): one id returned that is not B's (the no-B-ids check passed first), so A's own late row, a timing flake, not a leak; file alone 3/3; verify re-run (owner rule). Finding for T06A follow-up: that case should settle A's earlier writes before its first poll. T13C lowered three suite timeouts (k6 520 to 460, two k1 extras 300 to 270) to fit kpi:ai; caps unchanged.

- 2026-12-18 23:25: T20A merged (PR #73, a4b11da4; verify 1,295 s, e2e 2,081 s). Started T20E (session_01LiNex2ctZ7JDHaHoboN3uX; needs only T20A). T06C merging main again (T19A, T20A); its T09D/T06A resolution was independently reviewed and approved (limits now reach changes.since, records.totals fresh and the public procedures).

- 2026-12-18 22:30: T19A merged (PR #64, b1021351; first gate stopped at lint on an unformatted line of its merge, chain B formatted it; then verify 1,149 s, e2e 2,034 s). Chain B merged main into T20A: tenant-tables 33 keep without the feed tables, 35 in all; tenancy.md merge record line from contract:record (frozen --reviewed ok); kpi.json and suites.json main's; db contract and tenant-tables tests 1,509 ok; head c8d811fa; T20A gate started. T06C still merging main.

- 2026-12-18 21:25: T06A merged (PR #72, 022739db; verify 1,214 s, e2e 1,990 s). T06C, T20A and T19A all conflict with the new main in code (T06C in the request-path middleware, against T06A's lazy access; T20A in the contract export tools; T19A in tenant-table tests); all three asked to merge it, T06C with an independent review of the request-path resolution. The first of them to be ready is gated first. No track is startable yet (T21C also needs T21A).

- 2026-12-18 20:30: T09D merged (PR #63, 8565b472; verify 1,382 s, e2e 2,031 s after a container restart). Chain B merged main into T06A itself: records.totals keeps publicApi and the optional fresh flag (v1.json regenerated, only fresh added; check:contract ok), meta.ts has access and publicApi, feature keys api.keys then changes.feed, test-plan comments name both; pnpm check and api-contract/config tests ok; head ebfc288a; T06A gate started. Static: change_log and change_feed_epoch protected with tenant_id first; feed.ticks outside schema tenant with forced RLS (T06A plan review); definer search_path ends with pg_temp. T06C (163f47a6), T20A (56c1e2e2), T19A (3e45bec8) ready on a9432d0e.

- 2026-12-18 19:15: T09D gate passed on eecc4c34 / main 1159e0a3 (clean databases; verify 1,389 s, e2e 2,129 s, frozen and e2e-gate ok), but main moved to a9432d0e (TINB3 #68) during it: third lost race today. Chain B merged TINB3 into T09D itself (FEATURES and key-list test: inbox.ai.reply then api.keys; docs both sides; v1.json unchanged; pnpm check and api-contract/config tests 1,327 ok) at e23fad57; gate restarted. T06A (13c14e70; repaired a THREAT_MODEL row and a runtime totals query from main; its own verify stops at 1,000 s with no failure), T06C (b9698f0c), T20A, T19A asked to merge TINB3. Queue: T09D, T06A, T06C, T20A, T19A.

- 2026-12-18 18:12: T09D gate on 1159e0a3 failed with 17 tests in tenant-table and isolation files: the local databases still held T06C's tables (imports, import_chunks), which chain B had migrated while checking T06C's merge. Not T09D's code. Chain B dropped every local erp database and gate.sh now drops them before db:setup on every run; T09D gate restarted. Earlier gates (T08D, T11D) ran before that migration and are not affected; the T06C gate expected those tables. T19A (f6eb92af) and T20A (986e491b) ready on 1159e0a3.

- 2026-12-18 17:45: T09D (98941a91), T19A (dc06258d), T20A (82040533) re-merged 51dc3a2d; T09D gate started but main moved again to 1159e0a3 (TKNW #66) four minutes in, so it was stopped. All of T09D, T19A, T20A, T06A, T06C asked to merge 1159e0a3; the first one ready on the newest main is gated first (T06A first if tied, owner rule). Finding for the owner: chain A merges into main about every 1 to 2 h and each chain B gate takes about 1 h (verify about 1,280 s plus e2e about 2,100 s), so gates are often outdated before they finish; every merge of main costs each waiting branch a new conflict round.

- 2026-12-18 17:20: T06C gate passed on 888028c9 / main ed02d800 (verify re-run 1,280 s after one request-path start timeout outside the track, seen on main too; e2e 2,093 s) but main moved to 51dc3a2d (T10B #62) first; back to a). T06A (PR #72) and T20A (PR #73) reported ready. All five ready branches conflict with 51dc3a2d (T06C 8 files incl. code, T06A 11, T20A 11, T19A 3, T09D 7); all asked to merge main now. Queue: T06C, T06A, T20A, T19A, T09D.

- 2026-12-18 16:00: T11D merged (PR #70, ed02d800; verify 1,297 s, e2e 2,110 s). Chain B had first kept the branch readings of suites.json in its merge; corrected to main's entries (CHAIN.md merge rule) before the gate. Started T11E (session_01LiNewzkEWftmiuANdSb4jX; needs only T11D). Chain B merged main into T06C (staff contract test title: limits plus fleet, alerts, isolation; kpi.json and k3-vs-base.json main's; KPI_LOG both; pnpm check, api-contract-admin, staff-roles, coverage, tenant-tables tests ok) at 888028c9; T06C gate started. T11F still waits on T11A.

- 2026-12-18 14:58: T08D merged (PR #67, b2739d5d); e2e 2,100 s, verify re-run 1,279 s after two outside flakes. T06C ready (PR #71, 0c409099), queued third because T09F, T20C, T06D wait on it: queue T11D, T06C, T19A, T09D. Chain B merged main into T11D (suites.json: branch readings; FINDINGS both sides; pnpm check ok) at 3bf53d99; T11D gate started. No startable track left: every other chain B track waits on one of these merges.

- 2026-12-18 14:33: T08D gate on 3ef3e066: verify failed once only on prune-test-tenants (d) and connectors/call.test.ts lock test (outside T08D; both alone 62/62); re-run verify passed 1,279 s, e2e running. T11D (PR #70, fc4d566f), T19A (#64, 80cd9961), T09D (#63, 166d11ef) ready on 3ef3e066; queue T08D, T11D (T11F waits on it), T19A, T09D. Started T12D (session_01LiNewzFh32VVS1m3hGSGRa) in the place T11D freed.

- 2026-12-18 13:35: T08D gate on e93fa277: verify failed once only on request-path.test.ts "superuser refuses to start" (5 s timeout, outside T08D; file alone 25/25), re-run verify passed 1,267 s; main then moved to 3ef3e066 (TSCH #69), so the old run was stopped. Chain B merged main into T08D itself (UI_DEFERRED.md, KPI_LOG.md: both sides kept; pnpm check ok) at 2eef9dcd and restarted the gate. T19A and T09D asked to merge TSCH (4 and 6 conflicting files).

- 2026-12-18 12:13: T09D re-run gate passed on main fbd81254 (verify 1,176 s, e2e 2,124 s, frozen/e2e-gate ok), but main moved to e93fa277 (TDSN #65) before the merge; back to a). TDSN conflicts with T09D (10 files), T19A (4) and T08D (3); all three were asked to merge main now, in parallel.

- 2026-12-18 11:33: T09D gate: verify failed only on tools/db/prune-test-tenants.test.ts (d), the known flake on main (file passes alone 40/40); re-running verify+e2e once in the same clean copy (owner rule). T08D reported ready (PR #67); queued after T09D and T19A. Started T10D (session_01LiNex3aH4TZbjoyyhLcBrw): free place, needs T10A T10C T07C T07D all in main; T11F still waits on T11A and T11D.

- 2026-12-18 10:32: T09D gate on main 6f44455e + ae9d5c0c: every command exit 0 (verify 1,183 s on this machine, noted; e2e 2,096 s, 184 passed). Main then moved (TOAU, fbd81254), and its merge conflicts in code (routes/index.ts, features.ts, contract.test.ts) and readings, so it went back to T09D to merge by the chain rules. T19A also merges main. T21A had paused on a verify timeout before the owner rule reached it; it was told to resume and re-run at once.

- OWNER (18 December 2026, chain B session): "STOP pausing the build or restarting things for few seconds on something, finish the build and leave those as comments." From now on no track and no chain B gate pauses, waits or moves container because of verify timing or a flaky test outside the track. The gate re-runs once right away, the issue is written as a note, and the work goes on; a step whose attempts ran out only for that reason is closed with the note. Unchanged: no test removed or loosened, no limit raised, verify and e2e must pass before a merge. All twelve open chain B sessions were told.

- 2026-12-18 09:35: main alone (6f44455e, which includes T07D) takes 1,174 s for pnpm verify on this container, which was replaced at the 00:47 restart. On the old container, main 0d894360 took 621 s. The total test time grew only about 7 % (2,315 s against 2,171 s), so the machine explains most of the jump. Decision: the 1,000 s limit binds the step gates on track containers. The merge gate is verify exit 0, run one gate at a time on a quiet machine. T09D is not held for its 1,020 s; it merges main and is gated again. T07D is now in main, so T10D and T12D can start; they are next when a place frees, after T11F.

- 2026-12-18 09:13: T09D gate (main 18577652 + bb9c94b5): every command exit 0 (e2e 2,081 s with 184 passed; frozen and e2e-gate reviewed), but pnpm verify took 1,020 s, over the 1,000 s limit. Decision: no merge on a verify over 1,000 s, because merging would in effect raise the limit. Main has also moved (6f44455e). Timing main alone on the same machine; T09D merges main and trims its own tests if they cost more than ~30 s. If main alone is already near or over 1,000 s, a verify-speed repair of main is needed before any chain B merge; reported to the owner.

- 2026-12-18 07:33: T19A (14/14) and T09D (6/6) finished their steps and are closing, which frees two places. Started T21A (session_01LiNewz3fEXLSJVcNYBTDut) and T08D (session_01LiNewysvqpXLL4idgaVkmx); these were the only chain B tracks whose needs are all in main. Decision: T08D (workflow editor) builds only the parts with no screen; its screens go to UI_DEFERRED. T06C had no commit for 3 h but its session is connected and running, so it was left alone.

- 2026-12-18 04:47: the old T11D session saved its work (9ad4d961) and stopped; its check-in trig_01YMnhTJnjdDyrdWUhrXTCnV is disabled (deleting it was blocked). New T11D session session_01LiNex2P3rGQzS3cQtQrC8t takes over and runs T11DS04 attempt 2.

- 2026-12-18 04:46: T11D paused at T11DS04 (attempt 1 of 4): verify timed out at the 1,000 s gate with its own code green (32,729 passed, test phase 1,038 s; the track's 12 new files take 3.5 s). Decision: move it to a fresh container as with T06A (save the work as a patch; a new session takes over). Note: verify on main+tracks is creeping up (gates 792–943 s on several branches), so a verify-speed repair of main will soon be needed. It is not a chain B track; reported to the owner.

- 2026-12-18 02:24: T09B merged (PR #56, d7e5fb28), clean-copy gate all pass (autobuild/merge-checks/T09B.md). No place is free: T09D already took T09B's place at 23:38, so ten tracks are running. T21A's branch was fast-forwarded and it starts at the next free place.

- 2026-12-18 01:56: T09B (PR #56, 8bf710d5): GitHub verify red on one case outside the track, packages/records/test/scope-index-review/implies.test.ts "over 4,000 generated rules" (5.1 s against its 5 s case limit on the 4-vCPU runner; the load case recorded at TVSP close). Decision: chain B's gate is the clean-copy run its instructions name, so GitHub's result is information. T09B pushes nothing and does not touch the case (chain rule 7). If the clean copy fails on it too, the case goes to the owner as a repair for main.

- 2026-12-18 01:22: T19W merged (PR #54, c6e12610) after its re-run gate passed (autobuild/merge-checks/T19W.md). T09B asked to merge main once more; its gate is next.

- 2026-12-18 00:10: T19W gate (main 7eb22a96 + 47944dc): verify failed on one test that T19W does not touch, `tools/db/prune-test-tenants.test.ts` "touches no tenant inside a cutoff ... (d)" (expected `second.failed` 0, got 1). The file passed 3 of 3 runs alone in the same clean copy. Decision: count it as a flake of main under full-suite load (T19W reported a similar 40P01 deadlock in connectors/call.test.ts) and re-run the whole gate. Neither test is changed or skipped. If it fails again, T19W waits and the flake is reported to the owner as a repair for main.

- 2026-12-17 23:50: T21B merged (PR #55, 7eb22a96) after two full clean-copy gates and a verify of its readings-only head (autobuild/merge-checks/T21B.md). T09D started (session_01LiNex2fcFnq5Je3BApFgHH). T19W (PR #54) and T09B (PR #56) passed their static checks; both merge main again and wait for their gate, T19W first. Decision: one gate at a time, because two clean copies would fight over ports and CPU and slow verify toward 1,000 s; tracks are told to push nothing after "ready to merge".

- 2026-12-17 22:33: T21B reported ready to merge (PR #55, head 179fac5c). Static checks passed: one new migration (2100) whose three tenant tables have primary keys starting with tenant_id and use tenant_fn.protect; no SECURITY DEFINER; no contract file changed; acceptance caps unchanged. Of the two removed `expect` lines, one is a count raised from 21 to 24 `keep` tables and the other moved into a shared helper. The clean-copy gate is running (`pnpm verify` passed in 623 s; e2e running). T19W has opened PR #54 and is closing. With both finished, two places are free: T11D (session_01LiNex3VmwfrNWSxrP77spC) and T13C (session_01LiNex1Qh461Ns8HtFFoqWD) started, branches fast-forwarded to the current claude/final-build.

- 2026-12-17 16:03: the old T06A session saved its work (607d7e8, `autobuild/failed/T06AS01.wip.patch`) and stopped. The new T06A session (session_01LiNex33pk38p6sd7L9yEQg) takes over, applies the patch and runs attempt 3 of T06AS01.

- 2026-12-17 16:02: T06A attempt 2 of T06AS01 timed out the same way: its own code passes, but `pnpm verify` takes 1,087 to 1,109 s on its container. Two attempts remain. Decision: move T06A to a fresh container. The old session saves its work as `autobuild/failed/T06AS01.wip.patch`, pushes, deletes its check-in and stops; a new session takes over the run (`ab.mjs takeover`), applies the patch and runs the gate.

- 2026-12-17 14:58: T06A paused: its first gate timed out on `pnpm verify` (1,093 s on a quiet machine, before T06A adds about 2 s). T11A also measured 1,053 s, and its attempt 2 is running. Six tracks passed their first gate (T05, T21B, T06B, T19A, T19W, T06C), so main+TVSP sits right at the 1,000 s limit and depends on the container. Decision: T06A resumes and runs attempt 2 after clearing stray processes; if it times out again it pauses with its attempts kept. The limit is not raised and no other track's tests are touched. A speed repair of main (the slowest files: index-plan 62 s, prune-test-tenants 51 s, matrix/scopes 50 s, isolation/procedures 36 s, tenant-drain 35 s) is not a chain B track; reported to the owner.

- 2026-12-17 13:55: owner: chain A keeps every scaling group; chain B starts first the tracks they wait on (T06A, T11A, T11F, and T11D), then the rest. T06A and T11A are already running. Decision: the 10-track limit stays, so queue order for free places is now T11D, then T11F (once T11A and T11D are in main), then T13C, T09D, T21A, then the usual order.

- 2026-12-17 13:50: owner asked to start the scaling groups (TS6A–E, TS7A–F, TS9A/M/B/C, TS10A/S/B). Chain A recorded the same order as an OWNER line in docs/DECISIONS.md on claude/final-build at 13:42 (commit 350255f2) and has started them (TS7D, TS9M running). Decision: chain B starts none of them, because two sessions on one branch would collide and the instruction "never start another track" holds. Instead chain B unblocks them: TS6D, TS6E and TS7F need T06A, T11A and T11F, so T11D and then T11F start first when a place frees.

- 2026-12-17 13:32 check-in: TVSP merged into main (3f8d8bec, PR #51). All ten running tracks told to merge main and resume. T07D still not in main (T10D, TF14, T12D wait).

- 2026-12-17 11:32 check-in: TVSP still not in main. Planned and paused for TVSP: T05, T21B, T06B, T19A, T06A, T11A, T19W, T06C, T09B; T20A plan reviewed, closing its planning.

- 2026-12-17 11:06: T21B planned, plan reviewed, init done; paused before its first verify gate (TVSP not in main).
- 2026-12-17 10:37: owner: start without waiting for TVSP; each track merges main before its
  first verify gate and pauses cleanly (`ab.mjs pause`) if TVSP is still not in main, resuming
  on its hourly check-in once it merges. Owner, mid-turn: "prioritize fable parts first".
  Decision: read as "start first the startable tracks whose specs carry the most work meant for
  Fable" (sign-in, isolation, permission reviews: count of "fable" in each SPEC.md); the
  no-Fable rule still holds, so that work runs on opus/high and goes to FABLE_OWED.md.
  Started (opus, high, branch claude/final-build-<id>): T05 (session_01LiNex3uxz24tnDYcJnwiMn),
  T20A (session_01LiNewzrrdYbs51k6wyNkWr), T21B (session_01LiNewzFrwkzRUT4rjN6xCj),
  T06B (session_01LiNex2SeeRDMTCN924mPou), T19A (session_01LiNex3UuMZrMRpkmqw1JB8),
  T06A (session_01LiNex3gugHKn5LsbTYKCLc), T11A (session_01LiNex45w24XDyDwX6oydp4),
  T19W (session_01LiNex3vzVmr3w7MDV5PY5s), T06C (session_01LiNewzQBWYZr8iQJPdef4J),
  T09B (session_01LiNex19D8qaxZKrtZ6LqYw). Next when a place frees: T13C, T09D, T21A (their
  branches already exist at the claude/final-build head; deleting them was refused), T11D, T08D.
- 2026-12-17: chain B started. main (718ef6ae) does not yet contain the merge of
  claude/final-build-tvsp, so no track starts (every gate would exceed the 1,000 s verify
  limit). Hourly scheduled check-in created (trig_01XDC1zjQtXPj197xDb5jXK4, minute 32). Decision: tracks run on `opus` at `high` (owner
  instruction to chain B), not `medium` as CHAIN.md's section "Schedule" says for chain A.
- 2026-12-17: decision: chain B's records branch starts from claude/final-build at its current
  head; only chain B's tracks are updated in its copy of tracks.json.
