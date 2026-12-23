# Plan review of track TWS11 (the ways into the knowledge base)

One round, 23 December 2026: three independent, read-only critics read the plan of 16 steps (completeness: C1 to C15; step design: D1 to D15; cost: K1 to K14). The planning agent checked each finding against the code before applying it.
The plan has 21 steps now. `node autobuild/ab.mjs validate`: 0 errors, one warning, answered at the end.

## Applied: completeness

| No. | Finding | Where, and how | Checked |
| --- | --- | --- | --- |
| C1 | The new unique indexes on `knowledge_sources` would be refused by `check:migrations` | S05a: 4545 columns and `not valid` checks; 4546 and 4547 one `create unique index concurrently` each, `-- erp:no-transaction`; 4548 validates and drops the old index last. S08: 4549. S11b, K4 and the common file follow | `tools/checks/migrations.mjs`; `migrate.ts:274` allows one statement in such a file; pattern 0952 |
| C2 | `cleanText` takes the square of a run of blanks | S01a makes it linear, compared with the old body over generated texts, and gets an opus/high review. S05b cuts raw values and tests runs of blanks in title, description, `og:site_name`, `alt`, link text | `/[ \t]+\n/g` in `text.ts` |
| C3 | A fact archived by a crawl never came back | S05a: an archived row never counts as `unchanged`. S09: a recorded page revives this source's facts whose quote it holds, `edited_by is null` only; cases 404-then-back and paragraph-back | the `unchanged` branch goes on before the update; an unchanged page sends no event; a person's archive sets `edited_by` |
| C4 | One address over 300 characters loses the whole profile, or fails the reading | S05b: `address` beside `url`, the page row's address when the final one is longer; an error of `saveFinds` is logged and never fails the reading. S06 the same for pictures | `saveProfile` refuses all fields for one wrong one |
| C5 | Sheets and sitemap had no time inside the slice; several readers in a row could hold the worker | S05b, S05c: both asked for inside `crawlSlice` with its wrapper and robots answers, one budget of 6 s together. One budget of 1,500 ms for all readers of a page, measured through the job; the readers' own limits lowered to 300, 300, 600, 500 ms | the wrapper and the robots cache are local to `crawlSlice` |
| C6 | A picture could take longer than its share, and a killed run began with it again | S06: 5 s for robots.txt and all hops, 1 s waiting; the candidate is marked as tried before the first request, at most twice, untried first | run limit 20 s |
| C7 | A field a person cleared was asked for again, and an answer that was not kept looked accepted | S08: `askTenant` reads the stored origins; a field in `kept` gives `CONFLICT` and `skipped`, no answer stored | a cleared field is `{ value: null, from: 'person' }`, which `readProfile` leaves out |
| C8 | S10b could change the measure it is tuned on | `protect` on `kws16/`, its test and its counter in S10b; a mistake of a site is reported, only the reviewer corrects it | `protect` binds the build phase |
| C9 | The twenty websites are no proof once the readers were tuned on them | S11a writes 8 fresh websites before it opens the readers; the first reading at 90 % / 2 % is the verdict, beside the tuned one. No `--gate` for KWS16; the checks ask for a written reading; a miss is reported as a miss. KWS14, KWS15, KWS19 keep `--gate` | |
| C10 | `says` and archiving worked with the feature off | S09: only with `knowledge.profile` on; a case | |
| C11 | A daily schedule bunches readings; a first reading that failed was never due, or due always | S09: hourly; `last_crawl_at` set by the failing change; `CRAWL_STALE_MINUTES` in the selection; a case for the spread | the failing change sets none today |
| C12 | A run without confirmation still made requests | S05c: ends without a request, `failed` with `knowledge_confirm_own` | |
| C13 | An older build fails on `public_page` rows | S11b: the rollback in the runbook. S07 6b: `dropPublicPages` and a command, dry unless `--apply`, because the runbook needs something to run. S05c: the kind filter stands in the store | the old list has no filter by kind |
| C14 | A restore brings back a public page the tenant had declined | New step S09c: a hook of this track in files of its own. TWS5S09's files are not changed: one more import in `engine.ts`, one more name in three assertions | `registerRestoreReplay` takes any number of hooks |
| C15 | `safePicture`'s hash and size are not those of the stored file | S06: hash of the stored WebP bytes, width of the file, height by proportion; read back in a case | hash over width and bytes; size of the original |

## Applied: step design

