# Hand-over of track TIMPU1 (chain D), branch claude/final-build-timpu1

**The process host of `packages/intake-docs` (`src/process/host.ts`) is NOT safe to switch on** (board orders 220 and 275; D12 in pull request 194). `intake.documents` stays off, nothing calls host.ts in a running server, `doors.ts` is not allowed, a server never falls back to host.ts.
Not proven: S15 (done) closes the canvas's path functions, other native code (`dlopen`), endless loops and memory **in JavaScript only or by measuring**; UDP, DNS, listening and raw handles stay open. S17 attacked it in 38 ways and none got through; that is no proof. Before S15 an add-on read a made-up key and the canvas overwrote a made-up file; **deleting files or starting a program through an add-on was not tried by anyone**.

## Where it stands (24 December 2026, 21:12 UTC)
- Steps closed, reviewed, pushed: S01 to S12, S14 to S18 (22 of 24). Main dcf8366bc is merged (typecheck, lint, check exit 0; docs/OPEN_QUESTIONS.md and HUMAN_TODO.md are main's). Next: S19 (the sentences of D12), then S13 with the full verify; merge main again right before it only if it moved much.
- S15's reviews repaired: the inner clock ended honest PDFs of many slow pages; a loop after WebAssembly was loaded was not stopped. Memory: no true bound (ended at 471 MB; up to 645 MB seen with a busy caller).
- `autobuild/state.json` says the rest. The loop: `autobuild/ORCHESTRATOR.md`; one agent at a time; the gate commits and pushes.

## What comes next, in order
1. S16 (combined CSS selectors, `maybeHidden`, `hidden_unsure`, `bodies_differ`), then a merge of main between the steps (`ab.mjs pause`, gate, merge, resume), S13 (acceptance, documents): `node autobuild/ab.mjs next`. The brief of S15 asks for C40-1 and 12.TIMP-11: deliberately not added, the question D12 is on main.
2. In the closing: the exact words of D12 in docs/OPEN_QUESTIONS.md (main's text first, change only what the steps measured), HUMAN_TODO.md and the design where they repeat it (chain session, 15:32 UTC): "read a key through a program part on the disk: tried, it worked (before S15)"; "change a file: tried, it worked, the canvas wrote a picture over it (before S15)"; "delete a file, start a program: nobody has tried"; "after S15 and S17: none of 38 attacks and of the reviewers' own runs got through, in JavaScript only" (`require.cache`, `import` with a type and async hooks were run by S18's reviewer: tried); "sending out by UDP and DNS stays open"; the memory figures; the default off. An independent reviewer holds every sentence of D12 against a report or a run (tried, reasoned, not tried).
3. Closing (autobuild/CHAIN.md, "A track session, step by step"): `ab.mjs finish`; FABLE_OWED.md: fill in the commits of the two TIMPU1 lines ("done on Opus, sufficient by the rule of 22 December 2026"); move the run to `autobuild/archive/TIMPU1/`; merge main; full `pnpm verify`, `pnpm test:e2e`, both to exit 0; KPIs; `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed`; no deleted files; push; one "ready" to the chain session. No pull request by the track. After "ready" no push and no merge until "at the head, merge main".

## Rulings not yet built
- Built and signed: the test time in two sums (docs/DECISIONS.md, "test time, two sums"): 30.2 s of 50 s and 53.0 s of 75 s, 1,555 tests; wall 60.2 s.
- Before S13's full verify: merge main right before it; prune and vacuum (`pnpm exec tsx tools/db/prune-test-tenants.mjs --all`, local only, counts before and after).
- Text is left out only when hidden for certain; else a line with `maybeHidden` and the notice `hidden_unsure`; a PDF page too dense to check gives marked lines, not an unread page; no limit is raised; `aria-hidden` text is ordinary text (in S16's brief).
- Never weaken a test, also not to save time (chain session, 15:03 UTC). The words for the clock: "5 s without a finished page, 12 s in all". The caller decodes page pictures with the native canvas after a strict check (a named open risk in FINDINGS and THREAT_MODEL).
- "Open: 0 high, 0 medium" always says "not counting design gaps" and names them.
- The closing report says in plain words what a taken-over reader can and cannot do, never weaker than D12 in pull request 194; quotes the diffs of `tools/checks` against main word for word; says what each changed file there is for; and what the parent decodes, with which library, after which checks.
- Test time over 60 s of wall time at closing: a line in FINDINGS and to the chain session. The limit of 100 s (one worker) is not raised; 81 to 93 s are used after S15, by the speed of the machine.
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
