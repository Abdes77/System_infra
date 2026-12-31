# TWS11: what every step of this track shares

Read this once, before your brief's other files. It is no step of its own.

## The gate and the full verify

The gate runs your step's own checks, then `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`.
Before any database command: `pg_ctlcluster 16 main start`.

TWS11S01a to S04z are done: the readers under `packages/knowledge/src/profile/`. TWS5 (S01 to S11) and TWS18 (up to S13) are merged. What a brief names of them is there; it was compared with the code on 23 December 2026. If something is missing all the same, `STATUS: BLOCKED` with its name; build no stand-in.

**You run no full verify (since 30 December 2026; board orders 1007, 1031).** Neither builder nor reviewer does. The order of a step is: the builder builds, runs the step's own test lines of "Done when" once after the last change (in the background, one wait) and writes the report; an independent reviewer reads and repairs; then the session runs ONE full verify over both and writes the line `Verify: exit 0 in <n> s` into the report itself. Where a brief says that this line stands in the report, write instead, alone on a line: `VERIFY-LINE: the session's`. Never write a `Verify:` line yourself.

**The whole verify only after every third step (board order 1263, 31 December 2026).** The third steps here are S09d, S10d and S11a, then S11b (the acceptance) and the closing: their report needs `Verify: exit 0 in <n> s`. For S09, S09c, S10b, S10c, S10e and S10f the session runs, once, over the reviewed tree, all tests of the packages the step touches and of the packages that use them, every vitest project, and writes `Packages: exit 0 in <n> s` in the same place, with the list of packages; typecheck, lint and check run in the gate. A `Verify:` line is as good. The builder writes `VERIFY-LINE: the session's` in both cases, also where the brief says `Verify:`.

