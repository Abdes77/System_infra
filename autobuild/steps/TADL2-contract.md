# TADL2: what every step shares

Every brief lists this file under "Read". When texts disagree: the merged code; then `autobuild/SPEC.md`; then
`docs/design/part-41.md`. Where a brief says "settled here", follow the brief. Print a requirement in full with
`node autobuild/steps/tadl2-checks.mjs req Q41.1588 …`; do not read the whole spec.

## 1. The gate, and what you run

- A step's gate runs its own test command, `tadl2-checks.mjs scope`, `report`, `verified`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- **Builder, once, last:** `pg_ctlcluster 16 main start`, then the full `pnpm verify` to its end in the background
  (it takes 1,000 to 1,900 s; wait in calls of under ten minutes, never end your turn while it runs). **Nothing else runs in
  the container beside it**: no second test run, server or other builder. When a second step is built at the same time, the
  two full runs go one after the other; look with `pgrep -f "tools/verify.mjs|vitest"` first and wait.
- Exit 0 gives the line `Verify: exit 0 in <s> s` in your report. A red run is not exit 0. A test of ours is fixed at its
  cause. A test the track does not touch: run that file alone; when it passes alone, add a line to `autobuild/FINDINGS.md`
  (id `TADL2-F<n>`, file, test, how many runs) and run the full verify again. Never close on a red run; never raise a
  limit, loosen, skip, retry or remove a test.
- **A reviewer** runs the step's own checks and the three `--only` phases, not the full run. When it changed code its report has
  the line `Changed after the full run:` with the files; the next step's full run covers them.

## 2. Free steps and after-steps

- **[free]**: uses only what is in `main` on 23 December 2026 (`3d3529be`) and types quoted in the spec, which it holds in a
  file of its own. It imports nothing from `@erp/ads`, `advertising/{binding,core,changes,limits,transport,managed,accounts}`.
  Nothing of an unmerged branch is copied, merged or built against. The gate runs `free`.
- **[after …]**: starts only when the named tracks are in `origin/main` and `main` is merged in here; the gate runs `needs`.
  TADL2S05 is the first of them; it corrects names, files and commands of every later brief against the merged code before they
  run. **Read `docs/DECISIONS.md`, "TADL2: names that differ from the specs", before you use a name of another track.**
- A *name* that differs: use the merged one, one line there. A *behaviour* that is missing in the claim, the guard or the door:
  `STATUS: BLOCKED` with the exact need. Never write a replacement.

## 3. Rules of the track

- **No call to an advertising platform's API, no real credential, nothing that spends, no deploy, no migration, no screen, no
  browser test, no new permission, no feature key switched on.** Vendor documentation pages may be read. A fixture names the
  page and the date read; what no page shows is `confirmed: false`.
- **Never edited**: `packages/ads-wire-linkedin/src/wire.ts`, `packages/ads/**`, another platform's wire,
  `advertising/changes/{claim,record,read-back}.ts`, `advertising/sync/structure.ts` (wherever the merge put it),
  `advertising/{funds,planner,policies}/**`, `platforms/shared` (but for the one case S15 adds) and `platforms/live-file.ts` (TADR's), `connectors/**`, `inbox/**`,
  `templates/crm/**`, `tools/checks/**`, `docs/design/**`, `docs/plan/**`, `autobuild/specs/**`. Core files are edited only by
  S07, S08 and S09, only those their briefs name; each edit stands behind the name `linkedin` and has a case that another
  platform behaves as before.
- **Who builds what in the core (settled with TADS and TADH).** TADS checks the exception of Q41.1588 itself (TADSS09a); the
  binding alone could not. TADS also does, for every platform: a create that comes out twice (`created_twice`), the pause of a
  create that came out different, reading the stops again before every raising step, and the mirror from `keep().object`. TADH
  may have built the door's entries (its step TADHS16d).
- **TADC** sends two kinds of result, `qualified` and `won`: one conversion rule per kind and account; a LinkedIn campaign is
  tied to it by our extra `tieConversion`, when it is made or before a pair's first result.
- Words: a *group* is LinkedIn's campaign group, our `campaign`; a *LinkedIn campaign* is our `ad_group` and holds the daily
  budget and the end; a *creative* is our `ad`; a *Page* is our identity.
- **Folders.** `P` is `packages/server/src/advertising/platforms/linkedin`, `PT` is
  `packages/server/test/advertising/platforms/linkedin`, `W` is `packages/ads-wire-linkedin`. The test command of S01 is
  `pnpm test packages/server/test/advertising/platforms/linkedin`.
- Money is whole minor units with a currency; days are `YYYY-MM-DD` in UTC (LinkedIn's budget day); a function that decides
  takes `now` and never reads the clock. No vendor URN and none of the words `tools/checks/no-crm-code.mjs` refuses in a string
  of `packages/server/src`: URNs exist only in the wire.
- **Cases first.** `PT/cases/*.json` (TADL2S01) hold what must come out. A step asks for its cases with the literal
  `casesFor('<its step id>')`; the gate looks for it. A new case (a hole you find) is added by the step that finds it, before its code.
  A case that is wrong is corrected with one line in `docs/DECISIONS.md` that says why, never bent to the code.
- **Types in tests.** `packages/server/tsconfig.json` covers `src` only: `--only typecheck` says nothing about our tests. Check yours once
  with a config below `.tmp/` that extends it and includes `PT`, and say so in the report.
- Size: about 770 lines of code and tests, a dozen files (JSON does not count). More is no failure: finish and write
  `Size: <code> + <tests>`. Never cut a rule to fit.
- Existing code first (builder rules 14 and 15): the brief names it. The report has the line `Rule 14:`.
- A choice of yours: one line `- <step id>: …` in `docs/DECISIONS.md` under `## Final build, track TADL2` (add the
  heading once). `docs/HUMAN_TODO.md` only where the brief names a line.

## 4. Reviews

- Every review: Opus, high, by an agent that did not see the work. It writes its own list of attacks before it reads the
  builder's tests.
- **Fable, high, for three readings only**: TADL2S18, TADL2S19 and the review of TADL2S09. The plan's file names `opus` for them,
  because a `fable` in its list of models would also give failed build steps to Fable (`ab.mjs`, the ladder), and Fable builds
  nothing. The session starts these three agents itself with the model `fable`, effort `high`, when the week's Fable usage
  is at most 70 %. Above that they run on Opus at high and the reviewer adds one line at the end of
  `autobuild/FABLE_OWED.md`: `| TADL2 | <step id> | <what Fable is to read> (done on Opus at high) | git log --oneline --grep '^<step id>' |`
- Nothing runs above `high`.

## 5. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; each "Done when" item with command and result; `Verify: exit 0 in …`; `Rule 14:`;
`Deviations:`; `Provides:` (exported names with signatures); `Skipped:`; `Size:`. **A label and its answer stand on the same line.**