| No. | Finding | Where, and how |
| --- | --- | --- |
| D1, D2 | No step carried a full verify over S01 to S04, and nothing stopped the run before S05a | New step S04z, kind `integrate`: its builder runs the verify, writes the collected lines, closes M1. The `Verify` check and the text on the orchestrator's line are gone from S01a to S04 |
| D3 | `no-crm-code` refuses the file name `contact.ts` and some labels | `details.ts`, `details-*.ts`, `fixtures-details/`; the four words in the common file |
| D4 | `biome` and `logical-css` read untidy fixtures | `.html.txt`, `.css.txt`: common file, S02, S10a |
| D5 | Nothing showed that the packages load | S01a: a check imports the four from `packages/knowledge`; another asks for the exported types |
| D6 | No step had `protect` | Every step has it. Refused in part, see below |
| D7 | `isCrawlable` refuses every sitemap | S03: only for `pages`; sitemaps by `sameSite`, `toHttps`, no port, no user name, 300 characters |
| D8, K6 | A Swedish sole trader's personal number passes as a business number | S01: refused by `personnummer.validate`, also inside a VAT number; one made-up case for each form |
| D9 | Worktrees were not described | Common file, note 1, the section below |
| D10 | Time limits flaky beside other work | Common file: best of three, processor time, ratios only above 20 ms |
| D11, K10 | `fast-check` cannot be imported by `packages/knowledge` | S01a adds it as a dev dependency; the fallback in S04 is gone |
| D12 | Who fetches the sheets, with which robots answers | As C5 |
| D13, K12 | Steps too large | S01b hours; S07b people (`extract.ts`, `people.ts`: no file of S07); S09b own sites (`sources.ts`, `public-pages.ts`, egress). S09 and S09b both touch `crawl-job.ts`, so they are built one after the other |
| D14, K5 | One chain of dependencies | `depends_on` holds real needs; the list is the order of building, because steps after the pause edit the same files (note 5). S10a may run beside S07 and S07b. S04z depends on S01a only, so that one blocked reader does not skip the track |
| D15 | An Arabic page and an Irish number had no valid number for fiction | Common file: one of the listed countries' numbers; Irish ones always with a label or link |

## Applied: cost

| No. | Finding | Where, and how |
| --- | --- | --- |
| K1 | Retries would climb to Fable | `models` is haiku, sonnet, opus; the old note 5 is gone |
| K2 | A failed Sonnet step stays on Sonnet | Note 4: started again on opus at high; `ab.mjs` unchanged |
| K4 | K1 stops at 240 s inside `accept:run` | S11b: K1 as a check of its own with 1,500 s, after `vacuumdb` while no test runs. No limit raised |
| K7 | The longest suites ran three times | S11b's builder runs them once; the gate reads `docs/acceptance/suites.json` for passes younger than S11a's commit |
| K8 | S11a ran the isolation folder twice | Out of its `pnpm test`; K1 is that folder |
| K9 | Wide test folders, then the verify that holds them | Common file: only your own files while you work |
| K11 | The owed Fable review was recorded late | Note 6: the row begins when S05a closes; S11b completes it and hands it to the chain session |
| K13 | A minute more in every verify | S10a: about 20 s, one server, one set-up |
| K14 | S10b ran the evaluation twice | `ai-eval` out of its `pnpm test` check |

## Refused

| Finding | Reason |
| --- | --- |
| K3: S02 on a cheaper model | The spec's outline puts S02 on opus at high, and the spec wins. Only the `why` was corrected |
| D6, the part "the other three steps' files" in `protect` | Those files do not exist when the step starts. `ab.mjs` hands all paths to one `git add`; with one missing path it fails and the comparison is empty on both sides, so nothing at all is protected (tried in a scratch repository). Instead S01 to S04 have a check that lists every changed file the step does not own. For the same reason each list holds only paths that exist by then (note 7) |

## How S01 to S04 run side by side

`<wt>` is `/tmp/claude-0/s/029085576646/scratchpad/wt`. The five: S01, S01b, S02, S03, S04.

