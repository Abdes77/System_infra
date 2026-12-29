# Spec of track TSAL6: merging two customer records with everything that hangs on them, and taking it back

Part 52 (`docs/design/part-52.md`, D24, sections 4, 4.5, 4.6, 5.3, 5.4 (A00-52-2), 6.10 "Merging two records", 6.11, 6.12, 7, 12, 13 (attacks 17 to 19), 16 (screen 23), 20). A person puts two records of the same customer together, field by field. Everything that points at the one points at the other afterwards, papers that were issued stay as they are, and for 30 days the merge can be taken back (build report 02.01).

Step ids are `TSAL6S01` and so on; requirement ids `Q52.6<nn>`. Migrations 5272 to 5277. Feature key `records.merge`. Branch `claude/final-build-tsal6`.
Needs: TSAL0 in `main`. This page quotes what the track needs from other documents; read besides it `CLAUDE.md`, the named sections of the design and the files a step names (`autobuild/COORDINATION.md` section 14).

## Where the track starts

- `packages/records/src/store/links.ts`: `applyDeleteRules` is the model for changing many pointing records as the system: plan, lock, plan again, one history row per record with the cause `{ kind: 'link', typeId, recordId }`. `packages/records/src/store/owner.ts` (`setRecordOwner`) is the model for one change outside `RecordStore` through `withCommand`. `packages/records/src/store/merge.ts` is something else (two people saving one record); do not touch it.
- `tenant.record_links` has the index `record_links_to_idx` on `(tenant_id, to_record_id, field_id)`: everything that points at a record is found there. The target of a reference is not checked when it is set (`docs/contracts/records.md` §6.10), so a link to a deleted record can be saved.
- `remove` (`packages/records/src/store/write.ts`) is a soft delete: row and id stay, unique keys, links and files are released. It is refused (`ReferencedError`) while a live record points at it through a field with `onDelete: 'block'`. Its event `record.deleted` starts the job `records.links.apply` (`packages/server/src/jobs/record-jobs.ts`), which empties or deletes what still points at it.
- **There is no restore of a record in `main`** and no nightly removal of deleted ones; the event topic `record.restored` is known to the change feed (`packages/db/src/write-path.ts`) and nobody sends it.
- The filter of a query is compiled in `packages/records/src/store/list.ts` and `totals.ts`; conditions of roles in `condition.ts`.
- Matching of the importer: `isMatchType` and `matchKey(fieldType, value)` in `packages/server/src/intake/decide/keys.ts`. Exact equality after normalising, nothing fuzzy.
- Named actions of a role: `docs/contracts/permissions.md` §1.3, `store.allows(typeId, 'merge', id)`; "Add a named action" in `docs/HOWTO.md`.
- Made by TSAL0 (new; not in `main` today): `defineNightly({ key, feature, run })` in `packages/server/src/follow/`, with the job `sales.nightly` that runs each part for its own feature; `registerPersonEraser` in `packages/server/src/privacy/erasers.ts`; `tenant.redactions` with `redactLater`; `packages/server/src/jobs/after-restore.ts`, a list with one line per job; the empty frame `tools/kpi/sales.mjs`. This track adds its lines and makes none of them.

## Rules that hold for every step