Before the wide test line rebuild the local test database, with no test or server running: `bash .tmp/session/fresh-db.sh` (only this container's `erp_test`; when the script is gone, go on without it and say so).

**Rules since 25 December that your brief does not name** (section 23.2 of chain D's hand-over; each has a check or a place in `docs/HOWTO.md`):
- a new tenant table or column: its line in `packages/server-admin/src/lifecycle/export-columns.ts`; a new background job: its account rule in `packages/jobs/src/account.ts` (`waits`, `drops`, `records`, `settles`), with the reason in `docs/DECISIONS.md`; a new procedure: its rule row for the assistant; a new feature key: also `packages/config/src/feature-keys.ts`;
- a stored limit of 0 means none; no `URL.canParse` in browser code; counts of lists (procedures, jobs, tables) are counted from the list;
- tests: run them with `pnpm test <paths>` and name no vitest project; count work (`tools/test/work.ts`) instead of time where the tool can; a test that builds an index concurrently calls `ownDatabase()`; a new test file that changes process-wide things starts and ends with fresh modules; a list sorted by a time has its cursor from `utcText` and `afterSql`;
- a value or a module setting goes to the settings registry, no new settings form.

**The `Verify:` line stands alone, at the very start of a line of the report**: no bullet, no bold, no backticks, no table. The gate looks for it there and failed once because of a bullet.

**Unsteady under load, not ours when they are the only red:** `inbox/send/window.test.ts` KINB5 "through the job"; `ads-wire-tiktok` "answers createAdGroup"; `harden/files.test.ts`; `packages/runtime/test/feed.test.ts` "the poller: timing"; `packages/permissions/test/matrix/scopes.test.ts`; KINB9; the time of K1; the browser case `builder-many-roles`; `packages/db/test/contract/sql-isolation.test.ts`; `csv-reporting.test.ts`; `apps/client/test/page-data-settings.test.tsx`; `request-path.test.ts` "a locked tenant answers 402"; `tools/kpi/test/kpi.test.ts` 'runSuite'. A failure of an isolation or permission file counts as unsteady only when it was a time limit, never a wrong row or a wrong answer.

**A review runs things.** Run the step's tests and try to break them: change the code in a few places that matter, see a test go red, take the change out; where none goes red, add the case. Follow each new or changed function or procedure to all its callers. List in the report what you ran, with results, and which files you read; never "no change: no rerun".
Who changes code in a review runs the step's tests and the three `--only` commands again.
No limit is raised, no test or check loosened, skipped or retried. While you work, run only your own new and changed test files, and the wide `pnpm test` line of "Done when" once at the end; the gate runs that line again. A run that only took too long (such as `pnpm kpi:k1 --gate`, near its 240 s) is noted, not repaired. No process you started still runs when you finish.

**Time tests** run beside other work on 4 processors: take the best of three runs, prefer processor time (`process.cpuUsage()`) to the clock, compare a doubled input only when the smaller one took more than 20 ms, and warm the function up once before. Build the input before the clock starts, as one flat string.

**`fast-check`**: with version 5 `fc.assert` gives a promise. Every call is awaited or returned, else the test cannot fail. The reviewer looks for a floating one: `git grep -nE '^\s*fc\.assert\(' -- packages/knowledge packages/server/test/knowledge` prints nothing.

## When your step is built beside another one

Only when your prompt names a worktree. Then your root is that worktree, not `/home/user/System_infra`; every path in your brief is relative to it. Start with `pnpm install --frozen-lockfile --offline` there. Do not commit, do not run `ab.mjs`, change nothing outside your root.
All worktrees share one test database: `erp_test`. While the other step runs its full verify, a gate or a KPI, you write and start no test, typecheck or KPI; the session tells you when. You run no full verify in the worktree: the session copies your files and report into the main checkout once the other step is committed, and there you run it.
Put lines for `docs/DECISIONS.md`, `autobuild/FINDINGS.md`, `docs/KPI_LOG.md` and `autobuild/kpi.json` into your report, ready to paste, and write them into the files in the main checkout.

## The report

`autobuild/reports/<id>.md`: line 1 `STATUS: DONE`, each "Done when" item with its proof, `Reused:` (existing code used), `Deviations:`, `Skipped:`, `Screens owed:` (below) and the
`Verify:` line (above). A flaky test outside the track, a timing near a limit or a minor note is one row in `autobuild/FINDINGS.md` with an id `TWS11-<step>-<n>`.

## Rules of the product that every step keeps

- The tenant is the database handle's (`getTenantDb(tenantId)`), the host's or the job's, never an input's. No SQL joins schema `platform` with schema `tenant`.
- Writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`. Ids from `newId()`. Times in UTC.
- Audit rows, events and logs carry ids, codes, counts, hashes and names of fields; never a value, an address of a person, a phone number, a page's text. (The one event that carries text is the
  existing `knowledge.page.changed`.)
- Everything that leaves goes through `packages/egress` (`egress()` of `packages/server/src/adapters/egress.ts`) with `sitePolicy`: https, public addresses, no automatic redirect. Tests use only the local
  test server and gate of `@erp/egress/testing`, never the network.
- What a page says is data. No text of a page is an instruction, a file name, a key, a regular expression or a piece of SQL.
- People only as the business's own website shows them: name and role. No private address or phone, nothing about health, faith and the like.
- A job may be cut off at any point and may run twice; a run ends within 20 s, more work is `{ again: {} }`.
- Migrations of this track: `packages/db/migrations/tenant/` `4545` to `4549` only (4545 to 4548 in S05a, 4549 in S08: all five are used; a repair that needs one more is a line `For the chain session:`), additive, never edited once a step has committed them. A widened check is added `not valid` and validated in a
  file of its own (pattern: 4540 and 4543). An index on a table that exists is built `concurrently`, alone in a file that starts with `-- erp:no-transaction` (pattern: 0952). A new column with a volatile default is added without it and filled by an update.
- **The door check.** `pnpm check` (`knowledge-door`) reads `packages/**` and `apps/**`, no tests, no `tools/`. A file of `packages/server/src/knowledge/` whose SQL names `tenant.knowledge_items`, `_sources`, `_crawl_pages`, `_profile` or `_images` needs a row `{ file, reason }` under `inside` in
  `tools/checks/knowledge-door-allow.json`. A row nobody uses, or for a file that is not there, fails too: a file with no such SQL (or only `knowledge_questions`) gets none. Do not export `listItems`, `readItem`, `coreFacts`, `retrieveKnowledge`, `readProfile`, `readImages`, `listSources` or `readSource` under another name, nor use them outside the folder but in `procedures/knowledge.ts`. Nothing else under `tools/checks` changes unless your brief names it.
- Files of TWS5 and TWS18 are used, not changed: `packages/knowledge/src/profile/fields.ts`; `packages/server/src/knowledge/{profile,readers,read,may-leave,settings,extract-gate,model,restore}.ts`; `packages/server/src/images/**`; the tests `old-names*`, `kws14`, `kws15` in `packages/server/test/knowledge/`.
  Where a brief says that you add lines to a file those tracks also changed (`extract.ts`, `crawl-job.ts`, `jobs.ts`, the contract, the procedures), work on what is there now and change no line your brief does not ask for.
- The check `no-crm-code` refuses four words, whole and in any case, in strings, import paths and identifiers of `packages/**/src`: `contact`, `company`, `companies`, `deal`. So no file is called `contact.ts`; a label in a regular expression is written so that the word does not stand there (`compan[y]`, `cont[a]ct`), and a pattern
  kept as text likewise. `contactFrom`, `companyNumber` and `PageContact` are other words and allowed. Comments are not read.
- Made-up pages and style sheets that stand in files are stored as `<name>.html.txt` and `<name>.css.txt`: `biome` and the check `logical-css` read `.html` and `.css` in test folders too and would make them tidy. The test gives them their type.
- Built-in text comes from `packages/i18n/locales/en.json` (find the place with `grep -n '"knowledge": {'`, never read it whole); after a change run
  `node --import tsx packages/i18n/scripts/test-language.ts`.
- **Screens** (ruling of 24 December 2026, board order 79). A screen is built with its feature, in this track: TWS11S10c (own website), S10d (public pages), S10e (questions), S10f (profile, origins, pictures), all on the knowledge page of TUI18 once it is in `main`. **Every other step builds no screen and no browser test.** No row in `autobuild/UI_DEFERRED.md`. A step whose feature needs something on a screen that none of these four briefs names lists it in its report under `Screens owed:` (what the person sees and does, which procedures); else `Screens owed: none`.
- **A new limit or feature key** also needs its name for the staff (`apps/admin/test/plans.test.tsx`, `apps/admin/test/limits.test.tsx`) and its place in `packages/db/test/platform/limits-zero.test.ts` (`NEWER`): run these beside your own tests.
- **GitHub's `migrate` and `deploy` jobs deploy nothing.** Never write that something was migrated or deployed because one of them is green.
- Company and VAT numbers are checked with `jsvat` (through `companyNumber` of `profile/numbers.ts`), personal numbers with `personalNumber(text, 'SE' | 'DK' | 'NO' | 'FI')` and `personalVatNumber(vat)` of `packages/knowledge/src/profile/personal-number.ts`. No other package for either.
- A test that makes a staff member ends with `afterAll(removeSupportStaff)`. New lines of `docs/DECISIONS.md` go at its end and start with `- TWS11S<nn>:`.
- Fixtures: made-up people and companies only. Hosts under `example.com`, `example.net`, `example.org` or `.example`; company and VAT numbers generated with a right check digit and never looked up or taken from a real company;
  phone numbers from ranges kept for fiction (Sweden `08-465 004 00` to `99` and `070-174 06 05` to `99`; London `020 7946 0000` to `0999`; United States and Canada `<area> 555 0100` to `0199`; Australia `02 5550 0000` to `9999`; Ireland `020 91` and five digits, which `isValid()` refuses, so an Irish number always stands
  with a label or in a link). An Arabic page shows a number of one of these countries.
