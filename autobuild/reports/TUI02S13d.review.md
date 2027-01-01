Verify: GitHub

Review of TUI02S13d ahead of its gate: `git show 818ed3f5c1` (parent c4d9233538), documents and records only.
**Sound after the corrections below.** Nothing says that a customer can open "Check access" or "Who can see this?", and
`test:e2e` on one machine is told as a miss on time everywhere. No frozen contract file changed, no code changed.

## Found and changed

1. **Medium, `docs/BUILD_REPORT.md`, "Independent review".** It read as if the review on Fable covered c4d9233538. That
   review read `dcec789218`, before bundles 21 and 22. Now it says so, names the two later reviews of those joins, and
   says that the join with main a2562ec47d has no review report. The step report says the same.
2. **Low, `autobuild/reports/TUI02S13d.md`, "Local commands ran on this tree".** Not true for `frozen.mjs --reviewed` and
   `e2e-gate.mjs --reviewed`: their logs are of 04:04 UTC, the merge of 04:11. Said now.
3. **Low, the same file:** `left-for-S16.md` is not "on the branch"; it is an uncommitted file of the track session.
4. **Low, the same file, pictures:** not all are of TUI02S13b or before; 18 of 36 changed last with the commit of TUI02S13c.
5. **Low, the same file:** "no page links to `/settings/network`" left out the entry in Settings.
6. **Low, `docs/BUILD_REPORT.md`, "What people get":** it gave every line a feature key (three have none) and put own records
   and conditions behind `access.rules`; only units, colleagues and links are. Corrected.
7. **Low, `docs/ARCHITECTURE.md`:** "no screen computes a right" (the role editor works out which fields a tag rule
   opens) is now "decides"; the rule for offering a PDF is now the one of `OpenPageProvider.tsx`.
8. **Low, `docs/HOWTO.md`:** the condition editor is not for "every condition a person builds" (a workflow's is a formula);
   the prop `noReachAll` was missing.
9. **Low, `docs/THREAT_MODEL.md`:** `access.viewers` also answers names and email addresses; the audit log page also asks
   `people.list`. Both are said now.

No behaviour changed, so no test was added.

## Left open

- `autobuild/state.json` holds TUI02S13c as `todo` without an applied review; by reading, `tui02-checks fable TUI02S13c`
  fails until the track session writes it. The plan in the commit of TUI02S13c does name Fable.
- The join with main a2562ec47d has no review report. `left-for-S16.md` is not committed.
- Not proven by a log here: the K6 reading 180.4 ms (its log was overwritten), and run 53075833910, which
  `docs/DECISIONS.md` names and the next line there replaces.

## Checked

- GitHub's run 53086794187: head c4d9233538, success, 1,689 s, `deploy` and `migrate` skipped; the logs say 85, 128, 97,
  12 and 61 passed. The seconds of the eight spec files, added up from those logs: 195.1.
- `.tmp/`: K1, K2, K6, KU2g, `test:pwa`, `test:a11y`, floor and the stopped `test:e2e`, number by number; 97 ms in the
  session's own log of K6. KU2a and KU2b counted in `cases.ts`: 135, 18 and 56 (4 of the 56 have no line at all).
- Every file named in the new text exists; the two `registerShellEntries`, keys, grants, `export const entry`, catalog
  texts, props, variables and the two procedures were read in the code. The 1312 files of `absent` were counted again.
- `git diff a2562ec47d c4d9233538`: no migration, no variable of the product, `.env.example` unchanged.
- The pictures: the 18 at desktop width and 4 at phone width were looked at against their sentences.
- "## Final build, track TUI02, first part" is the last section of `docs/BUILD_REPORT.md`.
- `node tools/verify.mjs --only check` after the corrections: exit 0. No suite, browser, database or bundle was run.

## What the next merge (bundle 23) makes untrue

- First load 349.49 kB, main 349.11 kB, +0.38 kB: `docs/BUILD_REPORT.md` (K6), `docs/KPI_LOG.md` (K6),
  `autobuild/kpi.json` (K6), the step report ("Done when", "First load").
- "The helper is now `can-open-builder.ts`": the step report (Deviations); the line "TUI02S13c, `pnpm test:pwa`" of
  `docs/DECISIONS.md` then tells a past state.
- "Code c4d9233538" and run 53086794187 as the proof, with 85, 128, 97, 310, 12, 61 and 1,689 s, and the browser seconds
  (195.1): `docs/BUILD_REPORT.md`, `docs/KPI_LOG.md` (KU2a to KU2d, KU2f), `docs/DECISIONS.md` (last line), the step report.
- Readings of this code that need a new run or the words "on c4d9233538": K1 (5087, 383, 170, 86), K2 (28115), navigation
  p95 (88.2 and 97 ms), KU2g, `test:a11y` (85 passed, 478.3 s), `test:pwa` (19), 1312 files, 54 frozen files.
- "Deploy: … `git diff a2562ec47d c4d9233538`" and "the join with main a2562ec47d has no review report".
