# Hand-over of track TIMPU1 (chain D), branch claude/final-build-timpu1

**The process host of `packages/intake-docs` (`src/process/host.ts`) is NOT safe to switch on** (board orders 220 and 275; D12 in pull request 194). `intake.documents` stays off, nothing calls host.ts in a running server, `doors.ts` is not allowed, a server never falls back to host.ts.
Not proven: S15 (done) closes the canvas's path functions, other native code (`dlopen`), endless loops and memory **in JavaScript only or by measuring**; UDP, DNS, listening and raw handles stay open. S17 attacked it in 38 ways and none got through; that is no proof. Before S15 an add-on read a made-up key and the canvas overwrote a made-up file; **deleting files or starting a program through an add-on was not tried by anyone**.

## Where it stands (24 December 2026, 23:12 UTC): closed, waiting for the lane
- All 24 steps are built, reviewed where the plan says so, and pushed. The run lies in `autobuild/archive/TIMPU1/` (plan, briefs, reports, spec, the gate script). Main 72a6fb265 is merged.
- Read on the finished branch: `pnpm verify` exit 0 in 2,696.9 s (before that merge); on the merge: typecheck, lint, check, the package's tests, `pnpm kpi:k1 --gate` (0 leaks, 3,831 cases) and `pnpm test:e2e` (196 passed).
- "Ready" goes to the chain session, which opens the pull request. No merge of main and no push until it says "at the head, merge main".

## What comes next
1. At the head: `git fetch origin main`, a real merge commit, `pnpm install --frozen-lockfile`, typecheck, lint, check, the package's tests, `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed`, `pnpm kpi:k1 --gate`; push; report the head.
2. In a conflict: keep both sides; the section `## Final build, track TIMPU1` stays last in docs/DECISIONS.md, main's sections come first elsewhere; one `overrides:` in pnpm-workspace.yaml; main's readings in docs/acceptance/suites.json and autobuild/kpi.json. Look at what main loses in each file that was in conflict. `git diff origin/main -- tools/checks` must show `host.ts` as the one new entry of both checks.
3. When the chain session answers "done": delete the check-in task `trig_01BBzwoeAh7p89Uy32MhC1Fq` and stop.

## Not verified
Hosted functions (starting a process, `/proc`), whether add-ons such as `@swc/core` lie on the hosted server, real scans, photos and handwriting, Word files against Word, producers of PDF other than Chromium and LibreOffice. The rest, with what stays open: `autobuild/archive/TIMPU1/reports/TIMPU1S13.md`.

## Traps
- Red by chance or known, not this track's when alone red: kpi.test.ts KINB9, billing-policies, prune-test-tenants, window.test.ts KINB5, scopes.test.ts, feed.test.ts, ads-wire-tiktok, sso/entry.test.ts. Run alone, note it, run the whole again.
- Stop processes by id only. Nobody is asked anything; no pull request, no deploy from here.
