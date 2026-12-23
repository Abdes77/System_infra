# TADL2: what every step shares

Every brief lists this file under "Read". When texts disagree: the merged code; then `autobuild/SPEC.md`; then
`docs/design/part-41.md`. Where a brief says "settled here", follow the brief. Print a requirement in full with
`node autobuild/steps/tadl2-checks.mjs req Q41.1588 …`; do not read the whole spec.

## 1. The gate, and what you run

- A step's gate runs its own test command, `tadl2-checks.mjs scope`, `report`, `verified`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
- **Builder, once, last:** `pg_ctlcluster 16 main start`, then the full `pnpm verify` to its end in the background
  (it takes 1,000 to 1,900 s; wait in calls of under ten minutes, never end your turn while it runs). **Nothing else runs in
  the container beside it**: no second test run, server or other builder. When a second step is built at the same time in its own tree, the
  two full runs go one after the other; look with `pgrep -f "tools/verify.mjs|vitest"` first and wait.
- Exit 0 gives the line `Verify: exit 0 in <s> s` in your report. A red run is not exit 0. A test of ours is fixed at its
  cause. A test the track does not touch: run that file alone; when it passes alone, add a line to `autobuild/FINDINGS.md`
  (id `TADL2-F<n>`, file, test, how many runs) and run the full verify again. Never close on a red run; never raise a
  limit, loosen, skip, retry or remove a test.
- **A reviewer never runs the full `pnpm verify`.** This replaces reviewer rule 4 of `autobuild/RULES.md` and the sentence about `pnpm verify` in the
  reviewer's prompt. It runs the step's own checks and the three `--only` phases. When it changed code its report has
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
- **Who builds what in the core.** Q41.1519 as a whole, the exception and `open_group` included, is **asked, not yet in TADS's briefs at
  `c4575f279`**; S05 compares the merged code with it member by member and gives the chain session the list. By the spec TADS checks the exception of Q41.1588 itself (TADSS09a); the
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
  TADL2S04a, S04b and S06a put new cases into `cases/more-<step id>.json` and leave the existing files alone: a correction of an existing case waits,
  as a line in `docs/DECISIONS.md`, until the steps are joined; TADL2S05 makes it. Otherwise a case that is wrong is corrected with one line in `docs/DECISIONS.md` that says why, never bent to the code.
- **Types in tests.** `packages/server/tsconfig.json` covers `src` only: `--only typecheck` says nothing about our tests. Check yours once
  with a config below `.tmp/` that extends it and includes `PT`, and say so in the report.
- Size: about 770 lines of code and tests, a dozen files (JSON does not count). More is no failure: finish and write
  `Size: <code> + <tests>`. Never cut a rule to fit.
- Existing code first (builder rules 14 and 15): the brief names it. The report has the line `Rule 14:`.
- A choice of yours: one line `- <step id>: …` in `docs/DECISIONS.md` at the end of `## Final build, track TADL2`
  (the heading stands there). `docs/HUMAN_TODO.md` only where the brief names a line.

## 4. Reviews

- Every review: Opus, high, by an agent that did not see the work. It writes its own list of attacks before it reads the
  builder's tests.
- **Fable, high, only reads, three times**: before the review of TADL2S09, and at the start of TADL2S18 and TADL2S19. The reader did not see the work,
  reads what the brief names, answers the brief's question and writes `autobuild/reports/<step id>.fable.md`: each finding MUST or SHOULD, file and line,
  the way in; or "none", with what was read. It changes nothing else. **An Opus agent then writes the test for each finding and repairs it**: in S09 the
  reviewer, in S18 and S19 the builder. The report's line `Read by:` names the reader's model.
- Above 70 % of the week's Fable usage the reading runs on Opus at high, by an agent of its own, and the Opus agent adds one line at the end of
  `autobuild/FABLE_OWED.md`: `| TADL2 | <step id> | <what Fable is to read> (done on Opus at high) | git log --oneline --grep '^<step id>' |`
- Nothing runs above `high`.

## 5. The report

Line 1 `STATUS: DONE` or `STATUS: BLOCKED`; each "Done when" item with command and result; `Verify: exit 0 in …`; `Rule 14:`;
`Deviations:`; `Provides:` (exported names with signatures); `Skipped:`; `Size:`. **A label and its answer stand on the same line.**

## 6. Note to the session

Not for builders and reviewers.

- **The pause before TADL2S05.** `ab.mjs next` issues S05 as soon as the last free step is closed; nothing stops it. So before the gate of the review of
  the **last** free step: `node autobuild/ab.mjs pause "waits for TADM and TADR in main"`. When both are in `main`: merge `main` here, `pnpm install`,
  then `node autobuild/ab.mjs resume`.
- **Two steps side by side** (S01 with S02, then S03; S04a, then S04b, with S06a) never share a working tree: the gate commits with `git add -A`, the three
  `--only` phases read the whole tree, `ab.mjs` knows one current step, and a failed step is stashed whole. The step `ab.mjs` has issued is built here. The other one
  is built ahead in a separate worktree **outside the repository**:
  1. `git worktree add --detach <folder outside> <commit it depends on>`, there `pnpm install --frozen-lockfile`. It starts only when every step it depends on is closed.
  2. Its builder works there by the same brief and contract, its report included. The full `pnpm verify` still has the container to itself: one at a time.
  3. When `ab.mjs` issues that step here: no builder is started; its patch is applied (in the folder `git add -A` and `git diff --cached --binary HEAD > <patch>`; here `git apply --3way
     <patch>` on a clean tree), the report included, then the gate runs as after a builder. **No git merge**: `scope` reads commits without merges. Only added lines of
     `docs/DECISIONS.md` can clash: keep both.
  4. `git worktree remove --force <folder>`. Review and repairs happen here.
- **Three readings on Fable** (section 4). The plan's file names `opus` everywhere, because a `fable` in its list of models would also give failed build steps to
  Fable (the ladder of `ab.mjs`), and Fable builds nothing. The session starts each reader itself, model `fable`, effort `high`, usage at most 70 %, and waits for
  its file: (1) S09, when the build gate has passed and the review is issued, before the issued reviewer; (2) S18 and (3) S19, when the step is issued, before the issued
  builder. The issued agent's prompt gets one more line: "Read autobuild/reports/<step id>.fable.md first." In S19 a second reading of the money repairs follows after the build gate,
  before the issued reviewer; the reviewer repairs what it finds.
