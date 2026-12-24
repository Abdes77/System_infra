# Part 40, moving over time (tracks TIMPD*) and learned profiles (tracks TIMPL*)

The detailed design of two tracks of `docs/design/part-40.md` section 5 ("the part design"). It
builds on `docs/design/part-40-core.md` ("the core", as reviewed: `faa835cf` of
`claude/part-40-review-core`) and on `docs/design/part-40-sources.md` ("the sources design", as
reviewed: `54c24965` of `claude/part-40-review-sources`). Reviewed independently:
`docs/design/part-40-changes-review.md`. Checked against `main` at
`25c73fd5`, which holds T06C. Specs: `autobuild/specs/TIMPDW`, `TIMPD1`, `TIMPD2`, `TIMPD`,
`TIMPL1` and `TIMPL`. Requirement ids `Q40.600` to `Q40.699`; migrations tenant `4040` to `4049`,
platform `4030` to `4039`.

Words. *Link*: the row that says which record a source row became (core C5, section 3). *Match*: a
source row without a link belongs to a record that is already here. *Holder*: a record that has the
value a row is matched by. *Hold*: something a run did not do and keeps for a person to decide.
*Watch*: the schedule that fetches changes of one project. *Base*: the value a field had in the
source when we last dealt with it. *Unseen*: done by a run that no person looked at first.
*Header*: the name of a column. *Signature*: the hash of a table's headers (part design 14.3).

## 1. What this delivers, and what stays out

**TIMPD.** A company can import into a workspace that already holds some of the same people and
companies, and nothing is doubled or overwritten without being said. It can keep the old system
running for weeks: a schedule fetches what changed there and applies what is clear; what is not
clear waits for a person. On the last day a final read compares both sides number by number, then
the connection is ended and its tokens are gone.

**TIMPL.** When a company has got the file of an unknown system in, how its columns were understood
can be offered to staff, without one value. Staff review it and publish it. The next company with
the same file finds its columns understood.

Out: merging two records that are both here (no import does that, D7); likeness of names; sending
anything to the old system; scheduled imports outside a project and connector rows without a
project (T09F); staff running an import for a customer, which needs no code (L10); every screen
(section 8).

## 2. Decisions on matching, changes and cut-over

**D1. TIMPD does not wait for T09F.** The part design let it wait for T09F's match field and
schedules. Read against the core, neither can carry it:

| T09F has (`docs/design/part-09.md` 2.43 to 2.46) | Why TIMPD does not run on it | What TIMPD does |
| --- | --- | --- |
| A match branch inside `records.import`: with a match field and mode `upsert`, none creates, one updates, two is `ambiguous_match` | It decides while writing. A preview must show the match before, a person must be able to decide field by field, and the core gives every record its id before the write (C4) | Finds the record **before** the hand-over and passes its id. `tenant.imports.match_field_id` stays null on every batch of the intake |
| `tenant.import_schedules`: one operation, one record type, one mapping, no references, no deletions, no preview | A project has many objects, links, a plan and holds | A watch of its own on the project (D11) |
| `connectorRows` and the body option of `callConnector` | Sources read through TIMPV1's runner (sources design S3) | Nothing |

What TIMPD **uses** of T09F: its rules and words, so that people meet one behaviour (none creates,
one updates, two is `ambiguous_match`; the grant `config.edit.workflows` to make the platform call
outside on a schedule), and, once T09F is in `main`, one entry in the registry of D17 that says a
connection is used by a scheduled import. TIMPDW, which lands after T09F, adds that entry. What
TIMPD **never builds**: the match branch, `import_schedules`, `connectorRows`, matching for
`records.importStart`. The writer still has no matcher of part 40 (M7): it gets ids.
Before T09F is in `main`: everything in this document. Rejected: passing T09F's match field for
rows we take for new, as a last safety: a record that appears in between would be overwritten in
full, without the rules of D5.

**D2. A row is matched in this order.** (1) By its link. A link always wins, even when another
record now has the same e-mail address. (2) By the keys of the plan's match rule, only for a row
without a link. (3) Otherwise it is new. The plan's rule gets one optional member (additive to
`@erp/intake`, TIMPD2):

```ts
match: { by: 'link' } | { by: 'field'; fieldKey: string; also?: string[] };   // also: at most 2
```

`also` are further fields, asked when the first gives no holder. Many address books have people with
a phone number and no e-mail address, and one field would double every one of them.

**D3. What is compared, exactly.** `matchKey(fieldType, value) → string | null`, the same function
on both sides:

| Field type | Key | None (`null`) |
| --- | --- | --- |
| `email` | `normalizeEmailKey` | not an address |
| `phone` | `normalizePhoneKey` (E.164) | no country code, or no valid number |
| `url` | host in lower case without `www.`, then the path without its last `/`; no scheme, query or fragment | not `http(s)` |
| `text` | Unicode NFC, lower case, trimmed, inner white space as one space | shorter than 3 characters |
| `number` | `String(value)` | |

Any other type cannot be a match field (`match_type_not_supported`). `normalizeEmailKey` and
`normalizePhoneKey` are imported from `packages/server/src/inbox/leads-resolve.ts` and not
changed. A number kept here without a country code is no key; the function says so for a good
reason (a guess could join two people), so the preview counts such records as `noKeyHere` and the
person knows why they were not found. The whole address of a web page is compared because two
companies whose "website" is a page on the same social network are not the same company.

**D4. A name never decides.** When a match field is the field that names a record of its type
(`labelFieldId`), an equal value is only a *suggestion*: the row is held as `suggested` with the
record it may be, and a person says yes or no, one by one or for all of an object at once. Nothing
compares by likeness anywhere.

**D5. Which side wins, field by field.** For each field the plan fills, `decideField` answers
`same`, `take`, `keep` or `ask`. Values are compared in the stored form of `records.md` §2.2.
"Changed there": the source's value is not the base. "Changed here": the record's value is not the
base. The base is known only as a hash (D8).

| # | Case | Answer | New base |
| --- | --- | --- | --- |
| 1 | The source's value could not be read, or its option is unknown | `keep` | as it was |
| 2 | Both sides are equal | `same` | the source's value |
| 3 | The source is empty and the field is required | `keep`, issue `required_empty` | the source's value |
| | *Record with a link and a known base* | | |
| 4 | Not changed there | `keep` | as it was |
| 5 | Changed there, not here (also: emptied there) | `take` | the source's value |
| 6 | Changed on both sides | by `wins`: `source` takes, `here` keeps, `ask` or nothing said asks | on `ask` as it was, else the source's value |
| | *First match, or a link without a base* | | |
| 7 | The source is empty | `keep` | the source's value |
| 8 | Empty here | `take` | the source's value |
| 9 | Both filled and different | by `wins`: `source` takes, `ask` asks, `here` or nothing said keeps and counts `differs` | on `ask` as it was, else the source's value |

`wins` is a new optional member of a plan's field: `wins?: 'source' | 'here' | 'ask'`. The defaults
differ on purpose. At a first match the record here may have been kept by people for years, and
asking about every differing phone number would bury the person, so what is here stays and the
preview shows per field how often the sides differ, with examples; the person sets `wins` for that
field with one change of the plan. Later, a field changed on both sides is a real contradiction and
is asked.

The project's `onChangedHere` (core C11) keeps its meaning as the default of case 6: `overwrite`
means `source`, `skip` (the default) now means `ask`. Core C11 skipped the whole record; with
TIMPD2 only the field in question waits and the others are written.

**D6. What the preview shows for a row with a match.** The four words a person sees, on the core's
outcomes, whose database check stays as it is:

| Shown | `intake_rows.outcome` | When |
| --- | --- | --- |
| create | `create` | no link, no holder |
| update | `update` | at least one field is `take`; may also have fields that ask |
| same | `unchanged` | nothing to write and nothing to ask |
| conflict | `skip`, reason `conflict` | at least one field asks and none is `take` |
| waits for a person | `skip`, reasons `ambiguous_match`, `several_rows`, `suggested` | D4, D7 |

