# TIMPVWS06c · The texts still missing, and the walk with its room

## Outcome

Every code a read can show has its words in both locales, and the way from "Start a new import" to the first rows of a platform is proved in a real browser, without the browser suite growing.

## Read

- autobuild/SPEC.md: Q40.349, "Screens"; the reports of S06a and S06b
- `autobuild/RULES.md` rules 16 and 17; docs/REQUIREMENTS.md sections 4.2 and 23; the look of autobuild/designs/vanyre/BRIEF.md (boards 13, 21 v2, 25, 28)
- TIMPSC as it is in `main`: autobuild/specs/TIMPSC/SPEC.md sections 3, 4 and 6 (page, frame, steps, texts, first load) and what its archive under autobuild/archive/TIMPSC/ says of words and pictures (`steps/_common.md`). **The merged code is right where a name here differs**
- packages/server/src/intake/sources/*.ts (where notices are made), packages/server/test/intake/sources/google-harden.test.ts from line 2500 (how codes are found in the files and held against the catalog); packages/i18n/locales/en.json, `connectors`; autobuild/handoff/TIMPVM/NOTICES.md
- e2e/{egress,helpers,journey,db}.ts, e2e/README.md, e2e/connections.spec.ts, e2e/a11y/connections.spec.ts, e2e/a11y/scan.ts, e2e/extras/data-imports-{helper,start.spec}.ts; packages/server/src/adapters/egress.ts (the file fake: an answer for `<host><path>`); docs/HOWTO.md "Skip or exclude a browser test"

## Owns

- `connectors.importNotices` (and what of `importErrors` is missing) in the catalog; `test/intake/connected/texts.test.ts` (new); `data-imports/source/**` for what walk and pictures show to be wrong
- e2e/extras/data-imports-connected.spec.ts (new), data-imports-helper.ts (additions), the three old specs named in the gate (merging visits), e2e/README.md, e2e/pictures/timpvw.shots.ts; `data-imports-source-other-user.test.tsx` (new)

## Do not change

docs/acceptance/suites.json, playwright.config.ts, any limit of time or number. No assertion of an old spec goes. No code of the server: a notice that cannot be explained is a finding in the report.

## Interfaces

- **Texts.** On 30 December 2026 without one: codes of Airtable, Notion, Pipedrive and Jobber (about 35, among them `base_too_large`, `field_broken`, `table_not_readable`, `computed_columns`, `rows_gone`, `files_without_record`, `lines_not_read`, `custom_fields_hidden`) and those this track adds (`rows_repeated`, `mark_not_kept`, `deleted_not_kept`, `other`). `texts.test.ts` finds the codes in the files of `intake/sources/` and `intake/connected/` by itself, as `google-harden.test.ts` does: 0 without a text in `en` and `ar-XB`, with the number where the notice has one. Each text says what is missing in the import and what the person can do; plain words, no word of the code.
- **The walk**: one test with `test.setTimeout(20_000)`, on `gallery` as `adminOfGallery`: "Start a new import", Pipedrive, a made-up token, connected; two objects chosen, started, read, rows seen; reload, still there; accessibility scans of three states, English and mirrored. The platform's answers come from `setAnswers` for the few paths of Pipedrive's fake it needs. It removes connection, import and answers at its end, also after a failure. Every wait is for something on the page; no `waitForTimeout`; no file under `e2e/a11y`.
- **Room.** Before any change the time of the old specs on this machine (Playwright's own report, one reading), then merge visits of one page in `connections.spec.ts`, `a11y/connections.spec.ts` and, if that is too little, `data-imports-start.spec.ts`, every assertion kept, until they are at least as many seconds shorter as the walk is long. `Room:` in the report: seconds before, after and of the walk, and each merge with its assertions before and after. Too little room is more merging, never a raised limit.
- **Another user**: sign-out and sign-in as somebody else in the same tab with a sign-in, a question for objects and a run on their way: nothing of the first one's import or connection is shown, asked for or kept, `sessionStorage` included.
- **Pictures**: all of S06a and S06b side by side with TIMPSC's: one head, one place of the main button, one way to say a state; correct what differs here.
- **K6**: `K6_STEP=TIMPVWS06c pnpm kpi:k6 --gate` through the gate's `locked`, once; a red one is explained, never measured again until it is green. Its row stays in docs/KPI_LOG.md.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check. **While a whole run is at work** (`/tmp/timpvw-<group>-verify.log` without a last line `exit <n>`) no tests, typecheck, lint or `static` beside it: its time tests go red.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step with TIMPVWS06, TIMPVWS06a, TIMPVWS06b.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS06c.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- `texts.test.ts` passes with `texts:` for notices, errors and the codes of this track; `google-harden.test.ts` passes unchanged
- `node autobuild/steps/timpvw-gate.mjs locked pnpm test:e2e …` with the four specs of the gate passes; `node tools/checks/e2e-gate.mjs --reviewed` exits 0; `Room:` shows that nothing was added to the suite's time
- `data-imports-source-other-user.test.tsx` passes with `other user:`; `node autobuild/steps/timpvw-gate.mjs locked pnpm test:pictures timpvw` passes, looked at
- K6 is met and has its row; `First load:` in the report
- `static` exits 0

## Out of scope

The whole browser suite (the chain session's, before the merge); new screens; texts of other tracks.

## Note for the reviewer

Go through the old specs assertion by assertion against `git show`. Then read twenty of the texts as somebody who has never seen this app.

## Order 507 (holds for every screen of a platform)

- Uploading the customer's own export is the first way offered, always; a platform comes after it.
- A way in by a pasted token has its own feature key, off. No screen offers it where the vendor's terms forbid it or are unclear (`docs/HUMAN_TODO.md`, 12.TIMP-1, and the vendor notes): not even with the key on. Which entries may be offered is one list in the code, by connector, each with the terms it rests on; an entry that is not in it is shown nowhere. Tests hand in a list of their own; the browser walk uses a connection that is there already.
