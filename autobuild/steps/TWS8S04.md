# TWS8S04 · Reading, deciding, telling

## Outcome

A company reads what its site was sent, at the site and at the lead, accepts or discards what is doubtful, and hears of new enquiries once and not a hundred times. A flood is held back without losing one real sending.

## Needs

S01a to S03. If the track session has merged main before this step, `packages/module-registry` is there (point 6).

## Read

- autobuild/SPEC.md Q45.806, Q45.808, Q45.810; "Independent review" (what a member sees of an entry whose lead they may not read); autobuild/handoff/TWS8/DIFFERENCES.md, "The screen"
- packages/api-contract/src/contract/sites.ts and packages/server/src/procedures/sites.ts (`manage`, `siteRowId`, `siteAnswer`, `mapped`), assistant/rules/sites.ts, assistant/names.ts, packages/server/test/isolation-inputs/sites.ts, packages/server/test/billing-stage/matrix.test.ts line 139
- packages/server/src/notifications/{kinds,notify}.ts, packages/server/src/tenant-admins.ts; packages/server/src/sites/door/index.ts (`countDoor`), packages/config/src/site-limits.ts
- docs/HOWTO.md: "Set `effect`", the parts on a procedure, an assistant row and a notification kind; `git show origin/main:docs/HOWTO.md` lines 5 to 160; docs/REQUIREMENTS.md 4.2; `git show origin/main:docs/design/part-60.md` 4.1, 4.2, 4.8 and section 11, rule R-A

## Existing code first

The caller's own store of the request (as other procedures take it from the context) decides who sees a lead; `notify` with its `dedupeKey`; `tenantAdmins`; the cursor helpers other lists use; `accessContext`/`tenantContext`. Nothing of these is written again.

## Owns

- packages/api-contract/src/contract/site-entries.ts (new) and one member `entries` in the group `sites`; packages/server/src/procedures/site-entries.ts (new) and one line where `sites` is put together
- packages/server/src/sites/entries/{read,decide,tell}.ts, and form.ts for the day's limit; tests in packages/server/test/procedures/site-entries.test.ts and packages/server/test/sites/entries/
- rows for the assistant in packages/server/src/assistant/rules/siteEntries.ts (new; `defineRules('sites', { 'entries.list': … })` takes a second call for a group) with its import in rules/index.ts, titles and words in the catalogs, the notification kinds and their words, rows in the isolation inputs, the K2 matrix and the billing-stage matrix; packages/server/src/jobs/index.ts (one line), packages/server/test/isolation-jobs/site-entries.ts
- packages/module-registry/src/modules/sites.ts and its line, only if the folder is in the branch; docs/DECISIONS.md (end)

## Do not change