1. S01a in the main checkout as usual: build, gate, review, gate. Its last gate commits it and issues S01.
2. For each of the five, from that commit: `git worktree add --detach <wt>/<step> HEAD`, then in it `pnpm install --frozen-lockfile --offline`.
3. Start five agents at once with the models of the plan. The prompt is the one `ab.mjs` prints for S01; for the others the same text with their id, title, brief and model. In each the root is replaced by its worktree. They do not commit and do not run `ab.mjs`.
4. Then one step at a time in the order S01, S01b, S02, S03, S04, in the main checkout:
   1. the step has been issued (the gate before it did that, or `next`). Only now copy, because issuing deletes an old report and takes the snapshot;
   2. copy the files the brief owns and `autobuild/reports/<id>.md` from its worktree; `git status --short` shows nothing else;
   3. gate. Red: do what `ab.mjs` prints, but in that step's worktree; once the retry has been issued copy files and report again, then gate. An attempt that failed for good on Sonnet starts again on opus at high (note 4);
   4. review in the main checkout by an opus/high agent that built none of the five, then gate. It commits and issues the next step.
   The next step's agent may still be working: wait for it, do not issue anything else.
5. `git worktree remove --force <wt>/<step>` for each, once its step is committed.
6. S04z in the main checkout: build with the full verify, gate, review, gate. It prints `milestone_closed` and issues nothing.
7. `node autobuild/ab.mjs pause "waiting for TWS5 and TWS18"`, then what S04z wrote under `Plan changes needed`. Do not run `next`.
8. When the steps of note 3 are done: merge both heads (or `main` with them) as a commit of its own, `pnpm install --frozen-lockfile`, run the check of note 7, `resume`, `next`: S05a.

File ownership (all under `packages/knowledge/`):

