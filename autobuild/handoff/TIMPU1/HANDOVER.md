# Hand-over of track TIMPU1 (chain D), branch claude/final-build-timpu1

**The process host of `packages/intake-docs` (`src/process/host.ts`) is NOT safe to switch on** (board orders 220 and 275; D12 in pull request 194). `intake.documents` stays off, nothing calls host.ts in a running server, `doors.ts` is not allowed, a server never falls back to host.ts.
Not proven: S15 closes the canvas's path functions, other native code (`dlopen`), endless loops and memory **in JavaScript only or by measuring**; UDP, DNS, listening and raw handles stay open. S17 (an attack on that by one who did not build it) is not done, so nothing of S15 is to be called closed.

## Where it stands (24 December 2026, 12:21 UTC)
- Steps closed, reviewed, pushed: S01, S02a, S02B, S03, S01B, S04, S04B, S05, S06, S07, S07B, S08, S09, S10, S11, S11Ba, S14, S12 (18).
- S15: built, pushed (84618ae0c). Its review is NOT closed. Review 1 repaired a real fault (the inner clock ended honest PDFs of many slow pages as `corrupt`: `clock.ts`, `entry.ts`) and confirmed the figures; its gate failed on test time only (105.8 s of 100 s, all green, on a container a third slower than before). Review 2 is at work on that: shared processes, shorter clocks, no case dropped.
- **Unfinished work of the review is in `S15-review.wip.patch` beside this file** (taken while the reviewer worked: untested as a whole). In a fresh clone: `git apply autobuild/handoff/TIMPU1/S15-review.wip.patch`, then start the reviewer again through `ab.mjs next`. When a later commit "TIMPU1S15: review" exists, the patch is out of date: delete it.
- Test time by file at 105.8 s, hooks included: damaged 23.3 ("read again alone" 7.2), hostile 18.8 (hooks), exact 12.9, process 9.4 (many slow pages 3.0, killed callers 2.3), pictures 7.2, host 6.4, pdf-tables 4.3. Aim: 80 s, as S17 and S16 still add cases. The chain session also allows a slow suite inside the package that the full verify runs (12:21 UTC).
- `autobuild/state.json` says the rest. The loop: `autobuild/ORCHESTRATOR.md`; one agent at a time; the gate commits and pushes.

## What comes next, in order
1. S15 to its end (build gate, review, review gate). Tell its reviewer: C40-1 and 12.TIMP-11 are NOT added, though its brief asks for them (chain session, 07:21 UTC; the question is asked anew in pull request 194).
2. After S15's review: `ab.mjs pause "S17"`, the gate, then `python3 autobuild/handoff/TIMPU1/s16-edit.py && python3 autobuild/handoff/TIMPU1/apply17.py` (writes S17's brief and plan entry, changes S16's and S13's), check that every path of `protect` exists, delete the three draft files, `ab.mjs replan`, `resume`, push, `next`.
3. S17 (attack; caller's clock; caller's picture decoding), S16 (combined CSS selectors, `maybeHidden`, `hidden_unsure`, `bodies_differ`), S13 (acceptance, documents).
4. Closing (autobuild/CHAIN.md, "A track session, step by step"): `ab.mjs finish`; FABLE_OWED.md: fill in the commits of the two TIMPU1 lines ("done on Opus, sufficient by the rule of 22 December 2026"); move the run to `autobuild/archive/TIMPU1/`; merge main; full `pnpm verify`, `pnpm test:e2e`, both to exit 0; KPIs; `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`; no deleted files; push; one "ready" to the chain session. No pull request by the track. After "ready" no push and no merge until "at the head, merge main".

## Rulings not yet built
- Text is left out only when hidden for certain; else a line with `maybeHidden` and the notice `hidden_unsure`; a PDF page too dense to check gives marked lines, not an unread page; no limit is raised; `aria-hidden` text is ordinary text (04:18 and 04:22 UTC; in s16-edit.py and S16's brief).
- S17: write and delete by an add-on tried with made-up files; the narrowing of `dlopen` attacked; the caller's JPEG decoding (`src/pictures/bands.ts`) stated, checked harder, a named open risk in FINDINGS and THREAT_MODEL; "5 s without a finished page, 12 s in all" (07:37 UTC).
- "Open: 0 high, 0 medium" always says "not counting design gaps" and names them.
- The closing report says in plain words what a taken-over reader can and cannot do, never weaker than D12 in pull request 194; quotes the diffs of `tools/checks` against main word for word; says what each changed file there is for; and what the parent decodes, with which library, after which checks.
- Test time over 60 s of wall time at closing: a line in FINDINGS and to the chain session. The limit of 100 s (one worker) is not raised; 82 to 91 s are used after S15.
- Every review runs the tests, tries its own attacks, lists what it ran. Processes are ended by id only.

## Owed to other tracks
- To the chain session with S16's report: the exact added lines of `hidden_unsure`, `bodies_differ`, `maybeHidden` (for TIMPU2 and TIMPU).
- For TIMPU, in FINDINGS: `.dependency-cruiser.cjs` names the package's entries, not its folder; a PDF font can draw other letters than its text says.
- For the keeper (told already): `ab.mjs` guards `protect` in the build phase only.

## Not verified
Hosted functions (12.TIMP-10: starting a process, the flags, `/proc`), whether add-ons such as `@swc/core` lie on the hosted server, real scans and handwriting, Word files against Word, `pnpm test:e2e` on this branch, the closing verify.

## Traps
- Red by chance or known, not this track's when alone red (run alone, note, run the whole again): kpi.test.ts KINB9, billing-policies, prune-test-tenants, window.test.ts KINB5, scopes.test.ts, feed.test.ts, ads-wire-tiktok, sso/entry.test.ts "the code is mailed only…"; on main `kpi:k1:selftest`. This track's own: TIMPU1-F3 (pdf-runs, 5 s limit on a slow machine).
- Rebuild `erp_test` before a full verify (drop, `pnpm db:setup`, `pnpm db:migrate`, `--target test`); newer main does it itself.
- Merge of main owed (branch holds a72ccf2f), at closing or between two steps, a real merge commit. Keep the section `## Final build, track TIMPU1` last in DECISIONS.md; one `overrides:` in pnpm-workspace.yaml. Afterwards: for each file that was in conflict no line of main is lost (`git diff origin/main HEAD -- <file>`); `fingerprint` in packages/server/test/isolation/world.ts is main's whole; both allow lists hold main's entries and only host.ts of ours; own lines on D12, 12.TIMP-9 and 12.TIMP-10 give way to main's; unawaited promises are lint errors everywhere; tests that call audit or schedule need `calendarBusy`; `pnpm kpi:k1 --gate`.
- A step stopped by a usage limit: look at `git status`, start its agent again, run a cut verify again whole.

## Commands to go on
`git fetch origin claude/final-build-timpu1 && git checkout claude/final-build-timpu1`, `git fetch --unshallow origin main` if shallow, `pnpm install --frozen-lockfile`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `node autobuild/ab.mjs takeover`, then what it prints.
