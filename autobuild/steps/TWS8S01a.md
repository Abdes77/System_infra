# TWS8S01a · The table of entries and its one writer

## Outcome

What a stranger sends to a website has a row of its own, `tenant.site_entries`, that nothing can store twice, that says how far it is, and that can be emptied. The functions other tracks call (`storeEntry`, `releaseEntry`, `closeEntry`) are there and keep the visitor's withdrawal.

## Needs

The branch with TWS1 (to S10) and TWS18. Nothing else.

## Read

- autobuild/SPEC.md: "Where the track starts", "Rules that hold for every step", Q45.803, Q45.811; autobuild/handoff/TWS8/DIFFERENCES.md; autobuild/handoff/TWS8/FACTS.md
- packages/server/src/sites/outcomes.ts, visitor.ts, keyed.ts, register.ts, erase.ts, testing.ts (`fakeVisitors`); packages/server/src/sites/door/index.ts (its head), door/keys.ts, door/rules.ts
- packages/db/migrations/tenant/4502 to 4508 (4506 is the table's model, the triggers of 4504 the model of the guard); packages/db/src/command-log.ts
- docs/HOWTO.md: "Add a tenant table", "Add a migration", "Add a feature key"; docs/design/part-45.md line 127 (the restore kinds)

## Existing code first

`visitorNow`, `cutLanding`, `LANDING_MAX` (visitor.ts); `mac` and `counterKey` (door/keys.ts); `normalizeEmailKey`, `normalizePhoneKey` (inbox/leads-resolve.ts: check that the import loads nothing of auth/ or billing/ into apps/site; if it does, say so and import `libphonenumber-js` the same way); `newId`; `SiteOutcomeError` as the model of an error that names a field and never its value.

## Owns

- packages/db/migrations/tenant/4510_site_entries.sql (new)
- packages/server/src/sites/entries/{index,store,answers,keys}.ts and packages/server/test/sites/entries/{store,answers,keys}.test.ts (new)
- one entry each in the lists a table needs: packages/db/src/tenant-tables.ts, packages/db/src/schema/tenant.ts, packages/db/test/tenant-rows.ts, packages/db/test/client-role.extras.json, packages/server-admin/src/lifecycle/export-columns.ts; and the lists of tables in packages/db/test/sites-tables.test.ts and tenant-tables.test.ts if they name each
- packages/config/src/feature-keys.ts and features.ts (one key), packages/config/src/site-limits.ts (one limit)
- one line each in TWS1's packages/server/src/sites/register.ts and index.ts; the expected keys in packages/server/test/sites/register.test.ts and seams.test.ts, the expected limits in packages/server/test/sites/store.test.ts, apps/admin/test/plans.test.tsx and tenant-plan.test.tsx, and the staff app's list of limits where it does not read `SITE_LIMIT_DEFAULTS` itself (`git grep -n SITE_LIMIT_DEFAULTS`)
- packages/server/test/isolation/site-entries.test.ts (new); docs/DECISIONS.md (end)

## Do not change

Files of the other tracks, beyond the lines named under "Owns": TWS1 (packages/server/src/sites/*.ts and its tests, apps/site/server/*.ts, packages/api-contract/src/contract/sites.ts, packages/server/src/procedures/sites.ts), TWS7 (packages/site/**, tools/build/site-script.mjs, tools/kpi/sites.mjs, tools/kpi/sites/lib.mjs), TWS18 (packages/server/src/sites/door/**, packages/server/src/images/**). A fault there, or a name that is missing, goes into the report under `For the chain session:` with a way to repeat it; it is never copied and never worked round. Also apps/client, packages/egress, packages/knowledge, packages/server/src/middleware/stage.ts, tools/checks/**, autobuild/plan.json, the briefs and reports of TWS1, TUI02 and TUI09. Nobody changes a check of its own step.

## Interfaces

1. **4510 `tenant.site_entries`**, additive, primary key `(tenant_id, id)`, `select tenant_fn.protect('tenant.site_entries')`. Columns: `id`, `site_id` (foreign key to `tenant.sites`, as in 4506), `version_id`, `page_key`, `section_id`, `kind` (`form`, `booking`, `order`), `reference` (text, at most 100), `command_id uuid not null` with `unique (tenant_id, command_id)`, `answers jsonb` (null once emptied; at most 64 kB as text), `state` (`held`, `received`, `done`, `failed`), `suspect boolean not null`, `person_keys text[] not null` (at most 2, each 64 hex characters), `visitor_id`, `landing` (at most 2,000), `consent` (`granted`, `denied`, `unknown`), `type_id`, `record_id` (the lead), `lead_command_id` (set when this entry makes the lead: the command its record is created with), `outcome_id`, `error_code` (`^[a-z][a-z0-9_]{0,39}$`), `told_at`, `created_at`. Checks: `type_id` and `record_id` both or neither; `outcome_id` never with `held`; **`failed` only with `consent` `denied` and without visitor and landing address** (an entry that ends without a lead keeps no trace of a visit). The spec's list plus `command_id`, `lead_command_id` and `told_at`; no column is called `version`.
   Indexes: `(tenant_id, created_at, id)`; `(tenant_id, type_id, record_id)`; `(tenant_id, visitor_id)` where it is not null; `(tenant_id, state, created_at)` for `received`; `person_keys` with GIN.
   **The guard.** The app's role gets every right by default, so a trigger refuses what it must not do, for `erp_client` and `erp_admin` alike: a change of id, site, version, page, section, kind, reference, command, `created_at` or `person_keys` (but to empty); a change of `answers` to anything but null; `consent` back to `granted`; `state` from `done` or `failed` to another, from anything to `held`; `type_id`, `record_id` and `lead_command_id` of an entry that is `done` or `failed`, but to null (while it is `received` they may be set and cleared). A delete is allowed (an entry may be discarded and is removed after its time).
2. Restore kind `keep` (design line 127); every column in the export's list but `person_keys` and `command_id`, which go into `COLUMNS_LEFT_OUT` with their reason. The feature key `sites.forms` at its place in both files, off, "needs sites.core". The limit `sites.entries_day`, 1,000, in `SITE_LIMIT_DEFAULTS` and `SiteLimits` (`entriesDay`); S04 uses it.
3. **`answers.ts`.** `EntryAnswer = { label: string; kind: 'message' | 'text' | 'longText' | 'choice' | 'yesNo' | 'date'; value: string | boolean }`. The label is the words of the document, never of the sender. `answers` in the row is `{ person: { name, email, phone }, items: EntryAnswer[] }`, one column, so that emptying one empties all. `storeEntry` checks lengths and shapes and throws `EntryError` (`invalid`, `no_entry`, `wrong_state`) that names the field alone; U+0000 and lone surrogates are refused.
4. **`keys.ts`.** `personKeys(tenantId, person): string[]`: for the e-mail (`normalizeEmailKey`) and the phone `mac(counterKey(), ['site-entry-person', tenantId, kind, value])` in hex, so equal people of two tenants have different keys. `phoneForms(typed): { key, write, search[] } | null` is the one place that knows how a number may stand in a record: with a country code `key` and `write` are the E.164 of `normalizePhoneKey` and `search` holds it, the same with `00` for `+`, and what the record store makes of the typed text (`normalizeValue`, type `phone`: blanks, dots, brackets and hyphens gone); without one all three are that last form. No country is guessed. S03 finds, writes and locks by it, S05 erases by it.
5. **`store.ts`**, the signatures of SPEC "What a stranger sends is stored first", in the caller's change, whose audit row and events are the caller's:
   - `storeEntry(tx, input)`: `visitorNow` first (it locks the visitor's row), then `insert … on conflict (tenant_id, command_id) do nothing`; the same command again gives `{ entryId, repeated: true }` and changes nothing. `command_id` is **`ticket.command`**, never `ticket.id`. It does not look at other words with the same command: that is the caller's `claimCommand` (S01b), and the head says so. It never looks for a lead. State `held` when `hold`, else `received`. An event `site.entry.stored { id }` through `writeEvent`.
   - `releaseEntry(tx, entryId, outcomeId)`: locks the entry; `held` → `received`, `suspect` cleared, `outcome_id` set; the same call again: nothing; an entry whose person was erased meanwhile (`failed`, `person_erased`): nothing, for the booking itself goes on; another outcome or another state: `wrong_state`.
   - `closeEntry(tx, entryId, code)`: ends a `held` entry with the code; again: nothing. It is made with `endWithoutLead(tx, entry, code)`, the one way an entry ends without a lead, which S03 and S05 use too: in one statement `failed`, the code, `consent` `denied`, visitor and landing emptied, and with `all` also the answers, the person's keys and the lead's ids.
   - `clearEntryVisitor` for `onConsentBack('entries', …)`, built as `clearOutcomeVisitor` is, in the order of the ids; **every state**, `failed` too: it asks for the visitor, never for the state.
   The job that makes the lead is S03's; leave one named place (`afterStored`) where S03 queues it, and no stand-in of it.
6. **Order of locks, for every writer of this table, written at the head of store.ts:** (the person's keys, S03 alone, see there), the visitor's row, then the lead's record, then the entry, then the outcome; several entries in the order of their ids. The withdrawal of consent goes visitor → entries → outcomes (the keys of the list are run in order, `entries` before `outcomes`), the erasure goes record → entries → outcomes. Whoever has only an entry's id reads it without a lock, takes the locks in this order, and looks again whether the entry still says the same.

## Done when

- The new tests pass: each check and each refusal of the guard as `erp_client` and as `erp_admin`; 20 at once with one command are one row; 20 at once with 20 commands are 20 rows; a killed transaction leaves nothing; with `fakeVisitors()` a withdrawal before, during (two connections, both orders) and after `storeEntry` leaves no `granted`, no visitor and no landing address, **in each of the four states**, and `closeEntry` of a granted entry ends `denied` and empty; the table refuses a `failed` row that says `granted`; a withdrawal against a release at the same time does not deadlock in 200 rounds.
- `phoneForms`: `+46 70 123 45 67`, `0046701234567` and `0046 (70) 123-4567` have one key and one form to write; `070-123 45 67` and `0701234567` have one, another one; letters have none.
- A marked value in every field a stranger can fill is found in `answers` and `landing` alone: not in the audit, the outbox, a log or an error.
- packages/server/test/isolation/site-entries.test.ts: another tenant and another site of the same tenant can neither read, release, close nor clear an entry; the same command id in two tenants are two entries.
- `pnpm test packages/db/test packages/config packages/server/test/sites` passes, `pnpm kpi:k1 --gate` shows 0 leaks.

## For the reviewer

You did not see the work and try to break it. Try the guard first, with statements of your own, `on conflict do update`, `restore_swap`-like bulk writes and a savepoint among them. Then the withdrawal against each function with two connections. Then: is a name, an address or a landing address anywhere but in the row? Does an error of PostgreSQL that quotes the row (`Failing row contains …`) reach a log? Run the step's tests, follow each new function to ALL its callers, and list what you ran and what you only read. You never run a whole verify (order 1007). If you change anything outside autobuild/ and docs/, say so in the first lines of your review report.

## Proving it

- **A refused command.** When a permission check refuses a command, stop: do not make the same change with another tool, in smaller parts or by a script. Report what was refused in your report under 'Refused:' and end; the track session decides. Edit source files with the edit tool from the start.
- `pg_ctlcluster 16 main start` before any database command. Your own experiments use the database `erp_test`, never `erp_dev`. Fixtures are made-up people and companies under `.example.test`; nothing is sent to a real address, nothing goes online, nothing is bought, nobody is asked anything. A new test file that changes process-wide things needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation and permission files.
- **Side by side** (4 CPUs, at most two heavy things at once): typecheck or lint beside a small group of server tests. A timed run, a browser run and the package tests run alone.
- **The package tests are in the gate** (order 1263), in 10 parts of about 8 minutes: `pnpm test packages/db packages/config packages/server packages/api-contract packages/permissions packages/records packages/jobs packages/regions packages/blocks packages/builder packages/runtime packages/print packages/site packages/ui apps/ tools/ --shard <n>/10`. You do not run them all yourself: run every test you wrote, every test that names a file you changed (`git grep -l <name> -- '*.test.ts*'`), and the parts in which something of yours is likely to be red. Never wait longer than ten minutes for one command: start it detached (`setsid nohup … > .tmp/TWS8S01a-<n>.out 2>&1 &`) and read the file.
- Red now and then and not yours: hosting.test.ts case 1, request-path 'a locked tenant answers 402', ai-eval/builder, schedule/calendly-sync, auth/signin-pending, tools/kpi/test/kpi.test.ts 'runSuite', schedule.test.ts 'TSCH attack 10', assistant/permit.test.ts F-91, adapters/fake-inbox.test.ts, the row-version test of server-admin, prune-test-tenants.test.ts at 120 s, packages/market/test/hostile.test.ts, packages/posts/test/text.test.ts and signs.test.ts, packages/intake/test/plan-size.test.ts "50 tables of 500 columns", inbox/ai/kpi.test.ts KINB9 (name the line: 215 is time, 166 a missing answer). Run such a file alone on a pruned database and write both results. Never loosen, skip or raise a test, a check or a limit.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS8S01a: `. The report (autobuild/reports/TWS8S01a.md) begins with `STATUS: DONE` or `STATUS: BLOCKED` and has `Used:` (which existing code or installed package each thing rests on), `Deviations:`, `Refused:` ("none" when nothing was), `Other tracks' files:` (each line you added in a file of TWS1, TWS7 or TWS18) and `For the chain session:`.
- **The repository is public.** A way past a limit that is still open never goes into a file, a test name or a commit message, the report included: write `One point for the track session, told in the final message` and tell it there.
- Do not commit or push; the gate does that. Stop every server you started. Take every mutation out again.

## Out of scope

The route, the form, the job, the reading, the erasure (S01b to S05).