- Tenant rows only through `getTenantDb(tenantId)`; writes only through `commitChange(db, { actor, action, object, authorize, validate, apply, audit, events })`; ids from `newId()`; records only through the record store; times in UTC, a calendar day in the legal entity's zone; money in minor units with a currency. No SQL that joins platform and tenant schemas. No `eval`, no `new Function`. Filters and conditions are JSON with closed fields.
- Order inside a procedure of ours: feature on; read the record with the **person's own** store (else `not_found`); the named action; lock; look again; write through the area's `system.ts` (the only file of the area that may import `@erp/records/system`); audit row and event in the same change; read the answer with the person's own store. A command that can be sent twice carries `commandId`.
- **Locks, always in this order:** link row, sales by id, offers and lines, agreements by id, signature request, customer, identifiers, units, `unit_bookings`, `sale_units`, the rest. What is called from the change of an invoice, a unit or a stock balance takes no lock on a sale: it wants a follower. Nothing of part 15 is called while a unit is locked.
- What follows from a sale in another module goes through `sale_follow` (design 4.4): the row in the change, the work in the follower, which reads the world as it is. No job carries the work itself in its payload. A job may be killed at any point and may run twice; what leaves our house has a key of ours and is asked for before a second try.
- **An account that does not pay** (TSAL0, Q52.022): in a workspace that is `restricted` or `shut` our jobs write, send and end nothing and take it up when it is open again; only what has already happened outside is written down. Each job of this track names `account: 'waits'` or `'records'` as the table "Which job waits" in design 6.11 says; what has a time limit registers `onReopen`.
- A new tenant table: primary key starting with `tenant_id`, `select tenant_fn.protect('tenant.<name>')`, its line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`) with the restore kind of design 4, in `packages/db/src/schema/tenant.ts`, in the row factory `packages/db/test/tenant-rows.ts` and in `client-role.extras.json`. A typed table also has its entry in `packages/records/src/model/typed-tables/`. Migrations are additive and use this track's numbers only.
- A table that holds a person's data has its line in the eraser of design 4.5 in the same step, with a marked value in KSAL13.
- Every procedure and block names its feature key; new keys start off. Every procedure has a K1 and a K2 case and a row with its class (design 6.12) in `packages/server/src/assistant/rules/` (if part 46 is in main; else the row waits in the branch notes and the closing step says so).
- Neighbours are called only through the area's `ports.ts`, which has a stand-in for each. The first thing a step does with a neighbour is to check the names in design section 5 against the code in `main`; a difference is written into `docs/DECISIONS.md` and changes that file only.
- Cost, margin and margin share carry the tag `unit_cost`. No total, sort, filter, error, event, log, PDF or link gives them to who may not see them.
- Neutral words in code, data and keys (check `neutral-words`); an industry's word only in its pack. Built-in text from the catalog; labels are language maps.
- **A screen is built with its feature**: the parts of `autobuild/designs/vanyre/`, every state (loading, empty, error, locked, no right, not connected), `can` from the server, from 360 points and on a desk, both text directions, keyboard and screen reader, texts in the catalog, a case in `pnpm test:a11y`. One browser file per screen with one flow in it; the track adds at most 60 seconds of browser time; the other states are component tests. No line goes into `autobuild/UI_DEFERRED.md`.
- Events and logs carry ids and states, never text, names or amounts.
- Lists are paged by id, never by a time alone (board orders 448, 460).
- Lists that several tracks add to get one line, in the order of the key.
- A step's protect list names only paths that `git ls-files` shows when the step starts. Paths in this page marked "new" exist only after their step.
- Gate of a build step: its own tests and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; the report carries `Verify: exit 0`. Closing: `pnpm verify`, `pnpm test:e2e`, `pnpm test:a11y`, the KPIs below, K1, K2 and, with migrations, K4, with the current `main` merged in.

## Requirements

### Data

- **Q52.601 `tenant.record_merges` (5272, restore).** `id`, `type_id uuid`, `keep_id uuid`, `gone_id uuid`, `survivor_id uuid` (who stands for `gone_id` today), `state text` (`running`, `waiting`, `done`, `undoing`, `undone`), `waits_for text null` (the refusal, set exactly in `waiting`), `portal_sees boolean`, `taken jsonb` (list of `{ fieldId, from }`), `before jsonb` (the survivor's value in those fields before; at most 256 KB), `gone_version int`, `links_total int`, `links_done int`, `cursor jsonb`, `error_code text`, `command_id uuid`, `started_by uuid`, `started_at`, `progress_at`, `finished_at`, `undo_until`, `undone_by uuid`, `undone_at`, `forgotten_at`. Checks: `keep_id <> gone_id`; the states; `before` an object. Unique: `(tenant_id, gone_id)` where `state <> 'undone'`; `(tenant_id, command_id)`. Index `(tenant_id, survivor_id)` where `state <> 'undone'`: the small index of the lookup.
- **Q52.602 `tenant.record_merge_moves` (5273, restore).** `id`, `merge_id`, `source text` (`reference`, `field` or the key of a merger), `row_type uuid null`, `row_id uuid`, `field_id uuid null`, `state` (`moved`, `stays`, `back`, `changed`), `reason text null`, `had_both boolean` (the list held both records already). Unique `(tenant_id, merge_id, source, row_id, field_id)` with `nulls not distinct`; index `(tenant_id, merge_id, state, id)`. Ids and codes only.
- **Q52.603 `tenant.record_not_doubles` (5274, restore).** `type_id`, `a_id`, `b_id` (`a_id < b_id`), `by uuid`, `at`; primary key `(tenant_id, type_id, a_id, b_id)`. 5275 to 5277 stay free.

### The store

- **Q52.604 Which types.** Those on which a role has the named action `merge`; no new member in the format of a type. The template `crm` gives it to `admin` for `company` and `contact`. `not_mergeable` whatever the role says: a type whose rows only the system writes, a document type of part 15, and a type bound by the inbox or the schedule (their own tables hold its ids).
- **Q52.605 First change.** `startMerge(ctx, { typeId, keepId, goneId, take, expected, commandId, checks })` in `packages/records/src/store/merge-records.ts` (new) through `withCommand`: locks both records by id, reads them again, refuses (Q52.608), writes the chosen values into the survivor with all rules of the type (a refused value refuses the merge with the store's own issue), writes `record_merges` with `running`. Events: `record.updated` of the survivor and the job. **The other record stays as it is** and its page shows "is being merged".
- **Q52.606 Last change.** `finishMerge`, under the lock of both records: looks once more for links that came meanwhile, moves up to 200 of them, and with more goes back to the job. **It asks `portal_account`, `open_signature`, `lead_open` and `portal_would_see` of Q52.608 again**, for what was made since the start: when one answers, nothing is deleted, the state is `waiting` with the code in `waits_for`, and who started the merge is told (notice `record.merge_waiting`). Otherwise it deletes the other record the ordinary way: version, unique keys, links, files and `record.deleted` as `remove`. Two differences: a link logged `stays` does not count as `block`; and `records.links.apply` returns at once for a record with a row in `record_merges`, so nothing that stays is emptied or deleted. A chosen value of a **unique** field is written into the survivor here, after the key is free. State `done`, event `record.merged` `{ typeId, keepId, goneId }`.
- **Q52.607 `expandMerged(ctx, ids)`** answers the ids and those merged into them, with one lookup. `list` and `totals` use it for the operators `eq` and `in` on `reference` fields of the filter a person sends, after the policy was compiled; never in `compileCondition`, never for a portal user. Nothing found: the SQL is the one of today. (`multiReference` knows only `hasAny` and `hasAll`; those links move.)

### Merging

- **Q52.608 `records.merge.start`** `{ typeId, keepId, goneId, choices: [{ fieldId, from: 'gone' | 'both' }], expected: { keep, gone }, portalSees?, commandId }` → `{ mergeId, state }`. Asked in this order: feature; both records with the person's own store (`not_found`); action `merge` on both; `update` on both; `not_mergeable`; `same_record`; `version_conflict`; `merging` (one of them takes part in a merge that is `running`, `waiting` or `undoing`); `portal_account` (a row of `tenant.portal_users` with the other's `record_id` whose `status` is not `disabled`); `portal_would_see` (the survivor has a portal login that is not `disabled`, and `portalSees` is not true: that login will see what moves); `open_signature` and `lead_open` (ports); `too_many` (100 records merged into one); `too_large` (more than 1,000,000 links, counted in `record_links` and by the mergers); `restore_running`. `both` only for `multiChoice`, `multiReference` and `attachment` fields. A field the person may read and not change stays the survivor's. A file of a field that was taken over is attached to the survivor. **Going on:** `{ mergeId, portalSees?, commandId }` takes a merge out of `waiting` back to `running`, after the same rights and the refusal it waits for.
- **Q52.609 The job `records.merge`** (queue `bulk`). Batches of 200 in `commitChange(ctx.db, …)`, 15 s a run, then `again`. Before each batch it asks for a portal login of the survivor made since: without `portal_sees` the merge goes to `waiting` before anything more moves. First `reference`: every pointing record gets the survivor in place of the other, written as the system with version, history row (cause `link` with the survivor's id) and `record.updated` with `cause: 'merge'`; workflows and webhooks skip events with that cause. A list that holds both keeps one and says `had_both`. A survivor that points at the other gets an empty field, never itself. Then the mergers in the order of their keys, then `finishMerge`. Each link has one row in `record_merge_moves`. Once a night `wakeMerges` starts again what has had no progress for an hour, and moves links that were saved to a merged id later, until `undo_until`; a merge in `waiting` is left to the person. It is registered with `defineNightly` (TSAL0), and has a line in `jobs/after-restore.ts`. It runs for the feature `records.merge` alone, so also in a company without `sales.core`.
- **Q52.610 What stays.** A row that a rule protects (posted or reversed document, a type only the system writes, a signed agreement) is written as `stays` with the store's refusal as `reason`, and the job goes on. Audit rows, versions, timeline, notifications, runs of workflows, printed papers and mails always stay and get no row. A draft moves. The `customer` of a won sale moves (design 4.3).
- **Q52.611 `registerRecordMerger`** in `packages/server/src/customers/mergers.ts` (new): `{ key, tables, count(tx, { typeId, id }), move(tx, { typeId, keepId, goneId, limit, after }) → { moved, stays, next }, undo(tx, { typeId, keepId, goneId, rows }) → { back, changed } }`; ids of rows only; the core writes the log. This track registers `comments`. Tasks (part 46), `contact_permissions` (TSAL15; refused wins) and `record_origins` (TADI): by the later of the two tracks.
- **Q52.628 A table that a restore keeps** (`keep`: consent, checks, calls, recipients of a campaign). The log of the merge goes back with the records, the moved rows do not, so after a restore to before the merge one person would have another's consent. So a merger of such a table writes `merged_from` (the id before) and `merged_at` into each row it moves, and says in `afterRestore: 'back'` how it is put right: a line in `after-restore.ts` finds the rows with `merged_at` later than the point whose record `merged_from` is there again, and gives them back to it. **What allows is void, what forbids stays with both**: a consent ends, a passed check no longer counts, a refusal and a "not passed" also remain (as a copy) with the record they had come to. One notice to the admins (`records.merge_restored`) lists the pairs with what is void, so that a person asks again. The check `merge-tables` refuses a merger of a `keep` table without the two columns and `afterRestore`.
- **Q52.612 The check `merge-tables`** (`tools/checks/merge-tables.mjs`, new; line in `tools/checks/index.json`): every tenant table with a pair of a record type and a record id (`type_id` with `record_id`, `<x>_type_id` with `<x>_id` or `<x>_record_id`, `subject_type` with `subject_id`) is named in `tables` of a merger or in `tools/checks/merge-tables-allow.json` (new) with the reason in one sentence. A line for a table that is gone fails too. This track writes the lines for every table that is in `main` that day (A00-52-2).

### Reading, undoing, doubles

- **Q52.613 `records.merge.preview`** `{ typeId, keepId, goneId }` → `{ fields: [{ fieldId, keep, gone, equal, choices }], hiddenDiffers, moves: [{ typeId, count }], others, portal: { logins, moves, others } | null, blocked: code[] }`. Numbers count what the person may read; `others: true` says that more hangs on it. `hiddenDiffers` is one yes or no for all hidden fields, without name or number; they are kept from the survivor. `portal` stands when the survivor has a login that is not `disabled`: how many logins, and how many of the moving records are of types a portal role of theirs reads (counted like `moves`, so only what the person may read). `blocked` holds the codes of Q52.608 that would refuse now.
- **Q52.614 `records.merge.of`** `{ typeId, id, mergeId?, after? }`, for who may read the survivor, else null → `{ survivorId, merges: [{ mergeId, goneId, state, waitsFor, done, total, undoUntil, canUndo, why }] }`; with `mergeId` also what stays, was changed or was changed at the other record while the merge ran, 100 a page by id, each row read again with the person's store. The page of a record asks it when `records.get` answered null, and shows the way to the survivor; the survivor's page asks it for progress and undo.
- **Q52.615 `records.merge.undo`** `{ mergeId, commandId }`: it gives the rows of kept tables back to the record they came from and **empties `merged_from` and `merged_at`** on them (Q52.628), so that a later restore does not move them a second time; action `merge` and `update` on the survivor; until `undo_until` (30 days from the start). Refused `undo_over`, `merged_on` (the survivor itself was merged since: undo that one first), `not_found` (survivor deleted), `forgotten`, `unique_taken`, `restore_running`. Also while the merge is `running` or `waiting`: that is how a merge is stopped. First change: fields in `taken` whose value is still the one the merge wrote get `before` back, others are listed as changed; `restoreMerged` (same file) makes the deleted record live again with a new version, its unique keys, links and files; event `record.restored`. Then the job walks the moves: a link that still points at the survivor goes back (`back`), any other is `changed` and stays. At the end `undone`, event `record.merge_undone` `{ typeId, keepId, goneId }`.
- **Q52.616 Chains.** Merging B into C moves `survivor_id` of all that stood for B to C in the same change; undoing it gives them back to B, found over `keep_id`. So one lookup is always enough.
- **Q52.617 `records.merge.proposals`** `{ typeId, after? }` → at most 200 pairs with the fields that agree, and `next`. One call reads up to 1,000 records by id with the person's store, builds `matchKey` for their `email`, `phone` and `url` fields and asks the same store for others with an equal value (`in`). Nothing is stored. A field hidden from the person proposes nothing. A key that more than 20 records share is skipped (an `info@` address). Pairs in `record_not_doubles` and pairs whose other half was seen earlier are left out. **`.notSame`** `{ typeId, aId, bId }`: `update` on both; again is no error.
- **Q52.618 Forgetting.** Eraser `merges`: empties `before`, sets `forgotten_at`, and hands the records merged into the person's record to the same erasure. `redactLater` names both. In a replay the same.
- **Q52.619 Screen 23 "Merge"**, reached from a record's menu and from "possible doubles": side by side, a choice per field, what moves and what stays, the reasons in the way, the tick "the customer's login will see <n> more", the progress, "waits for you" with its reason and the two ways on, "take back until <day>".

## Questions answered

- **Q52.620 A person changes the other record while the job runs?** It is saved there and not carried over; `.of` lists the fields as "changed while merging" (`gone_version`). A person deletes it: the job goes on to its end. A person deletes the survivor: the job turns into the undo by itself.
- **Q52.621 A record moved by the merge was changed by a person at the same moment?** The batch reads it again under its lock; the person's older version then merges or conflicts by §6.9 as always.
- **Q52.622 Somebody pointed a record at the survivor after the merge, then undo?** It has no row in the log; it stays at the survivor.
- **Q52.623 The survivor's e-mail was taken from the other, then undo?** The survivor gives it back first, in the same change, then the other takes its unique key. If a third record has it by now: `unique_taken`, nothing changes.
- **Q52.624 The feature goes off in the middle?** The job stands still and goes on when it is on again. Filters keep finding merged ids, because the data is so.
- **Q52.625 A restore to a time before the merge?** The tables go back with the records; the merge never was. Rows of tables that a restore keeps: Q52.628. To a time in the middle: the job goes on from its row.
- **Q52.626 Does a person see more after a merge?** Yes: who may read the survivor reads what hangs on it. That is why both records must be changeable for who merges, and the screen says it before.
- **Q52.627 What does the portal customer see afterwards?** Never the papers that stay: the rule of the portal role compares ids, and there is no button for it. What moves (orders, drafts, sales) names the survivor and is seen by its login; therefore `portal_would_see`. After the undo it is gone from there again.

## KPIs of this track

All with `node tools/kpi/sales.mjs --only <KPI> --gate` (the frame is TSAL0's).

| KPI | Target | How it is measured |
| --- | --- | --- |
| KSAL8 | a merge with 100,000 links in at most 10 minutes; 0 links left at the merged record except rows logged `stays`; undo gives back every link not touched since | `--only KSAL8` |
| KSAL4 (merge) | merge and undo stopped after each write and started again: the same end as without a stop | `--only KSAL4` |
| KSAL13 (merges) | 0 marked values of an erased person in `record_merges`, in both records and their versions, also after a restore | `--only KSAL13` |
| K1, K2 | pass, with the cases this track adds; the time of K1 before and after is written into the report | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing until `records.merge` is on. Then two records can be put together; the old link of the one that went leads to the other.

## Independent review

**Fable, high** (permissions, and every table of a tenant): a login that sees more without the confirmation, also one made while the job runs; reading a hidden field through preview, choices, refusals or proposals; pulling papers into a portal; `expandMerged` reached from a rule of a role; ids of another tenant; a merge during an undo; two merges that share a record; a stop after each write; a delete rule that runs on what stays; `restoreMerged` reached for a record that was not merged.

## Frozen clauses changed

Each with the reason in `docs/DECISIONS.md` and an independent review.

| File | Clause | Change |
| --- | --- | --- |
| `docs/contracts/records.md` | filters on a reference (§4, §6.2) | "…and the ids of records merged into it, for the operators `eq` and `in` in a query of a person; never in a rule of a role" |
| `docs/contracts/records.md` | §6.10 "There is no restore." | "There is no restore, except taking back a merge of two records within 30 days. When a merge deletes the other record, a link that is written down as staying does not block it and no rule of deletion runs." |

## Owns

`packages/records/src/store/merge-records.ts`, `packages/server/src/customers/` with `mergers.ts`, `merge.ts`, `proposals.ts`, `ports.ts`, `packages/server/src/procedures/records-merge.ts`, `packages/api-contract/src/contract/records-merge.ts`, `packages/api-contract/src/schemas/customers.ts`, `apps/client/src/views/records/merge.tsx`, `tools/checks/merge-tables.mjs` with its list (all new); tables `record_merges`, `record_merge_moves`, `record_not_doubles`; migrations 5272 to 5277; key `records.merge`. TSAL13 adds files of its own to `packages/server/src/customers/`; TSAL15 lives in `packages/server/src/contacts/`.

## Out of scope

Merging leads, conversations, units or documents; fuzzy matching; merging without a person; merging across companies; a general restore of deleted records; tasks, consents and origins (their tracks register).

## Decisions taken by default

- The tables are written by `packages/records` itself, because the changes and the lookup are the store's. So this area needs no `system.ts` and no new importer of `@erp/records/system`.
- The design says the deleted record "can be restored": `main` cannot, so `restoreMerged` is built here, for merged records only. No job removes deleted records today; a later one must leave those with a row in `record_merges` until `undo_until`.
- A deletion in the ordinary way would be refused by a posted invoice that stays (`onDelete: 'block'`) and would then run the delete rules: the two differences of Q52.606.
- A unique value of the other record is taken over at the end, because its key is held until then.
- `lead_open`: true when one of the two is a lead that the inbox still answers. Such a type is `not_mergeable` today, so the port answers no; it stays for a later part that lets leads be merged.
- Progress and what stays are part of `.of`; stopping a merge is taking it back. So no procedure is added to design 6.12.
- A merge in `waiting` is taken up again by `records.merge.start` with its id, so design 6.12 keeps its procedures.
- Doubles are looked for when somebody asks, not by a job; so there is no copy of keys to keep.
- `record_not_doubles` is added to the tables of design section 4: "not the same" must be remembered somewhere.

## Early starts

S01 to S03 and S05 to S07 need nothing of TSAL0; the rest waits for it. Nothing of parts 48 to 57 is needed. `open_signature` has a stand-in in `ports.ts` that answers no; TSAL11 or this track, whichever is later, connects it, with a test.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. "Review" is an agent that did not see the work. Every step adds the tests named here; they fail without the step's code.

| Step | Title | Produces | Tests the step adds | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSAL6S01 | Tables and the action | 5272 to 5274, feature key, action `merge` in the template `crm` | checks and unique rows; `waits_for` only in `waiting`; a role without the action; K4 | opus, high | fable, high | Q52.601 to Q52.604 |
| TSAL6S02 | First and last change | `startMerge`, `finishMerge`, `records.links.apply` leaves merged records alone | two at once on one pair, on a chain; unique e-mail taken over; refused value changes nothing; posted invoice with `block`; link that came meanwhile; a portal login or an open signature made on the other record while the job runs: `waiting`, nothing deleted; same command twice | opus, high | fable, high | Q52.605, Q52.606, Q52.616 |
| TSAL6S03 | Following an id | `expandMerged` in lists and totals, the clause of `records.md` | `eq` and `in` find the papers; a role's rule and a portal user do not; same SQL when nothing was merged; the lookup uses the index | opus, high | fable, high | Q52.607, Q52.627 |
| TSAL6S04 | Moving the links | job, log, `stays`, `wakeMerges` with its lines in the night and after a restore | list with both; self reference; posted document stays, draft moves; person saves in between; either record deleted; late link; a login of the survivor made between two batches; the night runs in a company with only `records.merge` on, and not for a feature that is off; killed after each batch | opus, high | fable, high | Q52.609, Q52.610, Q52.620, Q52.621, Q52.624 |
| TSAL6S05 | Mergers and the check | `registerRecordMerger`, `comments`, check `merge-tables` with the lines of today | comments move and go back; a planted table without a line fails the check, so does a `keep` table without its way back | opus, high | opus, high | Q52.611, Q52.612, Q52.628 |
| TSAL6S06 | Preview, start, of | three procedures, ports | each refusal in its order; `portal_would_see` with and without `portalSees`, with a disabled login, its numbers; going on from `waiting` with the reason still there and gone; hidden field never named; right on one record only; numbers only of what is readable; `.of` for who may not read the survivor | opus, high | fable, high | Q52.608, Q52.613, Q52.614, Q52.626 |
| TSAL6S07 | Taking it back | `.undo`, `restoreMerged`, the way back of the job | changed since; new link since; while running and `waiting`; the login sees no more than before; after 30 days; `merged_on`; e-mail given back or taken by a third; a record deleted by hand cannot be restored | opus, high | fable, high | Q52.615, Q52.622, Q52.623 |
| TSAL6S08 | Doubles and forgetting | `.proposals`, `.notSame`, eraser `merges` | hidden phone proposes nothing; shared address skipped; no pair twice; erased, then undo refused; restore to before and to the middle; consent, refusal, passed and not passed check on X, merged into Y, restored to before: rows are X's, nothing allowed is left with either, what forbids is with both, one notice; merge, undo: `merged_from` and `merged_at` empty, a restore afterwards moves nothing | opus, high | fable, high | Q52.617, Q52.618, Q52.625, Q52.628 |
| TSAL6S09 | Screen: merge | screen 23 of design section 16 | component tests of every state; `e2e/sales-merge.spec.ts` (new): merge two contacts and take it back | opus, high | opus, high | Q52.619 |
| TSAL6S10 | Measuring | KSAL8, KSAL4, KSAL13 in `tools/kpi/sales.mjs`; K1 and K2 cases; time of K1 before and after | the KPIs run in the gate, each with a planted fault it must find | opus, high | opus, high | all |
| TSAL6S11 | Acceptance and documents | ARCHITECTURE, HOWTO "How to add a merger", pictures of the screen for the owner's page, the "ready" message with its Deploy line | the acceptance below as API tests in `packages/server/test/customers/` | opus, high | opus, high | all |
| TSAL6S12 | Independent review of the track | findings repaired, written in `docs/DECISIONS.md` | a test for each finding repaired; the reviewer runs the tests, tries to break them and lists what was run and read | opus, high | fable, high | all |

## Acceptance of the track

1. Two companies with contacts, comments, a draft and a posted invoice are merged: every link but the posted invoice shows the survivor, the survivor's page lists the invoice too, the old address leads to the survivor (02.01).
2. Within 30 days it is taken back: both records are as before, except what a person changed since, which is listed.
3. A person who may not read or change one of the two cannot merge them; a hidden field is never shown or named.
4. A portal customer sees nothing new without the confirmation, and never a paper that stays.
5. All KPIs of this page pass; `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` exit 0.

## Deploy

Deploy: migrations 5272 to 5274 run; no variable is needed; nothing changes until `records.merge` is on.