Files of the other tracks, beyond the lines named under "Owns": TWS1 (packages/server/src/sites/*.ts and its tests, apps/site/server/*.ts, packages/api-contract/src/contract/sites.ts, packages/server/src/procedures/sites.ts), TWS7 (packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs), TWS18 (packages/server/src/sites/door/**, packages/server/src/images/**). A fault there, or a name that is missing, goes into the report under `For the chain session:` with a way to repeat it; it is never copied and never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/middleware/stage.ts, tools/checks/**, autobuild/plan.json, the briefs and reports of TWS1, TUI02 and TUI09. Nobody changes a check of its own step.

## Interfaces

1. **`sites.entries.list` and `sites.entries.get`** (feature `sites.forms`, scope tenant, grant `customize`, effect `read`). List: `{ siteId?, state?, suspect?, cursor?, limit ≤ 50 }`, the newest first, `(created_at, id)` as cursor. A row: id, site, page, kind, reference, state, `suspect`, `errorCode`, when, `lead: { typeId, recordId } | null`, and the person and the answers.
2. **`sites.entries.forRecord({ typeId, recordId })`** (feature `sites.forms`, no grant): **first** reads the record with the caller's own store; not there or not allowed: `NOT_FOUND`, the same for both, before the entries are asked. At most 50, the newest first.
3. **A lead one may not read.** In all three, the ids of the leads go through the caller's store once more. A lead the caller may not read: the row stays with its date, site, state and `lead: null`, and `hidden: true` in the place of person and answers. A bound field that is hidden from the caller takes the person's name, e-mail or phone out in the same way. Visitor, landing address, consent, keys and command are in no answer.
4. **`sites.entries.accept` and `.discard`** (grant `customize`, effect `change`, `lockExempt: true`): accept takes the mark from a suspect form and queues `sites.entry`; again: nothing. Discard deletes the row of a form that is not done; done: `CONFLICT` `site_entry_done`; one that waits for a booking or an order: `CONFLICT` `site_entry_held`. Each locks the entry first and is judged after, so accept, discard and the job at the same time have one winner. Both are open to a support session as other changes are, and are actions the assistant may do after asking (`always`). The words a stranger typed are outside text for the assistant: mark the read rows as the rows are marked that hold what strangers wrote (look how the inbox's do it), so that a sentence in a form is never taken as an order.
5. **Who hears of it.** The job `sites.entries.tell`, queued in the change that sets `done`, and for the admins' notice in the change that stores a suspect or finds no binding. It takes the entries with `told_at` null:
   - `sites.entry_new`: to the person the lead is assigned to (the bound `assignee`), else to `tenantAdmins`; **at most once in 5 minutes for a person**: told less than 5 minutes ago, the job comes `again` when they are over and says how many. The notice links to the lead and holds ids and a number, no name.
   - `sites.entries_waiting`: to the admins, **at most once a day**, with the numbers: doubtful, without a record type, refused by the type, and whether the day's limit was passed.
   `told_at` is set in the change that notifies. Defaults: inbox on, e-mail instant for the first, digest for the second. Feature `sites.forms`. Names of kinds as the others are; no kind writes to the sender.
6. **The day's limit** (Q45.808). After an entry was stored: `countDoor(`form-day:<tenant>:<UTC day>`, { window: 86400, max })`, `max` from `siteLimitsOf` with the tenant's limits (`tenant_runtime`, kept 20 s). Over it, this process remembers it until the day ends, and from then on opens the door with `{ ...FORM_RULE, proofAfter: 0 }`: with script a sum, without it `suspect`. Only what was stored is counted, so refused sendings use up nobody's day. The decision is kept per process and is no exact number; say so in docs/DECISIONS.md. A count that fails changes nothing for the sender, who was told "sent". `max` 0 means always over.
7. **The screen: registered, not coded** (blocks first, rule R-A). This track has no screen in its design, and the blocks to make one of (module views, `runOperation`, a `list` with a source) come with TBLK2, TBLK3 and TBLK5. So nothing is hand-coded and there is no `NOT FROM BLOCKS` line. What it will be made of is written in DIFFERENCES.md, "The screen", and stands word for word in this step's report under `Screens owed:`; no row goes into autobuild/UI_DEFERRED.md (RULES.md, rule 17).
   If `packages/module-registry` is in the branch: `defineOperation` for `sites.acceptEntry` (procedure `sites.entries.accept`, row arg `entryId`) and `sites.discardEntry` (`sites.entries.discard`, `confirm` with tone `danger`), `pnpm modules:catalogue`, and `node tools/checks/blocks-first.mjs` when it is there. A view cannot be registered before TBLK2 (the check wants its procedure `views.sites.entries`); say so. If the folder is not there, report it: the closing does it.

## Done when

- The tests pass: each procedure by an admin, a member without the grant, a member who may not read the lead, one with the e-mail field hidden, a support session, an API key, a portal user, in `restricted` and `shut`; another tenant's and another site's id is `NOT_FOUND`.
- Accept, discard and the job at once, 200 rounds: one winner, no lead of a discarded entry.
- 100 entries in 5 minutes: one notice now, one afterwards with the number. 100 suspect ones on a day: one. The clock is faked, nobody waits.
- Above the day's limit: script solves and is stored, no script is stored as suspect, nothing refused that was not refused before.
- `node tools/checks/assistant-actions.mjs` exits 0; `pnpm test packages/server/test/procedures packages/server/test/billing-stage packages/server/test/assistant packages/server/test/isolation/procedures packages/api-contract/test packages/i18n packages/server/test/sites packages/server/test/notifications` passes; `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0.

## For the reviewer

You did not see the work and try to break it. What does each kind of member learn from these answers that the record store would not tell them: a name, an address, that a lead exists, a number? Compare the bytes of "not there" and "not allowed". Can a stranger make the admins' phones ring all day, or keep them quiet by filling the day? Can a sentence in a form make the assistant do something? Try accept and discard on a held entry, and on one of another site. Run the step's tests, follow each new function to ALL its callers, and list what you ran and what you only read. You never run a whole verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report.

## Proving it

- **A refused command.** When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report what was refused in your report under 'Refused:' and end; the track session decides. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` before any database command. Your own experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`; nothing is sent to a real address, nothing goes online, nothing is bought, nobody is asked anything. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation and permission files.
- **Side by side** (4 CPUs, at most two heavy things at once): typecheck or lint beside a small group of server tests. A timed run, a browser run and the package tests run alone.
- **The package tests are in the gate** (order 1263), in 9 parts of about 8.5 minutes: `pnpm test packages/module-registry packages/server packages/permissions packages/api-contract packages/config packages/i18n packages/runtime packages/builder packages/blocks packages/ui packages/site apps/ tools/ --shard <n>/9`. You do not run them all yourself: run every test you wrote, every test that names a file you changed (`git grep -l <name> -- '*.test.ts*'`), and the parts in which something of yours is likely to be red. Never wait longer than ten minutes for one command: start it detached (`setsid nohup … > .tmp/TWS8S04-<n>.out 2>&1 &`) and read the file.
- Red now and then and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns", inbox/ai/kpi.test.ts KINB9 (name the line: 215 is time, 166 a missing answer). Run such a file alone on a pruned database and write both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S04: `. The report (autobuild/reports/TWS8S04.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has `Used:` (which existing code or installed package each thing rests on), `Deviations:`, `Refused:` ("none" when nothing was), `Other tracks' files:` (each line you added in a file of TWS1, TWS7 or TWS18) and `For the chain session:`.
- **The repository is public.** A way past a limit that is still open never goes into a file, a test name or a commit message, the report included: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push; the gate does that. Stop every server you started. Take every mutation out again.

## Out of scope

Erasing and removing after a time (S05); any page, panel or block; an answer to the sender.
