# TWS11: what every step of this track shares

Read this once, before your brief's other files. It is no step of its own.

## The gate and the full verify

The gate runs your step's own checks, then `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`.
Before any database command: `pg_ctlcluster 16 main start`.

**Steps TWS11S01a, S01, S01b, S02, S03, S04** are built early. Do NOT run the full `pnpm verify` there and write no line `Verify: …`: TWS11S04z runs it once on the tree that holds them all.
Run your step's commands and the three `--only` commands.

**S01, S01b, S02, S03, S04 (and later S10a) are built side by side, each in a git worktree of its own outside the repository.** Your root is the worktree you were given, not `/home/user/System_infra`, whatever another text says; every path in your brief is relative to it.
Start with `pnpm install --frozen-lockfile --offline` there. Do not commit, do not run `ab.mjs`, change nothing outside your root. Your report goes to `autobuild/reports/<id>.md` in your worktree; the orchestrator copies it and your files.
In S01 to S04 change no file your brief does not own (the gate lists the changed files), `docs/DECISIONS.md`, `autobuild/FINDINGS.md` and `packages/knowledge/src/index.ts` included: put such lines into your report under `Decisions:` and `Findings:`, ready to paste; TWS11S04z writes them.

**In TWS11S04z and from TWS11S05a on**, when your work and the rest of your report are done (`<id>` is your step), you run the full verify once to its end:

1. `mkdir -p .tmp && rm -f .tmp/<id>-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/<id>-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/<id>-verify.log' >/dev/null 2>&1 &`
2. Repeat until it prints `exit <code> in <n> s` (each call ends within 9 minutes):
   `for i in $(seq 1 17); do tail -n 1 .tmp/<id>-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/<id>-verify.log`
3. `exit 0`: write `Verify: exit 0 in <n> s` into your report. Any other end: repair what this track broke, start again from 1. A failing test outside the
   track that passes alone (`pnpm test <file>`) is a row in `autobuild/FINDINGS.md`; run again, at most three times in all, then `STATUS: BLOCKED` with the
   failing tests. Never write a line the log does not show.

A reviewer who changes code runs the step's tests and the three `--only` commands again, not the full verify. No limit is raised, no test or check loosened, skipped
or retried. While you work, run only your own new and changed test files: the full verify is your proof for the wide `pnpm test` line of "Done when", and the gate runs that line itself. A run that only took too long (such as `pnpm kpi:k1 --gate`, near its 240 s) is noted, not repaired. No process you started still runs when you finish.

**Time tests** run beside other work on 4 processors: take the best of three runs, prefer processor time (`process.cpuUsage()`) to the clock, compare a doubled input only when the smaller one took more than 20 ms, and warm the function up once before.

## The report

`autobuild/reports/<id>.md`: line 1 `STATUS: DONE`, each "Done when" item with its proof, `Reused:` (existing code used), `Deviations:`, `Skipped:`, and where the full verify is yours the
`Verify:` line. A flaky test outside the track, a timing near a limit or a minor note is one row in `autobuild/FINDINGS.md` with an id `TWS11-<step>-<n>`.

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
- New SQL on a `tenant.knowledge_*` table in a new file of `packages/server/src/knowledge/` needs a row `{ file, reason }` under `inside` in `tools/checks/knowledge-door-allow.json` (TWS5S10 made that list
  for this); nothing else under `tools/checks` changes unless your brief names it.
- Files of TWS5 and TWS18 are used, not changed: `packages/knowledge/src/profile/fields.ts`; `packages/server/src/knowledge/{profile,readers,read,may-leave,settings,extract-gate,restore}.ts`; `packages/server/src/images/**`.
  Where a brief says that you add lines to a file those tracks also changed (`extract.ts`, `crawl-job.ts`, `jobs.ts`, the contract, the procedures), work on what is there now and change no line your brief does not ask for.
- The check `no-crm-code` refuses four words, whole and in any case, in strings, import paths and identifiers of `packages/**/src`: `contact`, `company`, `companies`, `deal`. So no file is called `contact.ts`; a label in a regular expression is written so that the word does not stand there (`compan[y]`, `cont[a]ct`), and a pattern
  kept as text likewise. `contactFrom`, `companyNumber` and `PageContact` are other words and allowed. Comments are not read.
- Made-up pages and style sheets that stand in files are stored as `<name>.html.txt` and `<name>.css.txt`: `biome` and the check `logical-css` read `.html` and `.css` in test folders too and would make them tidy. The test gives them their type.
- Built-in text comes from `packages/i18n/locales/en.json` (find the place with `grep -n '"knowledge": {'`, never read it whole); after a change run
  `node --import tsx packages/i18n/scripts/test-language.ts`. No screen and no browser test in this track: what a screen needs is one line in the report for `autobuild/UI_DEFERRED.md`.
- A test that makes a staff member ends with `afterAll(removeSupportStaff)`. New lines of `docs/DECISIONS.md` go at its end and start with `- TWS11S<nn>:`.
- Fixtures: made-up people and companies only. Hosts under `example.com`, `example.net`, `example.org` or `.example`; company and VAT numbers generated with a right check digit and never looked up or taken from a real company;
  phone numbers from ranges kept for fiction (Sweden `08-465 004 00` to `99` and `070-174 06 05` to `99`; London `020 7946 0000` to `0999`; United States and Canada `<area> 555 0100` to `0199`; Australia `02 5550 0000` to `9999`; Ireland `020 91` and five digits, which `isValid()` refuses, so an Irish number always stands
  with a label or in a link). An Arabic page shows a number of one of these countries.