| Step | Files |
| --- | --- |
| S01a | `src/profile/found.ts`, `src/text.ts` (`cleanText`), `package.json`, `test/imports.test.ts`, `test/text.test.ts`; outside it `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `tools/checks/pins.mjs`, its line in `docs/DECISIONS.md` |
| S01 | `src/profile/{details,social,numbers}.ts`, `details-*.ts`, their tests, `test/profile/fixtures-details/` |
| S01b | `src/profile/hours.ts`, `hours-*.ts`, its test, `test/profile/fixtures-hours/` |
| S02 | `src/profile/brand.ts`, `brand-*.ts`, its test, `test/profile/fixtures-brand/` |
| S03 | `src/profile/sitemap.ts`, its test |
| S04 | `src/profile/merge.ts`, its test |
| S04z | `test/profile/together.test.ts`, the collected lines in `docs/DECISIONS.md` and `autobuild/FINDINGS.md`, repairs in the files above |

## The warning of `validate`

"Milestone M3 has 6 steps but no integrate step": every step from S05a on runs the full verify itself, on a tree that holds all steps before it, and an `integrate` step would stop the run once more without need. S10b and S11a exercise the steps of M3 together.

## Added after the review of TWS11S01a

`stdnum` credits python-stdnum (LGPL) with "many of the checksum algorithm sources". The orchestrator replaced it before anything imported it: step TWS11S01c (`jsvat`, MIT, and `personal-number.ts`), on which S01, S01b, S02, S03, S04 and S04z now depend. The worktrees start from its commit.

## After the merge of TWS5 and TWS18

23 December 2026, head f1731637e, run paused after S04z. The briefs S05a to S11b, `TWS11-common.md` and `plan.json` were compared with the merged code. No requirement was dropped. Where this section and an older one differ, this one holds; the arrangement of S01 to S04 above is history.

**Changed because the code is otherwise than the brief thought**

| Step | What | Why |
| --- | --- | --- |
| S05a | A page marked `internal` is held back inside `runKnowledgeExtract` with `readAiSends`; the code is a constant of `extract.ts`, tested equal to `AI_OFF` | `extract-gate.ts` lets every page through at `public` and `all`, and it imports `extract.ts`, so `AI_OFF` cannot come back |
| S05a | A finding for TWS5: facts of origin `public` stand before website facts in `read.ts` and `rank.ts` | both sort only `website` to the end; not our files |
| S05b | The crawl's gate wrapper takes time and bytes from the policy of each call | it takes them once from the slice's policy, so no budget for style sheets or the sitemap would hold |
| S05b | The binding test uses the page of `together.test.ts` and one page for each shape; the exports are listed by name; every merged field is checked again before `saveProfile` | only `brand` has a fixture folder; the index exports nothing of the readers; one wrong field refuses all |
| S05c | `readSource`, `requestCrawl` and `removeSource` take the kind too; the robots text is kept beside the rules | none looks at the kind; the cache holds only rules |
| S06 | The calls of `safePicture` and the object store as they are; a picture hidden by removing the website is visible again when it is found again | the unique hash would have kept it hidden for good |
| S07 | The limit is a member of `FAIR_USE`; readings through `requestCrawl` with the kind | the house's way for a limit |
| S08 | The stored value joins the choices of a question; a field without a question key is dropped | `MergeQuestion.values` holds only what pages say (S04 review) |
| S09 | The sentence "a value that contradicts it raises a question" is gone: a new website value replaces an old one of the web, a person's or an answer stays, neither asks | `mergeProfile` asks only when pages of one reading differ, which is what Q45.1104 says |
| S09b | Writes its own `isOwnSite` | TWS1's does not exist, nor does any reader of `SITES_DOMAIN` |
| S09c | Five lists of hook names, not three; a path of its own in the `exports` of `@erp/server` | also `knowledge-replay.test.ts` and `tools/tenant-restore/test/cli.test.ts`; the command line must not load the server |
| S10a | How `measure()` answers, and that `measureSuite` does not fit KWS16 | the runner refuses a value that is no number, `measureSuite` counts failed cases only |
| S10b | The open readings of S01, S01b, S02, S04 and S04z with a default for each decision; KWS19 in a test file of its own | findings TWS11-S01-1, S04z-1, S04z-2 and the reviews |

**Changed by the owner's board and by what a verify costs**

- `TWS11-common.md`: `fc.assert` awaited, and the reviewer's grep; no screens and no `UI_DEFERRED` row, but `Screens owed:` in the reports, collected by S11b; nothing claimed from GitHub's migrate and deploy jobs; the list of unsteady tests; `jsvat` and `personalNumber`; the rules of the door check (an unused row fails).
- One full verify for each builder, about 2,400 s; none for a reviewer. A second full run only after a repair, or once for an unknown red outside the track.
- **The `Verify:` check of S05a to S11a accepts a second line**: `Verify: exit 1 in <n> s, only known unsteady tests: <files>; each passed alone`. The order says "run alone, note it, go on", and a builder may not write `exit 0` for a red run. The gate still runs the step's own wide tests, `typecheck`, `lint` and `check`. S11b must show `exit 0`. Who does not want the second form takes it out of the ten checks; then a builder repeats the run until it is green.
- Timeouts of the checks fit: the wide test runs 3,000 to 3,600 s, K1 and K2 1,500 s. No check runs the full verify. `verify_timeout_s` is 3,600 for the case that somebody takes `skip_verify` away.
- `protect` holds TWS5's newer files too (`restore.ts`, `old-names-readers.test.ts`, KWS14, KWS15).
- Migrations 4545 to 4549 are free in this tree, in `main` and on the branches of TWS5, TWS7, TWS9 and TWS18.

**Side by side**

Every test run applies the migrations of its own tree to the one database `erp_test`, drops the scratch template of any other set of migrations, and closes test tenants older than five minutes. So S05a and S08 (migrations) stand alone. Three pairs share no file:

| In the main checkout | In a worktree | Made from the commit that closes | Files of the second |
| --- | --- | --- | --- |
| S06 | S07b | S05c | `packages/knowledge/src/profile/people.ts`, `src/index.ts`, `packages/server/src/knowledge/extract.ts`, two tests |
| S07 | S10a | S07b | `packages/server/test/knowledge/kws16/`, `kws16.test.ts`, `tools/kpi/knowledge/kws16.mjs` |
| S09b | S09c | S09 | `public-pages-restore.ts`, `packages/server/package.json`, `packages/server-admin/src/restore/`, five lists of tests, one row of the allow list |

S07b stands before S07 in the list now, so that it can close right after S06.

1. `git worktree add --detach <wt>/<step> <commit>` outside the repository, `pnpm install --frozen-lockfile --offline` in it; the prompt names the worktree as root.
2. The second builder writes and runs its own small tests while the first one writes. While a full verify, a gate or a KPI runs, the other starts no test, typecheck or KPI.
3. The first step closes. `next` issues the second; only then copy its files and report into the main checkout and paste its lines for the shared documents. There its builder runs the three `--only` checks and its full verify; then gate, review, gate.

What this saves is the writing time of three steps, not a verify: each still has its own, one after the other.

Not taken from this round: a second form of the `Verify:` line for a red run with only known unsteady tests. The gate keeps asking for exit 0 (`CLAUDE.md`); a red run is noted and run again.