`preview.get` gives with each example how it was found (`link`, or the field's key), and per field
the source's value, the value here and what will happen, only for fields the person may read. Counts
per object gain `matchedByLink`, `matchedByField`, `conflicts`, `differs` (per field),
`filled`, `cleared` and `noKeyHere`. The rule of KIMP1 stays: every row ends as created, updated,
unchanged or skipped with a reason.

**D7. An import never merges two records and never picks one of two.** Two or more holders:
`ambiguous_match`; the row is held with the ids of the holders. The person picks one, and the link
points at it; the others are not touched, not even read again. Rows of the source that share the key
of **one** record here: all of them are held as `several_rows`, because an address such as
`info@` often stands on four people. Rows of the source that share a key nobody has here create
one record each, counted as `sameKeyInSource`. A record that already has a link of the same object
of this project is no candidate for another row of that object. It still counts as a holder: when a
key has two or more holders and at least one of them is free, the row is `ambiguous_match` with the
free ones as candidates. Otherwise the one person typed in by hand who shares `info@` with imported
colleagues would get the next colleague's data. When every holder is taken, the row is new.

*A file without ids is the exception.* There a row's key is made from its content (core C12), so a
corrected row in a newer file has a new key and no link, and the rule above would double its record.
For an object without `sourceId`, a record counts as taken only when the row it is linked to is in
the staging of this run. This holds only for a run that staged the whole object from the file; in a
run of decisions (D15), which stages held rows alone, every linked record is taken. A record that is
not taken by this rule is a holder: the link moves to the new key and keeps its bases,
so D5 judges the row like any changed one. Without a match field nothing changes: a corrected row is
new, and the preview says so.

If two records here are the same person,
joining them is a person's work elsewhere, never part of an import.

**D8. The base is a hash per field on the link.** `field_hashes` holds, per field id, the first 16
hexadecimal characters of the SHA-256 over project id, field id and the stored form of the source's
value. It tells "changed" on both sides without keeping a value. Rejected: the record's history
(records.md §6.13): after the intake writes one field, "changed here since the last write" is lost
for the others, and a person's work would be overwritten at the next change there; keeping the
values (a second copy of the customer's data). A hash of a phone number or a yes can be guessed by
trying, so a hash is treated as personal data: `field_hashes` and `content_hash` are set to null
together with the raw rows (D18). Once a link has `field_hashes`, `content_hash` is no shortcut to
`unchanged` any more: a decision or an open question would be passed over. A link from before TIMPD2
has no hashes and follows
the rows "without a base".

**D9. Holders are found by reading the type once, not by asking per row.** The app's own store can
look up an indexed field, but the e-mail field of the template is not indexed, phone numbers are
stored as typed, and 10,000 lookups are slow. So the preview has a phase `holders` between `keys`
and `check`: when an object has a row without a link and a field match, it reads all records of that
type with `store.list` of the person's store (sorted by id, 200 a page) and writes
`intake_match_keys`: record id and the hash of the key, no value. The preview's last phase empties the
table again, 20,000 rows a commit. A holder found there is read
again with `getMany` before it is used, and its key compared again, so a changed, deleted or hidden
record is no holder. Because of this the issue `match_field_not_indexed` of `planIssues` is
dropped by the server's `checkPlan`. Records the person cannot read are never found and never
hinted at.

*In between.* The load prepares each batch again just before it writes (core 5.4). For rows taken
for new it looks once more, with `store.list` and `in`, when the match field is indexed. If it is not
indexed, a record typed in while the load runs can end up twice; the next preview then shows the
row's link and nothing breaks. Rejected: demanding an index, which would stop most first imports.

**D10. The writer keeps to the version a row was decided on.** T06C's job reads the record and
updates it "at its present version", so a change a person saves between the decision and the write
would be overwritten, seconds to minutes later. TIMPDW lets a stored line of an import carry
`version`; the job then passes it as `expectedVersion`. The store merges when other fields were
changed since and refuses when the same field was (§6.9). A refused row (`conflict`) is
decided again with the next batch, at most 3 times, then held. A line with `version` whose record is
gone is refused (`not_found`) and never creates one; a line with `version` and no id, or in an import
of mode `create`, is `invalid_row`. `records.importStart` writes no such member, so
nothing changes for it. It closes the window the core states in C11: with `intake.matching` on,
`changed_during` stays 0. This changes about ten lines in `procedures/csv-import.ts` and
`jobs/records-import.ts`: T06C is merged, no unmerged branch changes either file on 21 December
2026. Chain B builds T09F since 22 December, and its steps S06 to S08 add its match branch to both
files: TIMPDW lands after it, with added lines beside T09F's unchanged code.

*Fields that stay.* A batch has one header (core C2). For a field a row does not change, its cell
is the value of the version it was decided on. The store compares a sent value with the one stored
now, not with the one of that version (`mergePlan`, `packages/records/src/store/merge.ts`): when a
person changed that field meanwhile, the row is refused as `conflict` and decided again. So such a
cell never overwrites an edit, and without `version` it would overwrite every one. If that value
does not come back from T06C's own `readRow` as it is stored, or the type would refuse it today (an
option that no longer exists), the row goes into a batch whose header leaves that column out.

**D11. A watch, one per project.** `tenant.intake_watches`, with the schedule in the shape of the
workflows' trigger (`every: 'hour' | 'day' | 'week'`, `minute`, `hour`, `weekday`, `timeZone`) and
`nextRunAt` of `@erp/workflow`. Arming follows `workflows/schedules.ts`: one durable delayed job
`intake.changes.fire` (an outbox row at `next_at`), armed again in the commit of each firing, no
polling, a missed time not made up. The job has the feature `core` and asks for the module's keys
itself, or a key switched off for a day would end the chain. Default: every day at a minute between
03:00 and 04:59 taken from the project's id, so that workspaces do not all call at once. Only a
project with a connection has a watch; a project of files gets its changes by a newer file (core
section 3).

It ends by itself: `ends_at` is 90 days after the start, with a notice 7 days before; the person
may move it as often as they like, never to more than 90 days from that day. Otherwise a forgotten trial would read a
company's old system for years.

**D12. A run of changes is the core's run, chained.** One run of kind `changes` passes the phases
`collect`, `preview`, `gate`, `load`, `verify`. The jobs of the core do their phase; `afterPhase` in
`intake/next.ts` names the next topic. Nothing is written by other code than for a first load, and
the same preview rules hold. Three modes (`intake_runs.mode`):

| Mode | Reads | For |
| --- | --- | --- |
| `delta` | what changed since the mark of the last run that was applied | the schedule, "fetch now" |
| `full` | every object; unchanged rows are not staged but their links are marked as seen | once a week by the watch, and when columns changed or a mark expired; the only way to see deletions where the vendor does not tell them |
| `last` | every object, every row staged | the cut-over (D16) |

`phase` belongs to the core's jobs (`keys`, `check`, `sum` and so on), so the phase of the chain is a
column of its own, `intake_runs.stage`. The core lets the sweep and `runs.cancel` find a run's topic by
its kind; for kind `changes` they ask `topicOf(run)` of `intake/next.ts`, which goes by `stage`.

*The mark.* `since` of the next read is the start of the last run that ended with everything written
or held, less five minutes (sources design section 4). It moves only in the commit that ends such a
run, in `intake_watches.marks`. While a run reads, its position is in `intake_runs.progress`
(core section 3). A run that stopped, or waits at the gate, moves nothing, so its changes are read
again.

*Before the first page.* `beginObject` empties staging, and `settleRun` needs staging for the
hashes of a link and for holds. So a run of changes calls `settleRun` for every ended run of the
project with rows not settled, before anything is emptied. Where staging was already gone, the
bases stay as they were (5.2), and nothing typed here is lost.

*A value that was not taken.* When a field could not be read, needs an option that is not here, or
its row was refused, the link's `source_changed_at` is not moved. A `full` read then stages that row
again although it did not change there, and the value arrives once the option exists.

*What the vendor allows.* A read uses the customer's own calls of the day at several vendors, and
some vendors' terms are not cleared (sources design 7.1). A watch reads daily unless a person sets
it closer, a spent quota pauses the run by the rules of TIMPVW, and a source whose key is off
cannot be watched.

**D13. What is applied unseen, and what waits.** The person agreed to the plan and its rules when
they loaded the first time and again when they started the watch. Under the same plan these go
through unseen:

- a new row without a holder becomes a record;
- a field changed there and not here is taken, also when it was emptied;
- a contradiction for which the plan says `source` or `here`.

These wait as holds, and the rest of the run goes on: a contradiction with `ask`; a first match by any
field (held as `suggested`, whatever the field); `ambiguous_match`, `several_rows`, `suggested`; a
deletion in the source (D14); a row that could not be written
(reason `retry`: a reference that is not here yet, a refusal of the store).

These stop the whole run at the *gate*, before anything is written, and the watch waits
(`waiting`):

| Reason | Rule |
| --- | --- |
| `many_updates` | more than 200 records and more than a quarter of the object's links would change |
| `many_cleared` | more than 50 values and more than a tenth of all values to write would be emptied; or at least 10 values and more than half of them |
| `many_new` | more than 500 new records and more than a quarter of the object's links |
| `many_problems` | more than 50 rows and more than a fifth of the rows have a problem |
| `many_questions` | the project would have more than 20,000 open holds; `load.start` refuses the same way (`too_many_questions`), and the person sets `wins` or another match field first |
| `plan_changed` | the plan has an error now (a column is gone, a field here was removed, a right was lost), or was saved after the watch was started or confirmed |
| `quota_exceeded` | the new records do not fit `records.count` (`checkQuota`, as `load.start` asks it) |
| `needs_new` | a new field, type or option is needed that was not needed before; the unknown value alone is an issue of its row and its base stays |

A first match waits because the old system may be fed by strangers: whoever fills in a public form
there with a customer's address would else get a link to that customer's record, fill its empty fields
(a phone number, a bank account) and go on changing them, with nobody looking. In a preview a person
sees matches before they load; here nobody does.

The counts given to `judgeRun` are those of this run plus what runs of this watch applied unseen in the
last 24 hours; hourly runs would else each stay just under the limits. `quota_exceeded`, `plan_changed`,
`needs_new` and `many_questions` are asked by the job, not by `judgeRun`.

A vendor's fault often looks like "everything is empty now"; a person sees such a run before it does
harm. The run's preview is then the project's preview: `load.start` with it applies it. The commit
that ends that load takes the marks from the stopped run's `progress` and the loaded plan's version into
the watch, sets it `active` and arms it. `changes.resume` drops it instead.

**D14. Something was deleted there.** Known from the vendor (the ids the collector kept in
`intake_source_info`, kind `deleted`, with this
run's id) or from a `full`
read that reached its end: a link whose id was not seen. Never guessed from a `delta`, and never for an object
without `sourceId`, where a changed row looks like a missing one. It is judged after the object was
read to its end: an id that also came as a row in the run is a row (a contact moved between folders is
reported as both). A deletion is
never followed unseen, whatever the plan says: rights narrowed in the old system look the same as
deletions, and a deleted record cannot be brought back in our store. The link gets `gone_at`, and a
hold `gone` waits, unless the project's `onGone` is `keep` (then it is only counted). The person
decides: keep the record (nothing changes, never asked again) or remove it. Removing goes through the
store with the person's rights, at the version that was shown, and only when no live record points
at it (`isPointedAt`, core 5.6); else it stays with the reason. `remove` takes named items only, at
most 200 a call, never "all of a kind". The answer says before that it
cannot be undone. A row that comes back clears `gone_at` and the hold.
The deletion has a ledger row with the new action `remove`, committed before the write, so that it
is as quiet as the rest of the import (C5) and `writtenBy` can settle it after a stop.

A record deleted **here** is never made again (core C11, `record_gone`), and nothing is sent to the
source.

**D15. Holds: one table, one row per source row, decided by a person, applied by a run.** A hold
keeps the raw row, because staging is emptied before the next read. A newer version of the row
replaces the older one in the hold. `holds.decide` stores decisions; `holds.apply` starts a run
of kind `changes` that reads nothing: it stages the held rows with their decisions and goes through
preview and load. It keeps the hold's `source_key` and does not make it again: a row known by its
content would else be counted from 1 anew and take the link of its twin. A decision counts for the
record as it was shown: when its version is no longer the hold's `record_version`, nothing is written
and the hold stays open with the present values. One way to write, one report, one undo.

*A question must be able to come back.* A `full` read passes over a row whose `source_changed_at` is the
link's. So the link's `source_changed_at` moves only when nothing of the row waits. Else a question whose
hold was closed by a restore would never be asked again. Holds of reason `retry` join every run by
themselves, at most 10 times, then stay for the person. Raw rows in holds go with staging, 30 days
after the last activity of the project (core C20); an active watch is activity. Erasing one person
(T12I) calls `markStagingStale` (section 3).

**D16. Cut-over has two calls with a look in between.** `cutover.start` stops the watch and starts a
run of mode `last`. When it is done the server compares both sides (section 5.4) and keeps the
result with the run. `cutover.finish` ends it: refused when the comparison is older than 24 hours,
when a run is active, and when the numbers of open holds and unexplained rows are not the ones the
person confirms. It then closes the project and ends the connection. Starting is not final: the
watch can be resumed until `finish`.

**D17. The connection goes unless something else uses it.** `connections.remove` deletes a
connection whatever uses it. TIMPDW adds a registry, `packages/server/src/connectors/uses.ts`: each
module registers a function that counts its uses of a connection: workflows by their
`callConnector` steps in the published configuration and the draft, enabled or not (a body that fails
its shape gives no references, so there the id is looked for in its text); the scheduling link
(`tenant.schedule_calendly`); inbox channels (`tenant.inbox_channels.connection_id`); open intake
projects from TIMPD, where the caller takes its own project off the number. TINT's
`integration_sync_rules` is added by whichever side merges second, T09F's schedules and data sources by
TIMPDW, which lands after it. A use nobody registered would be cut off without a word, so a test reads the catalog and fails
for a tenant table with a column `connection_id` that is neither registered nor on its list of
exceptions (`connector_calls`, `integration_oauth`). Uses are answered only to a person with
`config.edit.workflows`. With `end: 'remove'`
(the default) and no use, `finish` calls `revokeTokens` and `removeConnection` of the connector
code, as `connections.remove` does, with the same grant. With a use, or with `end: 'keep'`, it
stays, and the answer names the kinds and numbers of uses. A pasted token cannot be taken back from
here (`none` from `revokeTokens`): it is deleted here and the answer says `endItThere: true`, so
that the person ends it in the old system.

**D18. What stays after the cut-over.**

| What | How long |
| --- | --- |
| Imported records | they are ordinary records |
| Links | until the project is removed, but without `field_hashes` and `content_hash`, which go with the raw rows (a later file then follows the rows "without a base"): they stop a later import or the export part from doubling a record (part design section 9) |
| Runs, counts, the comparison | until the project is removed; numbers and names of columns only |
| Raw rows, files, holds, match keys | 30 days after `finish`; holds left open are dropped at `finish`, after the person confirmed their number |
| The ledger, and with it undo | 30 days after each run (core C20) |
| Tokens and secrets | gone at `finish`; the call log keeps codes only |

**D19. Undo of a run of changes.** `undo.start` (TIMPS2) takes runs of kind `changes` too, newest
first as for loads; its rules stay, new ids after a restore among them. Besides: fields put back get
their base set to the source's
value, so the next run does not write them again; the watch is paused (`undone`), because a full
read would bring removed records back; a record removed at the person's word (D14) is listed as
`removed_on_request`.

**D20. The person who owns the project is the person every run acts as.** As in the core (C17), with
`recipientAccess` at every slice. The watch also needs `config.edit.workflows` at every firing. No
member any more: paused, `owner_gone`. Right lost: paused, `no_right`. Nobody can take over a
project, because staging and holds are raw data only its owner may see. A colleague who goes on
starts a project of their own; matching by e-mail then finds the records that are here, which is
what this track is for. Rejected: a transfer to an administrator (a new way to raw personal data).

## 3. Data of TIMPD

All tables: `tenant_id uuid not null` first in the primary key, `select tenant_fn.protect(...)`, the
default grants. Additive; no online step; existing rows get null.

**`4040_intake_matching.sql` (TIMPD2)**

`tenant.intake_match_keys`, key `(tenant_id, type_id, record_id, project_id, field_id)`, index
`(tenant_id, project_id, field_id, key_hash)`: `key_hash text not null` (SHA-256 over project id and
key), `created_at`. Keyed by tenant, type and record id as `CLAUDE.md` asks; emptied at the start of
each `holders` phase and by the sweep.

`tenant.intake_holds`, key `(tenant_id, project_id, source_object, source_key)`; index
`(tenant_id, project_id, state, kind)`; index `(tenant_id, type_id, record_id)`:

| Column | Type | Notes |
| --- | --- | --- |
| `source_object`, `source_key` | `text not null` | as on the link |
| `kind` | `text not null` | check in `('fields','ambiguous_match','several_rows','suggested','gone','retry')` |
| `state` | `text not null default 'open'` | check in `('open','decided','closed')` |
| `type_id`, `record_id` | `uuid` | the record in question; null for `ambiguous_match` and a new row |
| `record_version` | `int` | the version the question was asked at |
| `candidates` | `uuid[] not null default '{}'` | at most 20 holders |
| `field_ids` | `uuid[] not null default '{}'` | the fields that ask |
| `row` | `jsonb` | `{ [column name]: text or null }`, the raw row; null for `gone` and once closed |
| `reason` | `text` | for `retry`: the code |
| `decision` | `jsonb` | `{ fields?: { [fieldId]: 'source' \| 'here' }, recordId?, create?: true, remove?: true, keep?: true }` |
| `decided_by`, `decided_at` | `uuid`, `timestamptz` | |
| `tries` | `int not null default 0` | |
| `run_id` | `uuid not null` | the run that wrote it last |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |

`alter table tenant.intake_links add column field_hashes jsonb`: `{ [fieldId]: 16 hex }`. The core's
`intake_links.source_owner` stays the only place for a source's owner; matching does not read it. The
core's `markStagingStale` (used when a person is erased) also closes open holds, empties their `row` and
sets `field_hashes` to null: a hold keeps a raw row for as long as a watch runs.
`alter table tenant.intake_rows add column decision jsonb`: `{ by: 'link' | fieldId, version, take:
[], ask: [], differs: [], cleared: [] }`, field ids and numbers only.

**`4041_intake_changes.sql` (TIMPD)**

`tenant.intake_watches`, key `(tenant_id, project_id)`:

| Column | Type | Notes |
| --- | --- | --- |
| `schedule` | `jsonb not null` | without `kind` |
| `state` | `text not null default 'active'` | check in `('active','waiting','paused','ended')` |
| `reason` | `text` | why it waits or is paused: a gate reason, `owner_gone`, `no_right`, `signed_out`, `connection_off`, `failing`, `expired`, `undone`, `restored`, `by_person`, `cutover` |
| `plan_version` | `int not null` | the plan the person agreed to |
| `marks` | `jsonb not null default '{}'` | per object `{ at, mark?, fullAt }`; at most 1,048,576 bytes, the core's rule for `progress`; a mark may have 65,536 characters |
| `next_at`, `outbox_id`, `last_fired_at` | `timestamptz`, `uuid`, `timestamptz` | |
| `last_run_id` | `uuid` | |
| `failures` | `int not null default 0` | failed runs in a row |
| `ends_at` | `timestamptz not null` | D11 |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |

`alter table tenant.intake_runs add column mode text` (check null or in `('delta','full','last',
'decisions')`), `add column stage text` (check null or in `('collect','preview','gate','load','verify')`).
`alter table tenant.intake_links add column seen_run_id uuid, add column gone_at
timestamptz`. `alter table tenant.intake_projects add column cut_over_at timestamptz, add column
connection_end text` (check null or in `('pending','removed','kept')`).

Where the core has a check on `intake_writes.action`, `4041` widens it by `remove`.

A new project option, no column: `onGone: 'ask' | 'keep'`, default `ask`.

**Restore** (`packages/db/src/tenant-tables.ts`): `intake_match_keys` `transient`; `intake_holds`
and `intake_watches` `restore`. The hook `intake.stop` of the core
(`packages/server-admin/src/restore/intake.ts`; entries `intake_holds` and `intake_watches` with
`intake.stop` in `REPLAY_REQUIRED`) also pauses every watch with `restored`, empties
its `marks` (the next read is `full`) and sets open holds to `closed` with `row` null: a full read
asks again, and an erased person's raw row does not come back.

## 4. Server and API of TIMPD

### 4.1 Files

| File | Track | Holds |
| --- | --- | --- |
| `packages/server/src/procedures/csv-import.ts`, `jobs/records-import.ts` | TIMPDW | `version` of a line (D10) |
| `packages/server/src/connectors/uses.ts` | TIMPDW | `defineConnectionUse({ kind, count })`, `connectionUses(ctx, connectionId)` |
| `packages/server/src/intake/decide/keys.ts` | TIMPD1 | `matchKey`, `keyHash`, `isMatchType` |
| `intake/decide/candidates.ts` | TIMPD1 | `matchRows` |
| `intake/decide/fields.ts` | TIMPD1 | `fieldHash`, `decideField`, `decideRecord` |
| `intake/decide/gate.ts` | TIMPD1 | `judgeRun` and its numbers |
| `intake/decide/compare.ts` | TIMPD1 | `compareObject` |
| `intake/holders.ts`, `intake/holds.ts`, `procedures/intake/holds.ts`, `contract/intake/holds.ts` | TIMPD2 | D9, D15 |
| `intake/rows.ts`, `preview.ts`, `hand-over.ts`, `settle.ts`, `plan.ts` (built by TIMPS1 and TIMPS) | TIMPD2 | calls into `decide/` |
| `intake/next.ts`, `intake/watch.ts`, `intake/gone.ts`, `intake/cutover.ts`, `jobs/intake-changes.ts`, `procedures/intake/changes.ts`, `procedures/intake/cutover.ts` and their contracts | TIMPD | D11 to D19 |

### 4.2 The pure functions (TIMPD1)

They import no database, no clock and nothing of `@erp/intake`, so the track needs nothing unmerged.

```ts
type Stored = FieldValue | null;                         // @erp/records; null: no value
type Wins = 'source' | 'here' | 'ask';
interface FieldFacts {
  fieldId: string; required: boolean; wins: Wins | null;
  source: { read: true; value: Stored } | { read: false };
  here: Stored; base: string | null;                     // fieldHash, or null: not known
}
type FieldAnswer = { fieldId: string; does: 'same' | 'take' | 'keep' | 'ask'; base: string | null;
  differs: boolean; cleared: boolean; filled: boolean; issue: 'required_empty' | null };
fieldHash(projectId: string, fieldId: string, value: Stored): string;
decideField(projectId: string, f: FieldFacts): FieldAnswer;
decideRecord(projectId: string, fields: readonly FieldFacts[]): { outcome: 'update' | 'same' | 'conflict';
  answers: FieldAnswer[] };

matchRows(input: {
  rows: readonly { rowNo: number; keys: readonly (string | null)[] }[];   // one per match field, in order
  holders: readonly ReadonlyMap<string, readonly string[]>[];            // per field: key hash -> record ids
  taken: ReadonlySet<string>;                                            // linked already, by D7
}): Map<number, { found: 'none' } | { found: 'one'; recordId: string; by: number }
  | { found: 'several_records'; recordIds: string[] } | { found: 'several_rows'; recordId: string }>;
```

`matchRows` takes the first field whose key has a holder that is not taken; if a later field names
another record, the answer is `several_records` with both. It then sets every row that got the same
record to `several_rows`. `judgeRun(counts, facts) → { go: true } | { go: false; reasons: string[] }`
holds the numbers of D13 as constants. `compareObject` is section 5.4.

### 4.3 Procedures

Meta as the core's: scope `tenant`, not public, every changing procedure `FORBIDDEN` in a read-only
preview or a preview as roles (`readOnlyPreview`), anything not of a project of the caller is
`NOT_FOUND`. "W" needs the grant `config.edit.workflows`.

| Procedure | Effect | Input | Output and refusals | Track |
| --- | --- | --- | --- | --- |
| `intake.holds.list` | read | `{ projectId, kind?, object?, cursor? }` | 50 a page: kind, object, the row's values, record id and label, candidates with labels, per asking field both values; only what the person may read now | TIMPD2 |
| `intake.holds.decide` | change | `{ projectId, items: { object, key, decision }[] }` (1 to 200) or `{ projectId, all: { kind, object?, fieldKey? }, decision }` | `{ decided, refused: { object, key, code }[] }`; codes `not_open`, `not_a_candidate`, `record_changed`, `record_taken`, `wrong_kind` | TIMPD2 |
| `intake.holds.apply` | change | `{ projectId }` | `{ runId }`; `CONFLICT` `run_active`, `nothing_decided` | TIMPD2 |
| `intake.changes.start` | change, W | `{ projectId, schedule, planVersion, unattended: true, endsAt? }` | the watch; `CONFLICT` `not_connected`, `not_loaded_yet`, `version`, `already_started`; `VALIDATION` `invalid_schedule` | TIMPD |
| `intake.changes.get` | read | `{ projectId }` | the watch with state, reason, next time, open holds per kind, the last 10 runs, `alsoScheduled` (uses of the connection by other kinds) | TIMPD |
| `intake.changes.update` | change, W | `{ projectId, schedule?, endsAt?, onGone? }` | the watch | TIMPD |
| `intake.changes.pause`, `.resume` | change, W | `{ projectId }`; `resume` also `{ planVersion }` | the watch; `resume` clears `waiting`, takes the plan as agreed and arms | TIMPD |
| `intake.changes.run` | change, W | `{ projectId, full?: boolean }` | `{ runId }`; `CONFLICT` `run_active`; at most 6 an hour | TIMPD |
| `intake.cutover.start` | change, W | `{ projectId }` | `{ runId }`; a project of files compares its last load and needs no read | TIMPD |
| `intake.cutover.get` | read | `{ projectId }` | the comparison, its age, open holds, uses of the connection | TIMPD |
| `intake.cutover.finish` | change, W | `{ projectId, runId, confirm: { openHolds, unexplained }, end: 'remove' \| 'keep' }` | `{ connection: 'removed' \| 'kept' \| 'none', revoke: code, endItThere, usedBy: { kind, count }[] }`; `CONFLICT` `run_active`, `outdated`, `numbers_changed` | TIMPD |

`remove` in a decision needs the right to delete the record at the moment it is applied.

**Feature keys** (off): `intake.matching` (TIMPD2) and `intake.changes` (TIMPD). Both need
`intake.core`. Without `intake.matching` a plan with `match.by = 'field'` is refused as today
(`match_by_field_not_ready`) and C11 holds as built.

**Jobs**

| Job | Queue, feature | Does | Track |
| --- | --- | --- | --- |
| `intake.changes.fire` `{ projectId, at }` | `automation`, `core` | when the watch still has this `next_at` and is `active`: checks keys, owner, right, connection; makes the run and arms the next time in one commit. A run still active: only arms | TIMPD |
| `intake.changes` `{ runId }` | `bulk`, `intake.changes` | the phases `gate` and `finish` of a run of changes, the marks, `gone` holds, removals decided | TIMPD |
| `intake.collect`, `intake.preview`, `intake.load` | as built | run their phase for kind `changes`, then `afterPhase` | TIMPD, one call each |
| `intake.sweep` | as built | also: match keys and holds of idle projects, watches whose job is lost (armed again), watches past `ends_at`, connections `pending` for over an hour (5.5); a run of changes that stands still gets the topic of its phase (`topicOf(run)` in `intake/next.ts`), which `runs.cancel` uses too | TIMPD2, TIMPD |

**Notices** (`notifications/kinds.ts`, feature `intake.changes`): `intake.changes.waiting` (inbox,
e-mail as digest; at most once a day per project: open holds or a gate), `intake.changes.paused`
(inbox, e-mail at once: the reason), `intake.changes.ending` (7 days before `ends_at`). Runs that
only applied changes send nothing. The subject holds ids and codes.

**What TIMPVW's collector gets from TIMPD** (its file, one call each): `readFrom(project)` gives
`since`, mark and mode per object from the watch instead of the last run; `markSeen(tx, …)` after
each page of a `full` or `last` read, the rows it did not stage among them; in mode `last` it stages
unchanged rows too. Both write with `commitChange(ctx.db, …)`, never `ctx.commit`. The ids in `deleted`
it keeps already (sources Q40.340); TIMPD reads them at the gate.

## 5. How it runs

### 5.1 Matching in the preview (TIMPD2)

`keys` as in the core, then `holders` (D9; 200 records a page, slices of `SLICE_MS`; at most 500,000
records of a type, else the plan error `type_too_large_to_match`), then `check` per 1,000 rows:
links; for rows without one `matchRows` (the limit of 500,000 counts records the person can read, so
that the error tells of no others); the linked and matched records with `getMany`;
`prepareRow`; `decideRecord` against the stored forms (`validateValues` of `@erp/records/model`
gives them); the outcome of D6 and `decision` on the row. Decisions of holds that joined the run
come before the rules: a chosen `recordId` is the match, a field's `source` or `here` is its `wins`,
`create` makes it new.

### 5.2 Writing (TIMPD2)

The hand-over makes lines `{ commandId, cells, version }` for updates. The turn keeps the core's two
commits. *Settling* (`commitChange(ctx.db, …)`, `settleRun` with `writtenBy`): `written` sets the link
with version and the new bases of all fields that did not ask; asking fields become a hold in the same
commit; a hold whose question is answered is `closed` and its `row` set to null. `settleRun` does the
same for a run that was cut off; where staging is gone it leaves the bases as they were, which can only
make a later run ask once more. A row refused with `conflict` goes back to `open` with its command id,
which was never used, and is decided again when it is next prepared; `decision.tries` counts, and the
third refusal makes a hold. *Preparing* (`ctx.commit`): rows that write nothing are settled there, with
their holds. A first match that is `same` writes no record but does make the link.

### 5.3 A run of changes (TIMPD)

`settleRun` (D12), `collect` (TIMPVW), `preview` (5.1) with the open holds of reason `retry` staged beside the fresh
rows unless the same row came again; `gate` (`judgeRun`); then `load`, or the end of the run with
`counts.gate` and `preview_run_id` set, the watch `waiting`; at the end `verify`, the marks, the
notice. Five failed runs in a row pause the watch (`failing`); a run paused for a new sign-in for 7
days is cancelled and pauses it (`signed_out`); without a watch the core's 30 days hold. While the
billing stage is `restricted` or `shut`
nothing is fetched.

### 5.4 The comparison (TIMPD)

Per object, from the run of mode `last`, all counts as the person can see them:

```
read in the source = linked and here + linked and not here for this person + held as new or unclear
                     + skipped, per reason + unexplained
```

A row counts in the first group it fits, in this order; the second group does not say whether a record
was deleted or cannot be read. `unexplained` is the difference and must be 0; it is shown, never rounded away. Beside it, for
information: the vendor's own count when it tells one; `goneThere` (records here whose row is
deleted there); `onlyHere` (records of the type without a link of this project); open fields; and
for at most 10 money fields the sum per currency in the source and in the linked records. A sum
that differs is explained by the number of records with a field kept or asking. The object is
`agrees` when `unexplained` is 0 and the sums agree or have such records.

### 5.5 Finishing (TIMPD)

One commit: the project `closed`, `cut_over_at`, the watch `ended` with its job cancelled, open holds
closed with their rows removed, `connection_end` `pending` or `kept`. After it, outside the
transaction: `connectionUses` once more, `revokeTokens`, `removeConnection`, then a commit that sets
`removed` with the vendor's code in the audit entry. If the process dies in between, calling
`finish` again goes on, and the sweep does it after an hour as the system, since the person's word
is recorded. Both ask `connectionUses` first: a use that came in between means `kept`. A vendor that
refuses to revoke never keeps the token here.

## 6. Decisions on learned profiles

**L1. Three hands.** The workspace's administrator allows sharing with a setting
(`intake` / `profiles.share`, `off` by default, grant `customize`). The person who made the import
offers it, seeing exactly the text that will leave. Staff publish it, or not. No hand can do another's
part. Staff can sign in to a workspace as one of its people (L10), so `intake.profiles.offer` answers
`FORBIDDEN` in such a session (`actor.staffId` is set): else one member of staff could switch sharing on,
offer and publish. Rejected: letting an administrator open a colleague's project (core C17); offering by itself.

**L2. What can be offered.** The plan of a project of files whose load ended with at least one
record written, table by table, if the table came neither from a profile nor from a connected
source: tables of Airtable or Notion are a company's own design and nobody else has them.

**L3. A closed format, made up of known words.** `learnedBodySchema`
(`packages/server/src/intake/learned/format.ts`, strict zod, unknown members refused; `template`,
`typeKey` and `fieldKey` match `^[a-z][a-z0-9_]{0,39}$`; every member that names a column is a header in
its normalized form):

```ts
interface LearnedBody { version: 1; template: string; tables: LearnedTable[] }          // 1 to 20
interface LearnedTable {
  id: string;                         // 't1' to 't20'
  signature: string;                  // 64 hexadecimal characters
  columnCount: number;                // 3 to 500
  typeKey: string;                    // a type of the template
  sourceId?: string;                  // a header
  match: { by: 'link' } | { by: 'field'; fieldKey: string; also?: string[] };
  fields: LearnedField[];             // 1 to 200
}
interface LearnedField {
  fieldKey: string;                   // a field of that type in the template
  from: string[];                     // 1 to 5 headers
  join?: ' ' | ', ' | '\n' | '-' | '/';
  transform: LearnedTransform;
  onError: 'skip_value' | 'skip_row';
}
type LearnedTransform =
  | { kind: 'text' | 'email' | 'url' | 'phone' | 'choice' } | { kind: 'name_part'; part: 'first' | 'last' }
  | { kind: 'number'; decimal: '.' | ','; thousands?: ' ' | '.' | ',' | "'" }
  | { kind: 'money'; decimal: '.' | ','; thousands?: ' ' | '.' | ',' | "'"; currencyFrom?: string }
  | { kind: 'date' | 'dateTime'; format: string }          // one of DATE_FORMATS, a fixed list
  | { kind: 'boolean'; words: string }                     // the name of a fixed pair, for example 'yes_no_en'
  | { kind: 'multiChoice'; separator: ';' | '|' | ',' }
  | { kind: 'reference'; table: string; by: 'sourceId' | { column: string } }
  | { kind: 'user'; by: 'email' | 'sourceId' };
```

Left out, because each can hold a value or a thing of the tenant: names of files and sheets;
constants; the values of a choice list and what they map to (they are cells: "Won", a customer's
own status); words for yes and no outside the fixed pairs; new types and new fields with their
labels; fields the tenant added to a type (only keys of the published template version pass);
currency, country and time zone (the next workspace has its own); `wins`; the project's name and
people; a choice's `other` and a text's `maxLength` (the rules set them anew). A column that goes
nowhere is not listed, neither in the body nor among the unfamiliar headers; it is only in the
signature, a hash over all headers of the table.

**L4. The one free text is a header, and headers are checked.** Stored after `normalizeHeader`,
and found again in the next file by its normalized form. The rules look at the header **as the file
has it** and again at the stored form, because normalizing turns `jan@example.org` into three
harmless words. A file without a header row would give its first person as "headers", so a table is refused as a whole
(`header_looks_like_data`, naming the column to the person only) when any of its headers

1. is longer than 60 characters, or reads as an e-mail address, a web address, a phone number, a
   date, or holds five digits or more, in a row or not;
2. is not a familiar word (the dictionary of `@erp/intake`, the labels and keys of the template) and
   equals a cell of any staged table of the project (a sheet with one column per customer has their
   names as headers, and the customers are cells of another sheet), or holds, as whole words, the full
   name of a member or the name of the workspace; both sides are compared after `normalizeHeader`;
3. becomes equal to another after normalizing.

Every column of the table is checked, also those that are not used, because all of them are in the
signature.

**L5. Staff confirm what is not familiar.** The offer marks each unfamiliar header. The staff side works
the list out again from the body (dictionary of `@erp/intake`, labels and keys of the template) and joins
both, so that it does not rest on what a workspace's server sent. `publish` takes
the exact list of them that the staff member confirms as names of columns; a missing or extra one
refuses. Nothing is published without staff.

**L6. How "no value reaches a profile" is proven.** Four ways, each a test or a check that runs
in `pnpm verify`:

1. *By the shape.* The schema is applied when the offer is made, before the platform function is
   called, before staff publish, and when a profile is read. A test walks the schema and fails when
   a text member appears that is neither a header nor a member of a fixed list.
2. *By planted values.* 2,000 generated imports (seeded) with a planted word in every cell, sheet
   name, file name, constant, choice value, new field, new option, member and project name: no
   planted word, whole or any 5 characters of it, is in the body, the event, the audit entry, the
   call to the platform or the platform's tables.
3. *By files without headers.* A fixture of 40 such files in three languages: none can be offered.
   Where a header row of ordinary words cannot be told apart, the case is listed in the report, and
   L5 is what stops it.
4. *By people.* The offering person sees the text; staff confirm each unfamiliar word.

What is not claimed: that a header can never be a word a tenant made up. It can, in an *offer*. It
gets into a *profile* only when a member of staff says it is the name of a column.

**L7. Two tables, so that a profile knows no tenant.** Offers name their workspace; profiles do
not, and no answer to a tenant says that others use the same system. Staff see an offer without its
workspace's name: they judge the columns, not the customer. The staff audit keeps the input of every
changing procedure (`summarizeInput`, `packages/server-admin/src/audit.ts`), lists of up to 20 texts word
for word, for ever. `confirmHeaders` is therefore in `REDACTED_INPUT`; else a withdrawn header would
stand there. The name of a profile is written by staff, answered to every workspace that uses it, and
must name the system, never a customer (RUNBOOK).

**L8. The same signature, nothing less.** A learned table is used when its signature equals the
staged table's. A profile holds all tables of its offer; the profile with the most tables found
wins, on a tie the newest. A reference to a table that is not there goes to `open`. Order in
`plan.propose`: a profile of TIMPP, then a learned one, then the rules. The result passes
`checkPlan` with the person's rights like any plan, choice values are matched to options by the
rules, and the person still previews. A wrong or hostile profile can therefore propose a bad
mapping and nothing else.

**L9. A tenant can withdraw, also after publishing.** The offer's text is deleted at once. A profile
that came from it is taken back (state `withdrawn`, its text deleted) unless another workspace's
offer that was not withdrawn stands behind it too **and has the same body**. Two offers can share a
signature and differ in the text, and `replace: true` puts the newer one's text into the profile, so
another offer alone proves nothing about whose text it holds. When the profile goes, the other
offers behind it return to `offered`, for staff to publish again. Plans already made from it belong to the
workspaces that made them. Switching the setting off stops new offers and withdraws nothing.
Deleting a workspace withdraws each of its published offers by this same rule and then deletes all
its offers: the text it gave leaves with it (changed by TIMPL1R1 on 24 December 2026; before, what was
published stayed, and nobody could have removed a deleted customer's text any more). Restoring such a workspace from a backup
publishes nothing again.

"The text" is the body and the list of unfamiliar headers. The signatures of an offer and of a
profile (hashes, from which no header can be read, though who guesses all headers of a table can
prove the guess) and the name staff gave the profile outlive a withdrawal, beside the state and the times; a deleted workspace's offers go
as whole rows, its profile stays as such a row without a text.

**L10. No procedure for "staff run an import".** Part design section 8 names `staff.intake.run`.
`support.start` (built) already lets staff with `support.signin` open a workspace as one of its
people; the workspace's administrators get an e-mail, and it is written to `tenant.staff_access` and
the staff audit. Staff then use the same procedures as the customer, on that person's projects.
Nothing is added.

## 7. Data, server and API of learned profiles

**`packages/db/migrations/platform/4030_intake_profiles.sql` (TIMPL1)**

`platform.intake_profiles` (no column names a tenant): `id uuid primary key`, `name text not null`
(1 to 80, written by staff), `version int not null default 1`, `state text not null` check in
`('published','retired','withdrawn')`, `signatures text[] not null` (1 to 20, each 64 hexadecimal
characters), `body jsonb` (null exactly when `withdrawn`; at most 65,536 bytes), `published_by
uuid`, `published_at`, `updated_at`; GIN index on `signatures` where published.

`platform.intake_profile_offers`: `id uuid primary key` (made by the tenant's server), `tenant_id
uuid not null references platform.tenants`, `offered_by uuid not null`, `offered_at`, `state` check
in `('offered','published','rejected','withdrawn')`, `signatures text[] not null`, `body jsonb`
(null once rejected or withdrawn), `unfamiliar text[] not null default '{}'` (headers; emptied with
the body), `profile_id uuid`, `reviewed_by uuid`, `reviewed_at`, `reason text` (a code:
`not_a_known_system`, `looks_like_data`, `duplicate`, `wrong_mapping`); index `(tenant_id,
offered_at)`.

Definer functions, for `erp_client` and `erp_admin`, by the rules of `docs/HOWTO.md`:

| Function | Does |
| --- | --- |
| `platform_api.intake_profile_offer(p_tenant_id, p_offer_id, p_offered_by, p_signatures, p_body, p_unfamiliar)` | inserts; the same id again: nothing; more than 50 open offers of the tenant: `too_many` |
| `platform_api.intake_profile_offers_of(p_tenant_id)` | that tenant's offers: id, state, times, reason, the profile's name; the body while `offered` |
| `platform_api.intake_profile_withdraw(p_tenant_id, p_offer_id)` | L9 in one statement; an offer of another tenant: nothing; the tenant's row held for more than 5 seconds: `SHELF_BUSY`, nothing changed, try again (`4033`) |
| `platform_api.intake_profiles_by_signature(p_signatures)` | published profiles with one of them: id, name, version, signatures, body; at most 20; no tenant, no count; asked with more than 20 signatures or with one that is none: nothing (`4033`) |

`deleteTenant` (`packages/server-admin/src/procedures/delete.ts`, before the row of
`platform.tenants`, which the offers reference): withdraws the published offers with the function
above, then deletes them all (L9). One line: `RESTORE_OUTSIDE` (`platform.intake_profile_offers`: `keep`; a restore must not undo a withdrawal).

**Staff side (TIMPL1)**, permission `intake.profiles` (new in `STAFF_PERMISSIONS`; `owner` has it,
`support` does not get it): `staff.intakeProfiles.offers` `{ state?, cursor? }`, `.offer` `{ offerId
}` (body, unfamiliar headers, published profiles with the same signature), `.publish` `{ offerId,
name, confirmHeaders, profileId? }` (with `profileId`: the offer stands behind that profile too; its
text is replaced only with `replace: true`, version + 1), `.reject` `{ offerId, reason }`, `.list`,
`.get`, `.rename`, `.retire`. `.offers`, `.offer`, `.list` and `.get` are added to `READ_ONLY_PROCEDURES`, `.publish` with
`confirmHeaders` to `REDACTED_INPUT` (both in `audit.ts`); the permission gets its label and description
in the catalog, namespace `admin`, in every language. Contract in `packages/api-contract-admin/src/intake-profiles.ts` with
one line in `contract.ts`; handlers in `packages/server-admin/src/procedures/intake-profiles.ts`.
Every change writes its `platform.staff_audit` row with ids and codes in the same transaction.
`publish` checks the body against the schema and every key against the template's published version.
Unmerged branches add to `packages/db/src/schema/platform.ts` and `packages/db/src/platform-api.ts` too
(TS6A and five others): one added block in each.

**Tenant side (TIMPL)**, feature key `intake.profiles` (off), files
`packages/server/src/intake/learned/{make,use}.ts`, `procedures/intake/profiles.ts`:

| Procedure | Effect | Input | Output and refusals |
| --- | --- | --- | --- |
| `intake.profiles.check` | read | `{ projectId }` | what would be sent, word for word, per table; unfamiliar headers; refused tables with code and column |
| `intake.profiles.offer` | change | `{ projectId, tables: string[], bodyHash }` | `{ offerId }`; `FORBIDDEN` in a support session; `CONFLICT` `sharing_off`, `changed` (the hash is not that of the text now), `nothing_to_offer`, `too_many` |
| `intake.profiles.list` | read, `customize` | `{}` | the workspace's offers: who, when, state, the text while open |
| `intake.profiles.withdraw` | change | `{ offerId }` | `{}`; the person who offered, or `customize`; else `NOT_FOUND` |

`offer` and `withdraw` commit an audit entry (the offer's id, signatures and number of tables) and
queue the job `intake.profiles.send` (`interactive`, feature `core`), which calls the platform
function: tenant data and platform are two databases, and no SQL joins them. For `offer` the job
makes the body again from the project and sends it only if its hash is still the one agreed to; the
event holds ids and the hash, never the body.

## 8. Screens for later, people using the app, stand-ins

Lines for `autobuild/UI_DEFERRED.md`:

| Screen | What it must do | Procedures |
| --- | --- | --- |
| Match rule in the mapping [TIMPD2] | which field finds an existing record, further fields, per field who wins | `plan.save` |
| Preview with matches [TIMPD2] | create, update, same, conflict; both values side by side; how often each field differs | `preview.get` |
| What waits for you [TIMPD2] | holds by kind; decide one, or all of a kind; apply | `holds.*` |
| Keep fetching [TIMPD] | how often, until when; the last runs; why it waits or is paused; go on | `changes.*` |
| Switch for good [TIMPD] | the comparison in plain numbers, what is still open, end or keep the connection, "end the key in the old system" | `cutover.*` |
| Share how this file was read [TIMPL] | the exact text; what is refused and why; withdraw | `profiles.*`, `settings.module.*` |
| Staff: offered and published profiles [TIMPL1] | review with unfamiliar words marked; publish, reject, rename, retire | `staff.intakeProfiles.*` |

**Frozen contract clauses changed: none.** `records.md` §6.9 and §6.14 are used as written. If a
builder finds one needed, the step stops and reports.

**What people notice.** Nothing until staff switch a key on. A watch's bulk work waits in line like
any import; records it writes set off no workflow (core C5, C7).

**Stand-ins.** The fake vendor of TIMPV1 plays a system that changes between two reads. The live
check needs a vendor's test account.

**Lines for `docs/HUMAN_TODO.md`**: with a real account, start a watch, change a record on both
sides, delete one there, then cut over and look in the vendor's settings that the access is gone;
the privacy text says that column names (never contents) may be shared if an administrator allows
it, and that a trial period reads the old system on a schedule.

**Deploy**: three additive migrations, no new variable, no start-up check.

## 9. Isolation, sign-in and permissions

What changes: a job on a schedule updates existing records with its owner's rights of that moment; a
decision of a person can remove a record; T06C's writer takes a version; one platform table is
written from tenants and one is read by all of them. Sign-in, roles, grants and the store's rules do
not change.

**K1, the isolation suite.** Tables `intake_match_keys`, `intake_holds`, `intake_watches`; every
procedure of 4.3 and 7 with B's project, hold and offer in place of A's; `tenant job
intake.changes.fire`, `intake.changes`, `intake.profiles.send`; the four platform functions
(`isolation-inputs/platform-api.ts`; `intake_profiles_by_signature` takes no id and joins
`ACROSS_TENANTS` with a case of its own).

**Attack cases**, each its own test (`packages/server/test/isolation/intake-changes.test.ts` for 1 to
17, `intake-profiles.test.ts` for 18 to 26):

1. A match value held only by a record of another workspace: the row is new; nothing tells of it.
2. A match value held by a record the person may not read: the row is new; preview, holds and
   counts are the same as when it did not exist. (A unique field refuses at the write as today.)
3. A match field that is hidden from the person answers as an unknown field.
4. A holder that became unreadable, was deleted or changed its value after `holders`: no match.
5. A record the person may read and not update: skipped `forbidden`, no hold offers to change it.
6. A field hidden or made read-only between the preview and the batch: never written, not shown in
   a hold, and its base not moved.
7. `holds.decide` with a record that is no candidate, of another type, of another workspace, or
   linked to another row: refused, the same answer for all.
8. `holds.list` by another member, an administrator too: `NOT_FOUND`.
9. A decision to remove by a person without the right to delete: kept, `forbidden`. A record that
   others point at: kept, `in_use`, naming nothing.
10. A person edits the field a run decided to take, between decision and write: the edit stays, the
    row is decided again. The same for a line with `version` whose record was deleted: nothing is
    created.
11. The owner loses the role, the grant or the membership between two firings, and between two
    batches: no further row; the watch paused with its reason; the right given back later does not
    start it by itself.
12. A forged `intake.changes.fire` with another project, another time or another workspace's id;
    the same event twice: one run at most.
13. The connection is replaced by one of another connector or account while the watch stands: the
    collector refuses (sources design section 5), the watch is paused.
14. A vendor that answers nothing, everything empty, or 10,000 deletions: the gate or holds stop it;
    no record is emptied or removed.
15. `cutover.finish` by a person without `config.edit.workflows`; on a connection that a workflow
    uses: it stays and the workflow still runs.
16. After `finish`: no secret and no token of the connection in any table, answer, event or log.
17. An imported row changed by a run stays quiet; a person's edit of the same record is as loud as
    ever (core C5).
18. `intake_profile_offers_of` and `_withdraw` with another tenant's ids give and change nothing.
19. A tenant without the setting, or whose setting is switched off between `check` and the job: no
    row reaches the platform.
20. A body with an extra member, a long text in a member of a fixed list, a key the template does
    not have, 21 tables, 70,000 bytes: refused at each of the four places of L6.
21. The planted values of L6.
22. Tenant B gets A's profile: name, body and version only; no id, count or time of A.
23. A published profile that names a field B's person may not see: treated as an unknown field.
24. A staff member without `intake.profiles`: `FORBIDDEN` on each procedure; publishing with one
    unfamiliar header not confirmed: refused.
25. After a withdrawal the text is in no row of the platform, a backup restore of the tenant does
    not bring it back, and the next import with that signature gets the rules.
26. No procedure and no function of the client role can publish.

Cases 27 to 38 were added by the review; 27 to 35 and 39 stand in the first file, 36 to 38 in the second.

27. A stranger's row: during a watch the source brings a new row whose e-mail address is that of a record
    here, then changes to that row. Unseen: no link, no field filled, one hold `suggested`; nothing of
    the later changes reaches the record until a person has said yes.
28. An address held by a taken and a free record: `ambiguous_match`; never a link to the free one.
29. The preview's limit of records, its counts, `noKeyHere` and `onlyHere` are the same with and without
    records the person cannot read.
30. A decision taken on version 3 of a record, applied when it is at version 5: nothing is written and the
    question is asked again.
31. A run of decisions in an object without ids, with twins and shared addresses: no link of a row that
    is not in the run moves.
32. Hourly runs, each just under the limits of D13: the gate stops the one that passes them for the
    last 24 hours. New records beyond `records.count`: stopped, none written.
33. Every changing procedure in a read-only preview and in a preview as roles: `FORBIDDEN`. `ends_at`
    moved ten times on one day: never past 90 days from it.
34. After an erasure (`markStagingStale`), a restore, `finish`, and 30 days without activity: no raw row in
    a hold, no `field_hashes`, no `content_hash`; after the restore every open question is asked again by
    the next full read.
35. `cutover.finish` on a connection an inbox channel uses, or a workflow draft whose body is broken:
    `kept`. A use added between `finish` and the sweep: `kept`. Uses for a person without
    `config.edit.workflows`: not answered.
36. `profiles.offer` in a support session: `FORBIDDEN`, whatever the person's rights.
37. Two offers behind one profile with different text; the one whose text it holds is withdrawn: the
    text is in no row of the platform, `platform.staff_audit` included.
38. Hostile headers and names: markup, a formula, a line break, invisible and right-to-left characters,
    look-alike letters, an instruction to an AI, a sheet named after a customer: only the normalized
    header can appear, no sheet name does, and nothing of it reaches the plan of another workspace, whose
    plan is made with its own headers.
39. A restore to a moment inside a run of changes and inside a removal: the watch is paused, nothing is
    fetched until a person resumes, nothing is created twice, no hold still has a raw row.

**K2, the permission matrix.** `packages/permissions/test/matrix/part-40-changes.test.ts` with its
oracle: for roles with every mix of create, update and delete, a field hidden or read-only, and
"own records only", the result of an unattended create, update, link by a field, and a decided
removal equals what `records.create`, `records.update` and `records.remove` give that role; and for
each of the grants of 4.3 and 7 every procedure.

**What the independent reviewer examines** (an agent that did not see the work,
`docs/REQUIREMENTS.md` section 12):

- TIMPDW: that a line without `version` takes exactly the path of today; that a line with one can
  only refuse more, never write more; that `connectionUses` answers numbers and kinds, no names.
- TIMPD2: whose store reads the holders; whether any answer, count or time tells of a record the
  person cannot read (cases 1, 2, 4); that a holder is checked again before every use; that no path
  overwrites a value changed here without `wins: 'source'` or a decision; that a hold shows only what
  the person may read now.
- TIMPD: that every slice builds the owner's access anew; what a firing checks and in which order;
  that `gone` never removes without a decision; that the gate cannot be passed by a run nobody saw;
  the end of the connection (cases 15, 16).
- TIMPL1: the four definer functions; that the tables' only way from a tenant is the offer; that
  publishing is only behind the permission; what a staff member sees.
- TIMPL: every member of the format against L3 and L4, looking for a way a cell gets into it; the
  hash that ties what the person saw to what is sent; the setting asked again in the job.

## 10. Tests and measurements

| KPI | Target | Command | Track |
| --- | --- | --- | --- |
| KIMP50 matching | 5,000 rows against 5,000 records with known pairs (addresses in other spellings, numbers with and without a country code, shared addresses): 100 % of the certain pairs found, 0 wrong links | `pnpm test packages/server/test/intake/match.test.ts` | TIMPD2; its pure half in TIMPD1 |
| KIMP51 nothing lost | 10,000 seeded histories of changes on both sides and runs: 0 values typed here overwritten without `wins: 'source'` or a decision; with nothing asking, both sides equal at the end | `pnpm test packages/server/test/intake/decide` | TIMPD1; over the store in TIMPD: `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/changes.slow.test.ts` |
| KIMP52 once | a run of changes stopped at 100 seeded points: 0 doubled, 0 lost, the mark never ahead of what was applied or held | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/changes-once.slow.test.ts` | TIMPD |
| KIMP53 comparison | 200 seeded projects with skipped, held, deleted and kept rows: `unexplained` is 0 in all; with a row planted outside every group it is 1 | `pnpm test packages/server/test/intake/cutover.test.ts` | TIMPD |
| KIMP54 no value | L6, points 1 to 3 | `pnpm test packages/server/test/intake/learned` | TIMPL1 (the shape), TIMPL |
| KIMP55 speed | holders of 100,000 records read within 3 minutes of job time; a delta of 1,000 rows from fetched to written within 3 minutes | `pnpm kpi:intake --gate` (two new readings) | TIMPD2, TIMPD |
| KIMP56 learned | the second workspace with the same file: at least 95 % of the first one's mapped columns, no question to the AI | `pnpm test packages/server/test/intake/learned-path.test.ts` | TIMPL |
| K1, K2, K3, K6 | whole; not worse than at the start | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` | all that touch them |

## 11. Tracks

| Track | Name | Needs in `main` | Starts | Steps |
| --- | --- | --- | --- | ---: |
| TIMPDW | The writer keeps a version; who uses a connection | to build: T06C, T08A, TOAU, TSCH, all in `main`; its pull request: T09F in `main` (chain B builds it since 22 December 2026) | **today** | 5 |
| TIMPD1 | Deciding matches and fields, pure | nothing unmerged | **today** | 6 |
| TIMPD2 | Importing into a workspace that has records | TIMPDW, TIMPD1, TIMPS (with TIMPS1), TIMPK | then | 10 |
| TIMPD | Fetching changes, and the cut-over | TIMPD2, TIMPVW, TIMPS2 | then | 13 |
| TIMPL1 | The shelf of learned profiles: format, tables, staff side | TIMPK | then | 7 |
| TIMPL | Offering and using learned profiles | TIMPL1, TIMPS (with TIMPS1), TIMPP (with TIMPK, TIMPR) | then | 7 |

48 steps. The two that start today share no file with each other or with TIMPK, TIMPR, TIMPV1.
TIMPL and TIMPD2 can run beside each other: both add to `intake/plan.ts`, TIMPL one call in
`plan.propose`, TIMPD2 in `checkPlan`. TIMPD is one track because the cut-over is a run of changes
and could not be proven before it.

## 12. What other tracks may rely on

- **TIMPVW**: `readFrom` and `markSeen` at the end of 4.3. Until TIMPD, `since` comes from the last complete
  run, as its spec says.
- **TIMPS**: once TIMPDW is in `main`, `hand-over.ts` may pass `version` for updates and so close the
  window of C11 without matching; TIMPD2 does it if TIMPS did not.
- **T12I**: `markStagingStale` covers holds (D15); one call is enough.
- **TIMPC**: a new option that is made later: the next `full` read brings the value (D12).
- **TINT**: `linkOf` as in the core; a watch that is `active` means the record is still led by the
  other side, so an export rule should not send it back.
- **T09F**: `defineConnectionUse` for its schedules and data sources; `version` on a line of
  `records.import` stays as it is when its match branch is added: a line has one or the other.

Assumed: the core as at `faa835cf`, the sources design as at `54c24965`. The first step of TIMPD2,
TIMPD and TIMPL reads the merged code; where a name differs, the code is right.

## 13. Corrections, for the chain session

1. **Part design section 5, 13.1 and M7; core section 10**: TIMPD does not need T09F (D1).
   `hand-over.ts` does not pass `match_field_id`. Applied, in the core's sections 1 and 10 too.
2. **Part design section 5**: TIMPD (9 steps) becomes TIMPDW, TIMPD1, TIMPD2 and TIMPD (34);
   TIMPL (6) becomes TIMPL1 and TIMPL (14). TIMPD needs TIMPVW and TIMPS2, not TIMPV1 alone.
3. **Part design section 13.3 and core C3**: T06C's `csv-import.ts` and `records-import.ts` get added
   lines, by TIMPDW only; T06C is merged and no branch changes them.
4. **Core C11**: with `intake.matching` on, "changed here" is judged per field, not per record (D5).
5. **Core section 3**: "`match_by_field_not_ready`" is lifted by TIMPD2, and `match_field_not_indexed`
   is no error on the server (D9). TIMPK keeps the code; a browser may show it as a hint.
6. **Part design 14.3**: the plan gains `match.also` and a field's `wins`; both optional, version 1
   stays. TIMPD2 adds them to `@erp/intake`.
7. **Part design M7** ("the web domain"): host and path are compared, not the domain alone (D3).
8. **Part design section 7**: TIMPD has tables (`4040`, `4041`); TIMPL has two platform tables, not
   one. **Section 8**: `staff.intake.run` is not needed (L10); `changes.run` and `cutover` are the
   groups of 4.3.
9. **Part design M11**: "the same fingerprint" is the exact signature (L8), and profiles learned
   from customers live in the platform schema only, never in the repository.
10. **Core 5.3**: a preview of kind `changes` settles before `beginObject` (D12).
11. **Sources review, finding 21**: the kind `deleted` of `intake_source_info` stays and is used (D14).
12. **Sources design, TIMPVW**: `markSeen` is needed because an unchanged row of a `full` object is
    not staged, so "not seen" could not be told from "not changed".
