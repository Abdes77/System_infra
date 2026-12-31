# Hand-over of track TIMPU1 (chain D), branch claude/final-build-timpu1

**215's branch is at 0aa25fc27; the proven merge of main fccd63fb6 (merge commit e525bcd84) is on `claude/final-build-timpu1-merge`**, whose head adds this file only; at the lane's turn merge the main of that moment on top of it, quick checks, the package's tests, K1 `--gate`, then push to `claude/final-build-timpu1`.

**The process host of `packages/intake-docs` (`src/process/host.ts`) is NOT safe to switch on** (board orders 220 and 275; D12 in pull request 194). `intake.documents` stays off, nothing calls host.ts in a running server, `doors.ts` is not allowed, a server never falls back to host.ts.
Not proven: S15 (done) closes the canvas's path functions, other native code (`dlopen`), endless loops and memory **in JavaScript only or by measuring**; UDP, DNS, listening and raw handles stay open. S17 attacked it in 38 ways and none got through; that is no proof. Before S15 an add-on read a made-up key and the canvas overwrote a made-up file; **deleting files or starting a program through an add-on was not tried by anyone**.

## Where it stands (25 December 2026, 02:05 UTC): closed, pull request 215 waits in the lane
- All 24 steps are built, reviewed where the plan says so, and pushed. The run lies in `autobuild/archive/TIMPU1/` (plan, briefs, reports, spec, the gate script). `Deploy: nothing` (no variable, start-up check, migration or feature key).
- Full `pnpm verify` exit 0 in 2,696.9 s and `pnpm test:e2e` (196 passed) were read on 24 December, before the merge of main fccd63fb6. On that merge: typecheck, lint, check, frozen and e2e-gate `--reviewed`, the package's 1,555 tests, KIMP31 and KIMP32 on target, K1 `--gate` 0 leaks in 3,831 cases.
- D12 is main's question, with only the sentences on the reading process brought up to date (TIMPU1S19 and a second check). 12.TIMP-12 in docs/HUMAN_TODO.md is new: Claude's work, only after the owner's yes.
- The merge branch has no pull request and starts no jobs. It can go once 215 is in main.

## What comes next
1. Nothing is pushed before the chain session says "at the head, merge main <sha>". Then: `git fetch origin main`, a real merge commit, `pnpm install --frozen-lockfile`, typecheck, lint, check, the package's tests, `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `pnpm kpi:k1 --gate`; push; report the full sha.
2. Conflicts (all documents so far): main's text whole, this track's lines after it. `## Final build, track TIMPU1` stays the last section of DECISIONS.md, ARCHITECTURE.md, BUILD_REPORT.md; "Add a kind of document" of HOWTO.md. Row D12 of OPEN_QUESTIONS.md is this branch's, if main did not change its own since 72a6fb265; every other row is main's. FABLE_OWED.md: only the two TIMPU1 lines are ours, look for doubled rows. Main's readings in docs/acceptance/suites.json and autobuild/kpi.json. `git diff origin/main -- tools/checks` shows `host.ts` as the one new entry of both checks.
3. When the chain session answers "done": delete the check-in task `trig_01BBzwoeAh7p89Uy32MhC1Fq` and stop.

## Not verified
Hosted functions (starting a process, `/proc`), whether add-ons such as `@swc/core` lie on the hosted server, real scans, photos and handwriting, Word files against Word, producers of PDF other than Chromium and LibreOffice. The rest, with what stays open: `autobuild/archive/TIMPU1/reports/TIMPU1S13.md`.

## Traps
- Red by chance or known, not this track's when alone red: kpi.test.ts KINB9, billing-policies, prune-test-tenants, window.test.ts KINB5, scopes.test.ts, feed.test.ts, ads-wire-tiktok, sso/entry.test.ts. Run alone, note it, run the whole again.
- Stop processes by id only. Nobody is asked anything; no pull request, no deploy from here.
