# Design of part 7: inbox, notifications, comments (F3) and formulas, computed fields, validation (F4)

Part 7 of `docs/plan/BUILD_ORDER.md`. Work groups F3 and F4 of `docs/plan/ROADMAP.md`.
Decision records: 017 (formula language), 020 (email and notifications), 016 (jobs).
Requirement ids are `Q7.<n>`; they are listed in the four specs. Migration block: `0700` to `0799`.

| Track | Holds | Needs | Steps | Migrations (tenant) | Spec |
| --- | --- | --- | --- | --- | --- |
| T07A | Notifications, inbox, email and push channels, preferences, people lookup | T02A | 17 | `0700` to `0702` | `autobuild/archive/T07A/SPEC.md` |
| T07B | The formula language as a package, and its adapter to records | none | 14 | none | `autobuild/archive/T07B/SPEC.md` |
| T07C | Comments, mentions, the timeline block | T07A, T03 | 11 | `0720`, `0721` | `autobuild/archive/T07C/SPEC.md` |
| T07D | Computed fields, defaults, show-when, validation rules, number patterns, formula editor, recalculation | T07B, T02A, T02B, T03, T04 | 22 | `0740` to `0742` | `autobuild/archive/T07D/SPEC.md` |

No platform migration and no online step in this part. Numbers `0703` to `0719`, `0722` to
`0739` and `0743` to `0799` stay free for repairs inside the same track.

Words used below. A *notification* is one row for one user that says something happened. The
*inbox* is the page that lists a user's notifications; the *bell* is the header button with the
unread count. A *channel* is a way a notification reaches the user: inbox, email, push. *Push*
is the standard Web Push of browsers: a message sent to the installed app while it is closed.
A *formula* is a text such as `price * quantity`. A *plan* is a formula after parsing and type
checking: a JSON tree plus its result type and the list of things it reads. A *computed field*
is a field whose value comes from a formula. A *rule* is a formula that must be true for a
record to be saved. A *rollup* is a formula over the records that point at a record, such as
`SUM(invoice_line.amount)`.

## 1. What this part delivers, and what stays out

Delivered:

- T07A: a notification row per user, created by one server function, `notify()`. The bell and
  the inbox page. Email for a notification, at once or as a daily digest. Push to the installed
  app. Preferences per user and per kind of event, inside defaults a workspace administrator
  sets. A lookup of the people of the workspace that every member may use, and with it a real
  picker and real names for `user` fields (today a raw id).
- T07B: `@erp/formula`: parser, printer, type checker, interpreter with limits, function
  library, translation of the simple subset to the JSON condition format, and
  `@erp/records/formula`, which connects formulas to record types and the record store.
- T07C: comments on a record with replies and @mentions; the block `timeline` that shows
  comments, field changes (part 3's history) and other entries about a record in one list.
- T07D: computed fields (stored at save, computed on read, or stored by a job for values from
  other records), default values, show-when conditions for fields, validation rules, number
  patterns per year, month or entity, the formula editor in the builder, and recalculation of
  existing records as a job with a state per field.

Out of this part:

- Live delivery to the bell. The bell uses the 30-second poll of `me.get`. T06A's change feed
  may replace the poll; that is T06A's.
- Email from the tenant's own domain, bounce handling, `email_message` rows (F15, part 9).
  Emails go out through today's `sendEmail`.
- SMS, chat tools, mobile app stores. Push with a message body (2.6).
- Workflow and approval notifications (part 8 calls `notify()` with its own kinds).
- Classification tags (F10). Until they exist a computed value is hidden exactly when one of its
  inputs is hidden (2.14).
- User-defined functions, a version 2 of the JSON condition format (2.9), formulas in block
  `visibleWhen` with a record in scope, gap-free numbers (L2), reading formulas from an import.
- Mutation testing of the formula package (decision 026: a target, not built).

## 2. Design decisions

Each entry: the fork, the choice, the reason, the rejected option.

### Tracks

**2.1 Four tracks.** The formula language is a pure package: it reads no table and touches no
existing source file except three one-line edits (section 10.6). It can be built today, beside
T02A. Part 8 needs only the language and its record adapter (conditions, values of steps), and
`notify()` with the inbox. So T08 needs T07A and T07B, both short chains: T07A waits for T02A
only, T07B for nothing. Comments (T07C) and computed fields (T07D) need part 3 and are needed by
parts 10 and 15, not by part 8. Rejected: two tracks as planned. T08 would then wait for T02B,
T03 and T04 through F4, and for nothing it uses.

**2.2 T03 and T04.** T07A does not need T03 and must only not collide with it (shared files in
section 10.6). T07B needs neither. T07C truly needs T03: the timeline shows field changes from
`record_versions` through `useRecordHistory`, and a second copy of changes would break the rule
that record data has one home. T07D truly needs T03 (the order of steps inside `create` and
`update`, the merge of stale saves, `autoNumber` and `record_counters`, the code
`invalid_setting`) and T04 (it adds members to the field and record type bodies of format 2 and
forms to the rewritten builder). T04 is already running, T03 is prepared, and T07D waits for
T02B in any case.

### Notifications (T07A)

**2.3 One function creates notifications.** `notify(tx, input)` in
`packages/server/src/notifications/notify.ts` is the only code that inserts into
`tenant.notifications`. It runs inside the caller's `commitChange` (stage `apply`), so the
notification exists exactly when the change exists. A check `notify-only` (section 9) fails on
any other insert. Rejected: an outbox handler that turns events into notifications. The event
payload holds identifiers only, so every kind would have to load its recipients again, and a
notification could appear for a change that the reader no longer sees in the same state.

**2.4 A notification stores identifiers, never record data.** The row holds the kind, the actor,
`type_id`, `record_id` and a small `subject` (identifiers and counts). Title and body are built
when the notification is read or emailed, from catalog text and the record's label, through the
record store of the reader. A record the reader may not read gives a neutral title and no link.
A kind may carry author text (`text`, a language map with the placeholders `{record}`, `{actor}`,
`{count}`); part 8 uses it for its notify step. Reason: the `CLAUDE.md` rule on copies of record
data, and decision 020 ("rendered under that recipient's permissions"). Rejected: storing the
finished title. It would freeze data the reader may lose the right to see.

**2.5 Kinds are code; preferences are rows.** A kind is registered with
`defineNotificationKind` (section 4.1). The effective setting for a user and a kind is the first
of: the tenant default if it is locked; the user's row; the tenant default; the kind's built-in
default. Channels: `inbox` (boolean), `email` (`off`, `instant`, `digest`), `push` (boolean).
If all three are off no row is written. Rejected: preferences per record type or per record
(part 8 can filter in its workflow conditions).

**2.6 Push carries no content.** Decision 020 allows only a short neutral text in a push. The
design goes one step further: the push message has no body at all. The service worker shows a
text that the app stored on the device when the user switched push on ("You have new
notifications", in the user's language), with tag `inbox` so several pushes show as one. A click
opens `/inbox`. Reason: a message without a body needs no payload encryption (RFC 8291), only the
signed header of RFC 8292 (VAPID: a signed token that names the sender), which is about 60 lines
on `node:crypto`. The usual library `web-push` is, as far as known, under MPL-2.0, which
`CLAUDE.md` allows for development tools only. Rejected: an encrypted payload with the title.
More code, a licence problem or 200 lines of own cryptography, and nothing the neutral text needs.

**2.7 One VAPID key pair for the platform.** `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
`VAPID_SUBJECT` in the environment (new entries of `packages/server/src/keys.ts` if that file
exists when the step starts, otherwise read where `RESEND_API_KEY` is read). A subscription is
tied to the browser and the address, not to the key holder, so one pair serves every tenant
host. Without the variables push is off: `notifications.prefsGet` answers `push.enabled: false`
and the settings page hides the button. Rejected: a pair per tenant (key storage and rotation
per tenant for no gain).

**2.8 Push goes only to known push services.** `push.subscribe` stores an endpoint only when it
is `https:` and its host matches `PUSH_HOSTS` in `packages/server/src/adapters/push.ts`:
`fcm.googleapis.com`, `updates.push.services.mozilla.com`, `*.push.apple.com`,
`*.notify.windows.com`. Otherwise a member could make the server call any address. Part 8's gate
for outgoing calls takes this list over. The list is written from memory: the step checks the
vendors' documentation if it can be reached, otherwise keeps the list and adds the line to
`docs/HUMAN_TODO.md` (section 8).

**2.9 The unread count rides on `me.get`.** `me.get` gains the optional output member
`inbox?: { unread: number }` (counted up to 100) when the tenant has `notifications.inbox`. The
shell already polls `me.get` every 30 seconds. Rejected: a second polled procedure (twice the
requests of every open tab).

**2.10 A people lookup for every member.** Mentions, the `user` field and part 8's pickers need
names. `members.*` needs the grant `manageMembers` and returns emails. New procedure
`people.list` (feature `core`) returns `id` and `name` only, of active members of this tenant,
read from the sign-in library's member list through `listTenantMembers(tenantId)` and cached per
tenant for 30 seconds in the server process. No email, no role. Rejected: a tenant table that
copies members (a second source of who belongs to the workspace).

**2.11 Email is sent by a job, in three moves.** `notifications.deliver` reads and claims the
notification in one transaction (`email_state` `queued` to `sending`), sends outside any
transaction, and records the result in a second one. A crash between the two leaves `sending`;
the next attempt sends again after 10 minutes. So an email can arrive twice after a crash and
never goes missing. The digest is a schedule that runs hourly per tenant and sends one email to
each user whose hour has come.

### The formula language (T07B)

**2.12 A new package, split by entry.** `packages/formula` (`@erp/formula`) imports no workspace
package. Only the entry `@erp/formula/parse` imports Chevrotain. The browser evaluates plans
with `@erp/formula/eval` and never needs the parser, except in the builder's editor, which loads
`/parse` lazily. Reason: the parser library is large and K6 measures the shell. `@erp/records`
imports `@erp/formula`; `@erp/config` does not.

**2.13 The configuration stores the text only; plans are derived.** Decision 017 says "stored as
text and as the parsed tree". The built design keeps the text in the configuration and derives
the plan on the server, cached per set of formulas (section 4.6). Reason: a tree accepted from a
client would have to be checked against a fresh parse anyway, and the cache gives the same
speed. The browser receives plans from the server (`formulas.plans`), never text to parse. A
plan is data: the interpreter walks it; nothing is ever turned into code. Rejected: storing the
tree in the object body (a second truth, and a larger frozen change to configuration.md §2.3).

**2.14 The JSON condition format stays at version 1.** The frozen cases pin `"v": 2` as
`unsupported_version` and any new operator as `invalid_shape`. This part changes neither. A
formula is a different thing from a condition: it has its own text, plan and interpreter. Where
SQL is needed there are two ways, and both use what exists. A stored computed value is an
ordinary value under its field id, so filters, sorting, totals and the record index reach it
through `fieldSql`. A boolean formula of the simple subset is translated to a version 1
condition by `toExpr` and compiled by `compileExpr`. Rejected: a version 2 of the condition
format with arithmetic and functions in SQL. It doubles every evaluator (browser, SQL), changes
`expr-cases.json` and §4, and gives nothing that stored values do not give.

**2.15 Exact decimals, with the library `big.js`.** Numbers inside an evaluation are exact
decimals, the same code in browser and server. `big.js` is small and, as far as known, MIT. The
step that adds it reads the licence file of the installed package and pins the exact version in
the catalog and `tools/checks/pins.mjs`; if the licence is not on the allowed list, it uses
`decimal.js-light` under the same check, and if neither passes it writes the four operations and
rounding on `BigInt` in `packages/formula/src/decimal.ts`. A `number` field is stored as a JSON
number as before (records.md §2.2 is unchanged): the result is rounded to 15 significant digits
when it is stored. Money stays whole minor units.

**2.16 Empty values follow the condition format.** A comparison with an empty operand is false,
as in records.md §4 (the step reads §4.4 and copies its table into the tests). Arithmetic with
an empty operand gives empty. `&` treats empty as empty text. `SUM`, `MIN`, `MAX`, `AVG` skip
empty values. Reason: `toExpr` must mean the same as the formula, and the generated test
"SQL equals evaluator" proves it. Rejected: three-valued logic (`NOT` over an empty comparison
would differ from the condition format).

**2.17 Limits are counted, with a clock as second line.** Text at most 4,000 characters; at most
500 nodes; nesting depth 32; relation depth 2; at most 10,000 evaluation steps per evaluation
(one step per node visited or list element); lists at most 200 elements; a text result at most
10,000 characters; a deadline (50 ms on the server, 20 ms in the browser) checked every 256
steps. Counting is the same in browser and server, so a formula that passes in one passes in the
other; the clock only catches what counting missed. A formula over a limit fails at save with a
code, or at evaluation with `limit_steps` or `limit_time`.

**2.18 Evaluation never waits.** The interpreter is synchronous. A plan lists what it needs
from other records (`needs`). The record adapter loads those in batches before it evaluates.
Reason: one interpreter for browser and server, and a list of 50 rows costs a fixed number of
queries, not one per row.

**2.19 Names in a formula.** Fields are written by their `key` (which never changes). System
fields are `id`, `owner`, `created_at`, `created_by`, `updated_at`, `updated_by`. A relation is
followed with a dot: `customer.country`. The records that point at this record are written as
the key of their record type (`invoice_line`), or `<type key>_by_<field key>` when that type has
more than one reference to this type. A choice value is written as text and matched against the
option ids and labels of the field in any language at check time; the plan holds the option id.
Renaming a label that a formula names makes the next publish fail with `unknown_option` at that
formula, which tells the administrator what to fix. Rejected: option ids in the text (unreadable).

### Computed fields and rules (T07D)

**2.20 A computed field is a field with `computed`, not a new field type.** Its `type` is the
result type and must be one of `text`, `number`, `money`, `boolean`, `date`, `dateTime`. So the
"fourteen types" clause (sixteen after T03) and `fieldSql` do not change, and every block shows
the value with the widget of its type. Rejected: a field type `formula` (changes records.md
§2.1, §5 and every place that switches on the type).

**2.21 Three modes, derived, not chosen.** Decision 017's table, as built:

| Mode | When | Where the value lives | Filter, sort, totals, index |
| --- | --- | --- | --- |
| `save` | reads only fields of its own record, nothing volatile | in the record, under the field id, written by the store inside every create and update | yes |
| `read` | reads something volatile (`NOW()`, `TODAY()`, `CURRENT_USER()`) or other records | nowhere; computed when read, under the reader's permissions, with a `partial` mark | no: the field does not exist for them (`unknown_field`) |
| `job` | reads other records, nothing volatile, and the author set `stored: true` | in the record, written by a job as the system | yes |

`stored: true` on a formula that reads only its own record, or on a volatile one, is refused
(`invalid_setting`). A `save` field may read `save` and `job` fields; reading a `read` field
makes it `read`.

**2.22 Publish stays immediate; a state per field says when SQL may use it.** Part 2 holds no
publish back. A new or changed formula of mode `save` or `job` makes existing rows stale. The
row `tenant.computed_fields` for the field is `filling` until job `formula.recalc` has passed
every record. Meanwhile: saves compute with the new formula; reads of a `save` field compute the
value from the row they just read (exact, a few microseconds per row) and show it; a filter,
sort, grouping or total on the field is refused with `field_not_ready`, which the list shows as
"being calculated" and retries. A `job` field shows its old value with a mark until done. When
the job ends the state is `ready`. Reason: nobody ever sees a list filtered on half old, half
new values, and nobody waits to see new values. Rejected: holding the whole publish (every
caller of publish needs a pending state, part 2 section 2.16); a shadow value per record that is
swapped at the end (a second pass over every row, and two values to keep right in every save).
`BUILD_ORDER.md`'s sentence about part 7 gets a more exact wording (section 11).

**2.23 Recalculation is not an edit.** The job writes changed values without raising `version`,
without touching `updated_at`, without a `record_versions` row and without `record.updated`
events (a million workflow runs for one formula change would be wrong). Each slice of at most
500 records is one `commitChange` with one audit row `formula.recalculated` and one event. It
keeps the record index and the search index right by calling the store's own maintenance
functions for each changed row.

**2.24 Rules run on the server as the system.** A rule must hold whoever saves, so its inputs
are read without the saver's field rules. The refusal carries only the rule id; the client shows
the rule's message from the configuration. The form also checks rules in the browser when the
user can see every input, to show the message before saving. An evaluation error inside a rule
refuses the save with `rule_error`: a rule never passes by failing.

**2.25 Hidden is inherited at one point.** `effectivePolicy(policy, schema)` in
`@erp/records/model` adds to each role's hidden fields every computed field that reads a hidden
field, directly or through another computed field or through a relation whose target field is
hidden or whose target type the role may not read. `createRecordStore` applies it to the policy
it is given, so every read, filter, export, search and history sees the same result. A `job`
value is computed as the system; the author confirms in the builder that everyone who sees the
field may see the result; row conditions on the source records are not inherited (decision 017).
Every computed field is read-only for everyone: a sent value is dropped, like `autoNumber`.
A field whose default reads a hidden field is hidden with it (review of 24 December 2026, F2a): a
new record starts with a copy. A default, a show-when condition or a rule over a field hidden from
the person who publishes it is refused at publish and rollback, as `formulas.check` refuses it in
the editor (F2a, F2b); so is a write that takes away the formula that keeps a field hidden from them.

**2.26 `currency_mix` refuses the save; other value errors give an empty value.** Decision 017:
mixing currencies is an error at save. Division by zero and a bad date give an empty value and
the form shows a small mark, as a spreadsheet does. A computed money field must be rounded by
construction: the checker accepts a money result only when it is built from money fields with
`+`, `-`, `IF`, `IFBLANK`, `MIN`, `MAX`, `SUM`, or sits inside `ROUND`, `ROUNDUP`, `ROUNDDOWN`
(`money_needs_round` otherwise). So "ROUND is the only place digits drop" holds and no save
fails on a third decimal.

**2.27 Number patterns extend `autoNumber`.** T03 gives `autoNumber: { prefix?, digits? }` with
one counter per field. This part adds `pattern`, `dateFieldId`, `perFieldId` and a counter per
field and scope in a new table (the primary key of `record_counters` cannot be widened by an
additive migration). Rejected: a formula as pattern (a counter is state, formulas are pure).

**2.28 The editor is a text area with suggestions.** No editor library. The field is a
`textarea` with the combobox pattern T00 uses for the search box: a list of fields and functions
that match the word at the cursor, the signature of the function under the cursor, and the first
error with its position. Checking runs on the server against the draft (`formulas.check`),
debounced 300 ms. Rejected: CodeMirror (a large dependency for one input; nothing here needs it).

## 3. Data

All tables are in schema `tenant`, start their primary key with `tenant_id`, call
`select tenant_fn.protect('<table>')` and keep the default grants of that function unless a line
says otherwise. Each table gets a Drizzle description under `packages/db/src/schema/`, a row
factory in `packages/db/test/tenant-rows.ts` and a line in
`packages/db/test/client-role.extras.json` (the recipe "new tenant table" of `docs/HOWTO.md`).
Ids come from `newId()`. Times are `timestamptz` in UTC. Existing tenants get empty tables;
nothing is converted; every feature key starts off.

### 3.1 T07A

**`0700_notifications.sql`**: table `tenant.notifications`.

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | |
| `id` | `uuid not null` | |
| `user_id` | `uuid not null` | the recipient |
| `kind` | `text not null` | a registered kind key, at most 60 characters |
| `created_at` | `timestamptz not null default now()` | |
| `actor_user_id` | `uuid` | who caused it; null for the system |
| `type_id` | `uuid` | record type, when about a record |
| `record_id` | `uuid` | |
| `subject` | `jsonb not null default '{}'` | identifiers and counts only; at most 2,000 bytes (check on `octet_length(subject::text)`) |
| `text` | `jsonb` | `{ title: LocalizedText, body?: LocalizedText }` for kinds with author text; null otherwise |
| `dedupe_key` | `text` | at most 200 characters |
| `read_at` | `timestamptz` | |
| `archived_at` | `timestamptz` | |
| `inbox` | `boolean not null default true` | false: delivered by email or push only, not listed |
| `email_state` | `text not null default 'none'` | check in `('none','queued','sending','sent','digest','skipped','failed')` |
| `push_state` | `text not null default 'none'` | check in `('none','queued','sent','skipped','failed')` |
| `email_at` | `timestamptz` | last change of `email_state` |

Primary key `(tenant_id, id)`. Indexes: `notifications_inbox_idx on (tenant_id, user_id, created_at desc, id) where archived_at is null and inbox`;
`notifications_unread_idx on (tenant_id, user_id) where read_at is null and archived_at is null and inbox`;
unique `notifications_dedupe_idx on (tenant_id, user_id, dedupe_key) where dedupe_key is not null`;
`notifications_digest_idx on (tenant_id, user_id) where email_state = 'digest'`;
`notifications_age_idx on (tenant_id, created_at)`.

**`0701_notification_settings.sql`**: three tables.

- `tenant.notification_prefs`: `tenant_id`, `user_id uuid not null`, `kind text not null`,
  `inbox boolean`, `email text` (check in `('off','instant','digest')`), `push boolean`,
  `updated_at timestamptz not null default now()`. Null in a channel column means "not set".
  Primary key `(tenant_id, user_id, kind)`.
- `tenant.notification_defaults`: `tenant_id`, `kind text not null`, `inbox boolean`,
  `email text` (same check), `push boolean`, `locked boolean not null default false`,
  `updated_at`, `updated_by uuid`. Primary key `(tenant_id, kind)`.
- `tenant.notification_users`: `tenant_id`, `user_id uuid not null`,
  `digest_hour smallint not null default 7` (check 0 to 23), `time_zone text not null default 'UTC'`,
  `locale text` (the language the user last used, for emails and digests),
  `last_digest_on date`. Primary key `(tenant_id, user_id)`.

**`0702_push_subscriptions.sql`**: `tenant.push_subscriptions`: `tenant_id`, `id uuid not null`,
`user_id uuid not null`, `endpoint text not null` (at most 2,000 characters),
`endpoint_hash text not null` (sha256 hex of `endpoint`), `created_at`, `last_ok_at timestamptz`,
`failures int not null default 0`, `user_agent text` (at most 300 characters). Primary key
`(tenant_id, id)`. Unique `(tenant_id, endpoint_hash)`. Index `(tenant_id, user_id)`. The
browser's encryption keys (`p256dh`, `auth`) are not stored: a push without body does not use
them (2.6).

### 3.2 T07C

**`0720_comments.sql`**: `tenant.comments`: `tenant_id`, `id uuid not null`, `type_id uuid not null`,
`record_id uuid not null`, `parent_id uuid` (a comment of the same record with no parent of its
own: one level of replies), `author_id uuid not null`, `body text not null` (check
`char_length(body) <= 10000`), `mentions uuid[] not null default '{}'` (at most 20),
`created_at timestamptz not null default now()`, `edited_at timestamptz`, `deleted_at timestamptz`.
Primary key `(tenant_id, id)`. Index `comments_record_idx on (tenant_id, type_id, record_id, created_at desc, id)`.
Deleting a comment sets `deleted_at`, empties `body` and `mentions`.

**`0721_activity.sql`**: `tenant.activity`: `tenant_id`, `id uuid not null`, `type_id uuid not null`,
`record_id uuid not null`, `kind text not null` (at most 60), `actor_user_id uuid`,
`at timestamptz not null default now()`, `data jsonb not null default '{}'` (identifiers and
counts only; check `octet_length(data::text) <= 2000`). Primary key `(tenant_id, id)`. Index
`activity_record_idx on (tenant_id, type_id, record_id, at desc, id)`. Append-only for the
client role: `revoke all on tenant.activity from erp_client, erp_admin; grant select, insert on tenant.activity to erp_client, erp_admin;`
(the pattern of `config_versions`). This part writes no entry itself: the table and `logActivity`
exist so that parts 8 and 10 put their entries (a workflow ran, an approval was decided, a call
was logged) into the same timeline (section 10.3).

A comment body is the user's text about a record, keyed by tenant, type and record id. It is
returned only after `store.get(typeId, recordId)` answered for the reader (section 5).

### 3.3 T07D

**`0740_computed_fields.sql`**: `tenant.computed_fields`: `tenant_id`, `field_id uuid not null`,
`type_id uuid not null`, `formula_hash text not null` (sha256 hex of mode, a colon, and the
formula text), `state text not null` (check in `('filling','ready','failed')`),
`cursor uuid` (the last record id done; rows are passed in `id` order), `done bigint not null default 0`,
`total bigint`, `error text`, `started_at timestamptz not null default now()`,
`finished_at timestamptz`. Primary key `(tenant_id, field_id)`. A field is ready when its row
has the hash of the current formula and state `ready`.

**`0741_formula_links.sql`**: `tenant.formula_links`: `tenant_id`, `field_id uuid not null` (a
`job` field with a rollup), `source_record_id uuid not null`, `target_record_id uuid not null`.
Primary key `(tenant_id, field_id, source_record_id)`. Index `(tenant_id, field_id, target_record_id)`.
It remembers which record each source row last counted for, so that moving a line from invoice
A to invoice B recomputes both.

**`0742_record_counter_scopes.sql`**: `tenant.record_counter_scopes`: `tenant_id`,
`field_id uuid not null`, `scope text not null` (at most 120 characters), `type_id uuid not null`,
`next_value bigint not null default 1` (check `>= 1`). Primary key `(tenant_id, field_id, scope)`.

T07B has no table.

## 4. Server, API, client

Every new procedure is added to `packages/api-contract/src/contract/<group>.ts` (new files
`notifications.ts`, `push.ts`, `people.ts`, `comments.ts`, `formulas.ts`; one line each in
`contract/index.ts`), has its handler in `packages/server/src/procedures/<group>.ts` (one line
each in `procedures/index.ts`) and its inputs in `packages/server/test/isolation-inputs/<group>.ts`.
Scope `tenant`. If `ProcedureMeta` has the member `effect` when the step starts (T01A merged),
each procedure sets it as listed; if not, the step leaves it out and the last hardening step of
the track sets it once the member exists on its branch after merging `main`.

Feature keys, all added to `FEATURES` in `packages/config/src/features.ts`, all off:

| Key | Track | Covers |
| --- | --- | --- |
| `notifications.inbox` | T07A | bell, inbox, preferences, `notify()` for a tenant |
| `notifications.email` | T07A | the email channel |
| `notifications.push` | T07A | the push channel |
| `records.comments` | T07C | comments, mentions, block `timeline` |
| `records.formulas` | T07D | editing computed fields, defaults, show-when, rules, number patterns; `formulas.*`, `records.computed` |

`notify()` for a tenant without `notifications.inbox` writes nothing and returns `{ created: 0 }`.
A channel whose feature is off counts as off. Evaluation of formulas that are already in a
published configuration never depends on `records.formulas`: only editing does (a draft
operation that adds or changes one of the members of 4.6 without the feature is refused with
issue `feature_off`).

### 4.1 T07A server

Files under `packages/server/src/notifications/`:

- `kinds.ts`:
  `defineNotificationKind({ key, feature, defaults: { inbox: boolean, email: 'off' | 'instant' | 'digest', push: boolean }, titleKey, bodyKey?, authorText?: boolean, link?: (n) => string | null })`,
  `notificationKinds()`, `getKind(key)`. `titleKey` and `bodyKey` are catalog keys of the new
  namespace `notifications` (`packages/i18n/locales/<lang>/notifications.json`). Kinds of this
  track: `system.test` (the "send me a test" button; defaults inbox on, email `instant`, push on).
  T07C adds `comment.mention`, `comment.reply`, `comment.on_owned`.
- `prefs.ts`: `effectiveChannels(tx, userIds, kind): Promise<Map<userId, Channels>>` (rule 2.5),
  `readPrefs`, `writePrefs`, `readDefaults`, `writeDefaults`.
- `notify.ts`:

  ```ts
  notify(tx: TenantWriteTx, n: {
    kind: string; userIds: string[];            // at most 200, duplicates removed
    actorUserId?: string | null;                // the actor is never notified
    typeId?: string; recordId?: string;
    subject?: Json; text?: { title: LocalizedText; body?: LocalizedText };
    dedupeKey?: string;                         // a second call with the same key is a no-op per user
  }): Promise<{ created: number; ids: string[] }>
  archiveNotifications(tx, q: { kind: string; dedupeKey: string; userIds?: string[] }): Promise<number>
  commitNotify(db: TenantDb, actor: Actor, n): Promise<{ created: number }>   // its own commitChange
  ```

  `notify` sets `email_state` to `queued`, `digest` or `none` and `push_state` to `queued` or
  `none`, and when one is `queued` calls `enqueueJob(tx, notificationsDeliver, { notificationId })`.
  `commitNotify` is for callers with no change of their own: audit action `notification.created`,
  object kind `notification`, detail `{ kind, count }`, event `notification.created` `{ kind, count }`.
- `recipient.ts`: `recipientAccess(db, tenantId, userId): Promise<{ store: RecordStore; locale: string; email: string; name: string } | null>`.
  It builds the store exactly as a request of that user would (the same `loadAccess` path of
  `packages/server/src/context.ts`, called, not copied) and returns null for someone who is no
  longer a member.
- `render.ts`: `renderNotification(row, store, locale, names): { title, body, hasRecord }`:
  catalog text or author text, `{record}` from `store.labels(typeId, [recordId])`, `{actor}` from
  the people lookup, `{count}` from `subject.count`. Without a readable record: the kind's
  `titleKey` with suffix `.noRecord`.
- `people.ts`: `listPeople(tenantId, { query?, ids?, limit })` over `listTenantMembers`, cached
  30 s per tenant; `isMember(tenantId, userId)`.
- `packages/server/src/adapters/push.ts`: `PUSH_HOSTS`, `pushAllowed(endpoint)`,
  `vapidHeader(endpoint, now)` (an ES256 token with `aud` = origin of the endpoint, `exp` = now +
  12 h, `sub` = `VAPID_SUBJECT`; header `Authorization: vapid t=<token>, k=<public key>`),
  `sendPush(endpoint): Promise<'sent' | 'gone' | 'failed'>` (a `POST` with no body, header
  `TTL: 86400`; status 201 or 200 is `sent`, 404 or 410 is `gone`). With `FAKE_PUSH_DIR` set
  (default `.tmp/push` in tests) it writes a JSON file per push, and `readFakePushes(endpoint)`
  reads them, like the fake inbox. The header names and status codes are from memory: the step
  checks RFC 8030 and RFC 8292 if reachable.
- Emails: `packages/server/src/emails/notification.tsx` and `digest.tsx` with texts in
  `emails/locales`. The link is `https://<tenant host>/inbox?n=<id>` (host from `tenantDomain()`
  if T01A's helper exists, otherwise as `invitation.tsx` builds its link). The footer links to
  `/settings/notifications`.

Jobs (one file each under `packages/server/src/jobs/`, listed in `registerServerJobs()`):

| Job | Queue | Started by | Does |
| --- | --- | --- | --- |
| `notifications.deliver` | `interactive` | `notify()` | 2.11; push to every subscription of the user (a `gone` answer deletes the row, `failed` adds to `failures`); skips with `skipped` when the user is no longer a member, the channel's feature is off, or `RESEND_API_KEY` is absent and no fake inbox is set |
| `notifications.digest` | `interactive` | `defineSchedule({ name: 'notifications.digest', everySeconds: 3600 })` | for each user with rows in `email_state = 'digest'` whose local hour is `digest_hour` and whose `last_digest_on` is before today: one email with at most 50 items and "and n more"; sets the rows to `sent`. 50 users per run, then `again` |
| `notifications.cleanup` | `bulk` | `defineSchedule({ name: 'notifications.cleanup', everySeconds: 86400 })` | deletes notifications older than 180 days and those of people who are no longer members, 1,000 rows per slice; deletes push subscriptions with `failures >= 10` |

Procedures:

| Procedure | Feature, grant, effect | Input | Output |
| --- | --- | --- | --- |
| `notifications.list` | `notifications.inbox`, read | `{ filter?: 'all' \| 'unread', cursor?, limit? (1 to 50, default 25) }` | `{ items: NotificationItem[], nextCursor: string \| null, unread: number }` |
| `notifications.markRead` | `notifications.inbox`, change | `{ ids?: string[] (at most 100), all?: boolean, read: boolean }` | `{ changed: number }` |
| `notifications.archive` | `notifications.inbox`, change | `{ ids: string[] (at most 100) }` | `{ changed: number }` |
| `notifications.prefsGet` | `notifications.inbox`, read | none | `{ kinds: { key, label, inbox, email, push, locked }[], digestHour, timeZone, emailEnabled, push: { enabled, publicKey: string \| null } }` |
| `notifications.prefsSet` | `notifications.inbox`, change | `{ kinds?: { key, inbox?, email?, push? }[], digestHour?, timeZone?, locale? }` | `{ ok: true }` |
| `notifications.defaultsGet` | `notifications.inbox`, grant `customize`, read | none | `{ kinds: { key, label, inbox, email, push, locked }[] }` |
| `notifications.defaultsSet` | `notifications.inbox`, grant `customize`, change | `{ kinds: { key, inbox?, email?, push?, locked? }[] }` | `{ ok: true }` |
| `notifications.test` | `notifications.inbox`, change | none | `{ ok: true }` (creates a `system.test` notification for the caller) |
| `push.subscribe` | `notifications.push`, change | `{ endpoint: string, userAgent?: string }` | `{ ok: true }`; `VALIDATION` code `push_host` for a host outside `PUSH_HOSTS` |
| `push.unsubscribe` | `notifications.push`, change | `{ endpoint: string }` | `{ ok: true }` |
| `people.list` | `core`, read | `{ query?: string (at most 80), ids?: string[] (at most 100), limit? (1 to 20, default 10) }` | `{ people: { id, name }[] }` |

`NotificationItem = { id, kind, createdAt, readAt: string | null, actor: { id, name } | null, title: string, body: string | null, typeId: string | null, recordId: string | null, link: string | null }`.
`typeId` and `recordId` are null when the record is not readable. `link` is the kind's `link`
result, or null; the client builds a record link itself (4.2). Every statement filters on
`user_id = <the caller>`; an id of another user changes and returns nothing. A subscribe with an
endpoint that another user of the tenant registered moves the row to the caller (one device, one
user). Changes run through `commitChange` with audit actions `notification.read`,
`notification.archived`, `notification.prefs_set`, `notification.defaults_set`,
`push.subscribed`, `push.unsubscribed` and an event of the same name with identifiers only.
`me.get` gains `inbox?: { unread: number }` (2.9).

### 4.2 T07A client

- `packages/blocks/src/hooks.ts`: `BlockRuntime` gains the optional member
  `people?: { usePeople(query: string): PeopleState; useNames(ids: string[]): Record<string, string> }`
  and the exported wrappers `usePeople`, `usePeopleNames` (empty results without the member).
  The frozen `packages/blocks/test/contract/hooks.test.tsx` is not edited. The runtime
  (`packages/runtime/src/data/`) provides it from `people.list`.
- `packages/blocks/src/fields/UserPicker.tsx` (new) and one changed case each in `FieldInput.tsx`
  and `FieldValue.tsx` (`'user'`): a combobox of people; the value shows the name, or the catalog
  text `records:user.unknown` for someone who left.
- `apps/client/src/views/inbox/Bell.tsx` (unread count from `me.get`, capped at "99+", link to
  `/inbox`), `InboxPage.tsx` (tabs All and Unread, mark read on open, mark all read, archive,
  "Open record" built with `detailHref`, which moves from `views/search.tsx` to
  `apps/client/src/views/record-link.ts`), route `/inbox` in `router.tsx`, one line in
  `shell.tsx` (`headerStart`).
- `apps/client/src/views/settings/notifications.tsx` (route `/settings/notifications`; a table of
  kinds by channel, digest hour, time zone, "Send me a test", and the push button) and
  `notification-defaults.tsx` (route `/settings/notification-defaults`, shown with grant `customize`).
- Push: `apps/client/src/pwa/push.ts` (`pushSupported()`, `enablePush(publicKey, text)`,
  `disablePush()`); `sw.ts` gains listeners `push` (shows the stored text, tag `inbox`),
  `notificationclick` (focuses an open window or opens `/inbox`) and `message` type
  `PUSH_TEXT` (stores `{ title, body }` in cache `push-text`). The browser's permission prompt
  appears only after a click on "Turn on notifications on this device", never on load. Because
  an old service worker has no `push` listener, `enablePush` first waits for
  `navigator.serviceWorker.ready`, calls `registration.update()`, and shows the existing refresh
  prompt when a new worker is waiting.
- Catalog: namespace `notifications` in every locale folder; new keys in `shell` for the bell.

### 4.3 T07B: the language

Package `packages/formula`, name `@erp/formula`, added to the expected list of
`tools/checks/layout.mjs`. Dependencies: `chevrotain` (the version decision 017 names, 13.2, if
the registry has it; otherwise the newest release under Apache-2.0; pinned in the catalog and
`pins.mjs`) and the decimal library of 2.15. Entries and exports:

| Entry | Exports |
| --- | --- |
| `@erp/formula` | types `Node`, `Plan`, `FType`, `FValue`, `Need`, `TypeEnv`, `FieldInfo`, `EvalContext`, `EvalResult`, `FormulaIssue`; `FORMULA_LIMITS`; `FORMULA_ISSUE_CODES`; `FORMULA_ERROR_CODES` |
| `@erp/formula/parse` | `parseFormula(src): { ok: true; ast: Node } \| { ok: false; issues: FormulaIssue[] }` |
| `@erp/formula/check` | `checkFormula(ast, env: TypeEnv, opts?: { expect?: FType; allow?: { volatile?: boolean; cross?: boolean; rollup?: boolean } }): { ok: true; plan: Plan } \| { ok: false; issues }` |
| `@erp/formula/eval` | `evaluatePlan(plan, ctx: EvalContext): EvalResult` |
| `@erp/formula/print` | `printFormula(ast, names?): string` |
| `@erp/formula/expr` | `toExpr(plan): { ok: true; expr: unknown } \| { ok: false; code: 'not_filterable'; from; to }` |
| `@erp/formula/functions` | `defineFunction(def)`, `functionList(): { name, params, returns, volatile, docKey }[]` |

`FormulaIssue = { code, from, to, name? }` with character positions. Issue codes (check time):
`syntax`, `too_long`, `too_complex`, `too_deep`, `unknown_name`, `unknown_function`,
`unknown_option`, `ambiguous_option`, `wrong_arguments`, `type_mismatch`, `result_type`,
`relation_too_deep`, `not_allowed_here`, `money_needs_round`, `where_not_filterable`. Error
codes (evaluation): `div_zero`, `currency_mix`, `bad_date`, `bad_number`, `overflow`,
`limit_steps`, `limit_time`, `limit_size`.

`Node` is JSON: `{ k: 'num', v: string }`, `{ k: 'text', v }`, `{ k: 'bool', v }`,
`{ k: 'blank' }`, `{ k: 'field', id, via?: string[] }` (`via`: the reference field ids walked
first, at most two), `{ k: 'var', name }`, `{ k: 'option', fieldId, id }`,
`{ k: 'un', op: '-' | 'not', a }`, `{ k: 'bin', op, l, r }`, `{ k: 'call', fn, args }`,
`{ k: 'rollup', fn, typeId, fieldId, measure?: string, where?: Node }`. Before checking, names
are unresolved (`{ k: 'name', path: string[] }`).

`Plan = { v: 1, ast: Node, type: FType, deps: string[], needs: Need[], volatile: boolean, cross: boolean, nodes: number }`.
`deps` are field ids of the own record. `Need` is `{ k: 'via', path: string[], fields: string[] }`
or `{ k: 'rollup', key: string, fn, typeId, fieldId, measure?, where?: unknown }` (`where` is a
version 1 condition).

`FType`: `'text' | 'number' | 'money' | 'boolean' | 'date' | 'dateTime' | 'duration' | 'user' | { record: typeId } | { choice: fieldId } | { list: FType }`.
`FValue`: text is a string; number a decimal object; money `{ amount: decimal, currency }`;
date `YYYY-MM-DD`; date-time an ISO string in UTC; duration `{ ms: decimal }`; user and record
an id; choice an option id; a list an array. Empty is `null`.

`TypeEnv = { field(name): FieldInfo | undefined; reverse(name): { typeId, fieldId, env: TypeEnv } | undefined; variable(name): FType | { record: TypeEnv } | undefined }`.
`FieldInfo = { id, type: FType, target?: TypeEnv, options?: { id, labels: string[] }[], computed?: 'save' | 'read' | 'job' }`.
`EvalContext = { field(id): FValue | null; via?(path: string[], fieldId): FValue | null; rollup?(key): FValue | null; vars?: Record<string, FValue | null | ((fieldId) => FValue | null)>; now: Date; today: string; timeZone: string; userId: string | null; currencyDigits(code): number; deadlineMs?: number }`.
`EvalResult = { value: FValue | null; error?: code }`.

Grammar. Literals: numbers (`12`, `12.5`), text in double quotes (`""` is a quote), `TRUE`,
`FALSE`, `BLANK`. Names: `[a-z_][a-z0-9_]*`, joined with dots. Functions: `[A-Z][A-Z0-9_]*`
followed by `(`. Operators from weakest: `OR`, `AND`, `NOT`, comparison (`=`, `<>`, `<`, `<=`,
`>`, `>=`), `&`, `+ -`, `* /`, unary `-`. Parentheses. A rollup is an aggregate call whose first
argument is a reverse relation, with an optional `WHERE`: `COUNT(task WHERE status = "Open")`,
`SUM(invoice_line.amount)`.

Types. Field types map: `text`, `longText`, `email`, `phone`, `url` to `text`; `number`;
`money`; `boolean`; `date`; `dateTime`; `choice` to `{ choice }`; `multiChoice` to a list of
choice; `reference` to `{ record }`; `user`; T03's `multiReference` to a list of records and
`attachment` to not usable (`not_allowed_here`). Rules: number with number for `+ - * /`;
money `+ -` money; money `* /` number and number `*` money give money; money `/` money gives
number; date `-` date and date-time `-` date-time give duration; date or date-time `+ -`
duration; duration `* /` number. `&` takes anything and gives text (numbers in plain decimal
form, money as `10.50 EUR`, dates in ISO form). A date and a date-time are never compared
(`type_mismatch`); `DATE(created_at, "Europe/Paris")` converts. Choice, record and user compare
with `=` and `<>` only.

Functions (the registry is the extension point; each has a catalog key
`formula:fn.<NAME>` for the editor). Logic: `IF`, `IFS`, `SWITCH`, `AND`, `OR`, `NOT`,
`ISBLANK`, `IFBLANK`, `IN`. Text: `CONCAT`, `LEN`, `LOWER`, `UPPER`, `TRIM`, `LEFT`, `RIGHT`,
`MID`, `CONTAINS`, `STARTSWITH`, `ENDSWITH`, `REPLACE`, `PAD`, `TEXT`, `VALUE`, `LABEL` (a
choice's label in the tenant's base language `en`). Number: `ROUND`, `ROUNDUP`, `ROUNDDOWN`
(half away from zero; one argument on money rounds to the currency's digits), `ABS`, `SIGN`,
`MIN`, `MAX`, `FLOOR`, `CEILING`, `MOD`, `POWER` (whole exponent 0 to 100). Money:
`MONEY(number, "EUR")`, `AMOUNT`, `CURRENCY`. Dates: `DATE`, `DATETIME`, `YEAR`, `MONTH`, `DAY`,
`WEEKDAY`, `HOUR`, `MINUTE`, `DAYS`, `HOURS`, `MINUTES`, `ADDMONTHS`, `STARTOFMONTH`,
`ENDOFMONTH`, `DATEDIFF(a, b, "days" | "months" | "years")`. Rollups: `SUM`, `COUNT`, `AVG`,
`MIN`, `MAX`. Volatile: `NOW`, `TODAY`, `CURRENT_USER`. Time zones use `Intl.DateTimeFormat`;
`TODAY()` is `ctx.today`, the same value the condition format's `today` has.

`toExpr` accepts: `AND`, `OR`, `NOT`; a comparison of an own field (also a system field) with a
literal, an option, `CURRENT_USER()` (variable `user.id`), `TODAY()` (`today`) or `NOW()`
(`now`); `ISBLANK(field)`; `IN(field, literals)`; `CONTAINS` and `STARTSWITH` of a field and a
literal when records.md §4.3 has the matching operator for the field's class. Everything else is
`not_filterable`. The result passes `parseExpr`.

`docs/FORMULAS.md` is the language document: every rule above with examples. The examples live
in `packages/formula/test/corpus/*.json` (`{ name, formula, env, record, expected }`) and are
run as tests; the corpus only grows. A change of the grammar may add forms and never changes the
meaning of a text that parsed before; the corpus proves it.

### 4.4 T07B: the adapter to records

Folder `packages/records/src/formula/`, entry `@erp/records/formula` (browser-safe except
`load.ts`), added to the `exports` of `packages/records/package.json`:

- `env.ts`: `formulaEnv(schema: SchemaView, typeId: string, opts?: { vars?: Record<string, FType | { record: string }>; hidden?: (typeId, fieldId) => boolean }): TypeEnv`.
  Names per 2.19. A field for which `hidden` answers true does not exist.
- `values.ts`: `toFValue(field, stored)`, `fromFValue(field, value): FieldValue | undefined`
  (number to a JSON number of 15 significant digits; money to whole minor units, refusing a
  value with more digits than the currency has).
- `row.ts`: `rowContext(type, row: RecordRow, base): EvalContext`.
- `load.ts` (server): `loadNeeds(store: RecordStore, typeId, rows: RecordRow[], needs: Need[]): Promise<Loaded>`
  and `evalOnRecords(store, typeId, rows, plan, base): Promise<{ value, error?, partial }[]>`.
  `via` needs use `store.getMany` once per hop and target type for all rows together; rollups
  use `store.totals` with `groupBy` the reference field and the filter "reference in these ids"
  joined with the rollup's `where`. `partial` is true when the store's policy gives the target
  type a read rule with a condition, or a needed field is hidden (the value is then empty).
- `plans.ts`: `planFormula(schema, typeId, src, purpose, opts?): { ok, plan } | { ok: false, issues }`
  (parse, then check with the `allow` set of the purpose).

Purposes and what they allow: `computed` (everything), `default` (own fields, volatile; no
rollup), `showWhen` (own fields, volatile; result boolean), `rule` (everything; result boolean),
`condition` (own fields, relations, volatile, variables; result boolean; for part 8), `value`
(as `condition`, any result; for part 8 and part 10).

### 4.5 T07C

Server: `packages/server/src/comments/` (`store.ts`: `listTimeline`, `createComment`,
`editComment`, `deleteComment`; `mentions.ts`: `parseMentions(body): string[]`, the token is
`@[<user id>]`) and `packages/server/src/activity/log.ts`:

```ts
defineActivityKind({ key, feature, textKey })            // catalog key in namespace `activity`
logActivity(tx: TenantWriteTx, e: { typeId; recordId; kind; actorUserId?: string | null; data?: Json }): Promise<void>
```

| Procedure | Feature, effect | Input | Output |
| --- | --- | --- | --- |
| `comments.list` | `records.comments`, read | `{ typeId, recordId, cursor?, limit? (1 to 50, default 25) }` | `{ entries: TimelineEntry[], nextCursor }` |
| `comments.create` | `records.comments`, change | `{ typeId, recordId, body (1 to 10,000), parentId?, commandId? }` | `{ entry }` |
| `comments.edit` | `records.comments`, change | `{ id, body }` | `{ entry }`; only the author |
| `comments.remove` | `records.comments`, change | `{ id }` | `{ ok: true }`; the author, or grant `customize` |

`TimelineEntry` is `{ k: 'comment', id, at, author: { id, name }, body, mentions: { id, name }[], parentId, editedAt, deleted: boolean, mine: boolean }`
or `{ k: 'event', id, at, kind, actor: { id, name } | null, text: string }`. `comments.list`
returns comments and `tenant.activity` rows of the record in one statement (`union all`), newest
first, keyset on `(at, id)`. Every procedure first calls `ctx.store.get(typeId, recordId)`
(`comments.edit` and `remove` look the comment up, then the record): null gives `NOT_FOUND`.
Commenting needs only the right to read the record. Changes run through `commitChange` (audit
`comment.created`, `comment.edited`, `comment.deleted`, object kind `comment`, detail
identifiers only; events of the same names with `{ typeId, recordId, commentId }`).
`comments.create` enqueues `comments.notify`.

Job `comments.notify` (queue `interactive`, payload `{ commentId }`): candidates are the
mentioned people, the author of the parent comment, and the record's `owner_id`; never the
author. For each candidate it builds `recipientAccess` and keeps those for whom
`store.get(typeId, recordId)` answers. It calls `commitNotify` with kind `comment.mention`
(defaults: inbox, email `instant`, push), `comment.reply` (inbox, email `digest`, no push) or
`comment.on_owned` (inbox, email `digest`, no push), one kind per person, in that order of
preference, `dedupeKey` = `comment:<commentId>`, `subject` = `{ commentId }`.

Client: `BlockRuntime` gains the optional member
`timeline?: { useTimeline(typeId, recordId): TimelineState; post(input); edit(id, body); remove(id) }`
and wrapper `useTimeline`. Block `timeline` in `packages/blocks/src/blocks/timeline/`
(registered in `standard.ts`, described in `docs/BLOCKS.md`), feature `records.comments`,
settings `{ typeId, recordId: operand, comments?: boolean (default true), changes?: boolean (default true), events?: boolean (default true), compose?: boolean (default true), pageSize? (5 to 50, default 25) }`.
With `changes` it also calls `useRecordHistory` (T03; null without `records.history`) and merges
the two feeds by time: it shows entries down to the newer of the two "oldest loaded" times, and
"Show more" loads the next page of the feed that ends later. The composer is a text area with a
people combobox opened by `@` (`usePeople`); a mention is stored as the token and shown as the
name. `print()` of the block prints the loaded entries.

### 4.6 T07D: configuration members

Added as optional members (format 2 of T04; no new format version, as T03's members):

- Field body (`fieldBodySchema` in `packages/config/src/format/schema.ts`) and `FieldDef`:
  - `computed?: { formula: string; stored?: boolean }`
  - `defaultValue?: { formula: string }`
  - `showWhen?: { formula: string }`
  - `autoNumber` also takes `pattern?: string`, `dateFieldId?: string`, `perFieldId?: string`.
- Record type body and `RecordTypeDef`:
  `rules?: { id: string (uuid); check: string; message: LocalizedText; fieldId?: string }[]`, at
  most 50.

For T04's units: `computed`, `defaultValue`, `showWhen` are each one unit of a field (the rule
"every member other than listed is one unit" already gives that); `rules` is one unit of the
record type. Each formula text is at most 4,000 characters. At most 100 formulas per record
type, 1,000 per configuration.

`schemaIssues` (`packages/records/src/model/schema.ts`) calls `formulaIssues(schema)` from the new
`packages/records/src/formula/issues.ts`. Codes, all with the path of the member:
`invalid_formula` (any `FormulaIssue`; the editor gets the detail from `formulas.check`),
`formula_type` (the result type is not the field's type; a default's type is not the field's;
`showWhen` or `check` is not boolean), `formula_cycle`, `too_many_formulas`, `needs_index` (a
`job` field that follows a reference whose field is not `indexed`), and T03's `invalid_setting`
for: `computed` with `required`, `autoNumber`, `defaultValue` or type other than the six of
2.20; `stored` where 2.21 refuses it; a bad pattern; `dateFieldId` that is not a `date` field of
the type; `perFieldId` that is not a `choice` or `reference` field of the type; `pattern`
together with `prefix` or `digits`; `rules` with a `fieldId` that is not a field of the type.
`schemaChangeIssues` is unchanged: a formula may change.

Plans: `plansOf(schema): FormulaPlans` in `packages/records/src/formula/plans.ts` returns, per
type, `{ computed: Map<fieldId, { plan, mode }>, order: fieldId[] (dependency order of save fields), defaults, showWhen, rules: { id, plan, fieldId? }[], sources: Map<sourceTypeId, { fieldId, typeId, via }[]> }`.
It is cached twice: by the schema object (`WeakMap`) and by the sha256 of all formula texts with
their field ids (a map of at most 200 entries). No caller parses per request.

### 4.7 T07D: the store

New file `packages/records/src/store/computed.ts`; `write.ts`, `get.ts`, `list.ts`, `totals.ts`
gain one call each at the points named. Order inside `create`: authorize, claim command (T03),
`dropLocked`, **`dropComputed`**, **`applyDefaults`**, `validateValues`, number (T03, with
**`nextPatternNumber`** when the field has a pattern), **`computeStored`**, **`checkRules`**,
write, T03's sync steps, `writeVersion`. Inside `update`: authorize, claim, `dropLocked`,
`dropComputed`, `validateValues`, merge (T03), `computeStored` on the merged row, `checkRules`,
write, the rest.

- `dropComputed(type, values)`: removes sent values of computed fields.
- `applyDefaults(ctx, type, values)`: for each field with `defaultValue` and no sent value,
  evaluates the plan on the sent values; an error gives no default. It applies also to a field
  the creator may not write.
- `computeStored(ctx, type, row)`: evaluates `save` fields in `order`; returns the values to
  write (an empty result removes the stored value); `currency_mix` throws `ValidationError`
  `{ path: fieldId, code: 'currency_mix' }`. The values are part of the audit `changes`.
- `checkRules(ctx, tx, type, row)`: evaluates each rule with a store under `systemPolicy()` for
  its needs; a result other than true gives the issue `{ path: rule.fieldId ?? '', code: 'rule_failed', ruleId }`;
  an error gives `code: 'rule_error'`. `ValidationIssue` in `@erp/db` gains the optional member
  `ruleId?: string`. `packages/records/src/store/computed.ts` joins the list of files that may
  import `systemPolicy` (permissions.md §6 and `system-importers.allow.json`).
- Reads: `fieldReady(ctx, tx, type, fieldId)` (true at once for a field without stored formula;
  otherwise the row of `computed_fields`; a positive answer is cached by hash for the process).
  `overlayFilling(ctx, tx, type, rows)` replaces, for `save` fields that are not ready, the
  stored value by the computed one; called after `toRow` in `get`, `getMany`, `list`. The
  resolver that `list` and `totals` give to `checkExpr` and to sorting throws
  `FieldNotReadyError(fieldId)` for a stored field that is not ready and answers "unknown" for a
  `read` field. `FieldNotReadyError` is exported from `contract.ts`; the server maps it to
  `VALIDATION` with `{ path: 'filter' | 'sort' | 'groupBy' | 'measures', code: 'field_not_ready' }`.
- `RecordStore` gains two members (the rule of `contract.ts`: members may be added):
  `computed(typeId, ids: string[], fieldIds?: string[]): Promise<Record<string, Record<string, { value: FieldValue | null; partial: boolean; error?: string; stale?: boolean }>>>`
  for `read` fields (and `job` fields that are not ready, with `stale: true`), at most 200 ids,
  ids the caller may not read are left out; and
  `recompute(typeId, ids: string[]): Promise<void>` (at most 200), which recomputes `job` fields
  of those records now, as the system, in one `commitChange` (for part 15).
- `effectivePolicy` (2.25) in `packages/records/src/formula/classify.ts`, exported from
  `@erp/records/model`, applied in `createRecordStore`.
- `nextPatternNumber(tx, field, row)` in `packages/records/src/store/numbers.ts` (T03's file if
  it has one for counters, otherwise new). Pattern: literal characters `[A-Za-z0-9 /_.-]` and the
  tokens `{YYYY}`, `{YY}`, `{MM}`, `{seq}` or `{seq:<1 to 12>}` (exactly one `seq`; default 5
  digits), at most 60 characters. The date is the value of `dateFieldId`, or the creation day in
  UTC. Scope: `<period>|<per>` where period is `YYYY-MM` if the pattern has `{MM}`, `YYYY` if it
  has `{YYYY}` or `{YY}`, otherwise empty, and `per` is the stored value of `perFieldId` (option
  id or record id) or empty. The counter statement is T03's, on `record_counter_scopes`. A field
  without `pattern` keeps T03's counter. Existing records keep their numbers.

Jobs (files under `packages/server/src/jobs/`):

| Job | Queue | Started by | Does |
| --- | --- | --- | --- |
| `formula.reconcile` | `automation` | `onEvent('config.published')` | compares every stored formula (`save`, `job`) with `computed_fields`; a new or changed hash sets `filling`, clears `cursor`, enqueues `formula.recalc` for the type; a field that lost its formula loses its row (its stored values stay as ordinary values of a now plain field only if the field still exists; nothing is deleted) |
| `formula.recalc` | `bulk` | `formula.reconcile` | payload `{ typeId }`; per run one slice (2.23) of 500 records for `save` fields, 100 for `job` fields; `again` until the last id; then `ready`, `finished_at`, event `formula.recalculated` `{ typeId, fieldIds }`; after 5 failed runs `failed` with `error` |
| `formula.recompute` | `automation` | `onEvent('record.*')` | returns at once when the event's type is no source of a `job` field (`sources` of 4.6). Otherwise finds the target records: for a rollup, the old target from `formula_links` and the new one from the source row; for a dot path, the records whose reference is the changed record (through the record index), 200 per run with `again`. Recomputes them as 2.23 and updates `formula_links` |

Recalculation and recompute write through one internal function of the store,
`writeComputed(tx, type, changes: { id, values }[])`, exported from `@erp/records/system` only.

Procedures:

| Procedure | Feature, grant, effect | Input | Output |
| --- | --- | --- | --- |
| `formulas.check` | `records.formulas`, grant `config.edit.data`, read | `{ typeId, formula, purpose: 'computed' \| 'default' \| 'showWhen' \| 'rule', fieldType?, stored? }` | `{ ok: boolean, resultType?, mode?, issues: FormulaIssue[] }`, checked against the caller's draft |
| `formulas.functions` | `records.formulas`, read | none | `{ functions: { name, params, returns, volatile }[] }` |
| `formulas.plans` | `core`, read | none | `{ types: Record<typeId, { computed: Record<fieldId, { plan, mode }>, defaults: Record<fieldId, Plan>, showWhen: Record<fieldId, Plan>, rules: { id, plan, fieldId?, message }[] }> }`, only plans whose every input the caller may see |
| `formulas.status` | `records.formulas`, grant `config.edit.data`, read | `{ typeId? }` | `{ fields: { fieldId, typeId, state, done, total, error }[] }` |
| `formulas.retry` | `records.formulas`, grant `config.edit.data`, change | `{ fieldId }` | `{ ok: true }` (a `failed` field goes back to `filling`) |
| `records.computed` | `core`, read | `{ typeId, ids (at most 200), fieldIds? }` | the result of `store.computed` |

`formulas.plans` and `records.computed` use `core` because a tenant whose plan lost
`records.formulas` must still see its published fields.

### 4.8 T07D: client

- `BlockRuntime` gains the optional member
  `formulas?: { usePlans(typeId): TypePlans | null; useComputed(typeId, ids): ComputedState }`
  and wrappers `useFormulaPlans`, `useComputed`. The runtime loads `formulas.plans` once per
  `configVersion`.
- `packages/blocks/src/blocks/form/`: new file `formula.ts` (`liveValues(plans, type, edits)`,
  `visibleFields`, `ruleIssues`, `defaultsFor`) used by `model.ts` and `Component.tsx`: computed
  `save` fields show their live value read-only; a field whose `showWhen` is false is not shown
  (its value is kept and not sent as changed); rules that can be checked in the browser show the
  message at the field (or at the top without `fieldId`) and block Save; defaults fill a new
  record's form. A server refusal with `rule_failed` shows the rule's message.
- `list`, `detail`, `board`: computed fields are read-only; `read` fields come from
  `useComputed` for the visible rows; a `partial` value shows a mark with the catalog text
  `records:computed.partial`; `field_not_ready` shows `records:computed.filling` and refetches
  every 5 seconds. `read` fields are not offered for sorting, filtering or grouping in settings.
- Builder (`packages/builder/src/`): `forms/FormulaEditor.tsx` (2.28; loads
  `@erp/formula/print` only, checks through `formulas.check`), `schema-editor/FormulaSection.tsx`
  (the sections "Computed value", "Default value", "Show when", "Number pattern" of the field
  form, added to `FieldForm.tsx` with one line each; the stored switch with its confirmation
  text), `schema-editor/RulesEditor.tsx` (the rules of a record type), a status line per field
  from `formulas.status`, and a second tab "Formula" in `forms/ExprEditor.tsx` that turns a
  formula of the simple subset into a condition with `toExpr` (through `formulas.check` with
  purpose `showWhen` and a returned `expr`: the output of `formulas.check` gains `expr?` for
  this). Catalog namespace `formula` (issue texts, function help).

### 4.9 Staff code

None. Nothing in this part is staff-only. The staff app shows the new audit actions through its
existing audit screen without change.

## 5. Isolation, sign-in, permissions

Sign-in does not change. What changes for isolation and permissions, per track, with the cases.
K1 cases go to the isolation suite (`packages/server/test/isolation/`, inputs in
`isolation-inputs/`); every new table is covered by the table tests through its row factory;
every job has its case named `tenant job <name>: …`. K2 cases go to
`packages/permissions/test/matrix/part-07c.test.ts` and `part-07d.test.ts` (if
`tools/kpi/k2.mjs` does not yet read `packages/permissions/test/matrix/*.test.ts` when the step
starts, the step adds that one glob, as parts 3 and 4 do).

**T07A.** New: four tables with per-user rows; a lookup of member names open to every member; a
job that reads records as another user (`recipientAccess`).

K1 attack cases:
1. A member of tenant B calls every `notifications.*`, `push.*` and `people.list` with ids of
   tenant A: nothing of A is returned or changed.
2. User A2 of tenant A calls `notifications.markRead` and `archive` with A1's ids: `changed: 0`,
   A1's rows unchanged; `notifications.list` of A2 never contains A1's rows.
3. `people.list` with `ids` of users who are members of A only, on B's host: empty.
4. `push.unsubscribe` with another user's endpoint: the row stays.
5. `push.subscribe` with `http:`, with a host outside `PUSH_HOSTS`, with an address that
   resolves to a private network: `VALIDATION`, no row.
6. A notification about a record the recipient may not read: `title` has no label, `typeId`,
   `recordId` and `link` are null; the same in the email and the digest (read from the fake inbox).
7. A notification whose record's label field is hidden for the recipient: no label.
8. `notifications.defaultsSet` and `defaultsGet` without `customize`: `FORBIDDEN`.
9. `tenant job notifications.deliver`, `tenant job notifications.digest`,
   `tenant job notifications.cleanup`: a run for tenant A reads and writes nothing of B, and a
   payload with B's notification id run in A's context finds nothing.
10. A removed member: `recipientAccess` is null, the email is `skipped`.

No K2 case: no record rule changes. The independent reviewer examines: every statement on the
four tables carries the caller's `user_id`; `recipientAccess` calls the same code as a request
and cannot be given roles; `people.list` returns no email; the push adapter cannot be aimed at
an arbitrary host; `notify-only` check.

**T07C.** New: two tables keyed by record; user text about a record.

K1 attack cases: 1. `comments.list`, `create` with a record of tenant B, or of a type the caller
may not read, or a record outside the caller's read condition: `NOT_FOUND`. 2. `comments.edit`
and `remove` with another author's id: `FORBIDDEN`; with an id of a comment on an unreadable
record: `NOT_FOUND`. 3. `parentId` of a comment of another record: `VALIDATION`. 4. A mention of
someone who is not a member, or who may not read the record: no notification. 5. A deleted
comment returns no body. 6. `tenant job comments.notify`. 7. `comments.remove` of another
author's comment with grant `customize`: allowed, audited.

K2 cases (`part-07c.test.ts`, at least 40): read rule {allowed, condition true, condition false,
denied} by {`comments.list`, `create`, `edit` own, `remove` own, mention notification} by
storage setting: the comment procedures answer exactly when `get` answers.

The reviewer examines: no path returns a comment without the store's `get`; the timeline's
change entries come only from `records.history`; `logActivity` data holds no field value.

**T07D.** New: values derived from other fields and other records; rules read as the system; a
job writes records as the system; plans are sent to the browser.

K1 attack cases: 1. `records.computed` with ids of tenant B or unreadable ids: those ids are
absent. 2. `formulas.check`, `status`, `retry` without `config.edit.data`: `FORBIDDEN`.
3. A sent value for a computed field is dropped on create and update, also through CSV import
and through an action of a page. 4. `formulas.plans` contains no plan that reads a field hidden
for the caller, and no rule message of a type the caller may not read. 5. A rule that reads a
field hidden for the saver refuses with `rule_failed` and returns only the rule id.
6. `tenant job formula.reconcile`, `tenant job formula.recalc`, `tenant job formula.recompute`:
a run for A never reads or writes B; a slice writes only the fields it computes. 7. A formula of
4,000 characters, 33 levels deep, a rollup over 100,000 records, a text built by repeated `&`:
each ends with its limit code inside the deadline. 8. A formula text with SQL or script
fragments is data: it parses or fails, nothing runs (and `pnpm check` still finds no `eval` or
`new Function`).

K2 cases (`part-07d.test.ts`, at least 120): input field mode {visible, hidden, read-only} by
computed mode {`save`, `read`, `job`} by operation {`get`, `list`, filter, sort, `totals`,
`records.computed`, CSV export, search, history, `formulas.plans`}: with a hidden input the
computed field is absent everywhere and a filter on it is `unknown_field`; a read-only input
changes nothing. Plus: a `via` path to a target type the role may not read gives empty and
`partial`; a `job` field of a role that may not read the source type is hidden; a default
applies to a field the creator may not write; `recompute` and recalculation keep every other
field of the row.

The reviewer examines: `effectivePolicy` is applied wherever a policy reaches a store, a search
or an export; `computed.ts` uses `systemPolicy()` only for rules and stored `job` values;
`writeComputed` can write only computed fields; no interpreter path reaches `eval`, `Function`,
a dynamic import or a property of a host object by a name from the formula (function lookup is
by `Map`, never by property of an object).

T07B changes no table, procedure or rule. Its hardening step proves the limits and the absence
of code execution; it needs no isolation review.

## 6. Frozen contract clauses changed

Standing consent applies. Each changed file gets a `- CONTRACT` line at the end of
`docs/DECISIONS.md` (form in `docs/design/part-00.md`), `pnpm contract:record` updates the
manifest, the step is independently reviewed, and `node tools/checks/frozen.mjs --reviewed`
passes at acceptance. New sentences are appended to existing clauses; numbers do not move. No
frozen test file is edited in this part. T07A, T07B and T07C change no frozen file.

T07D:

| File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- |
| `docs/contracts/records.md` | §3.1 | `FieldDef` may also have `computed`, `defaultValue`, `showWhen`, and `autoNumber` may have `pattern`, `dateFieldId`, `perFieldId`; `RecordTypeDef` may have `rules`. | 4.6 |
| | §3.2 | The codes of 4.6 join the list. | 4.6 |
| | §2.4 | A field computed on read does not exist for filters, sorting, grouping and totals (`unknown_field`). A stored computed field that is being recalculated refuses them with `field_not_ready`. | 2.21, 2.22 |
| | §6.8 | `create`: a sent value of a computed field is dropped; defaults fill fields without a sent value; stored computed values are written with the record; a rule that does not hold refuses with `rule_failed` (`rule_error`), `currency_mix` refuses. | 4.7 |
| | §6.9 | `update`: the same on the merged row. | 4.7 |
| | new §6.15 | Recalculation: computed values may be written by the system without a new version, event or history row (2.23). | 2.23 |
| | §1 (entry points) | `@erp/records/formula`; `RecordStore.computed`, `recompute`. | 4.7 |
| `docs/contracts/permissions.md` | §3 (new clause at its end) | A computed field is hidden for a role when one of its inputs is hidden (2.25); it is read-only for every role. | 2.25 |
| | §6 | `packages/records/src/store/computed.ts` may import `systemPolicy`. | 2.24 |
| `packages/permissions/test/contract/system-importers.allow.json` | list | one more path, the file above. | the test compares the list |
| `docs/contracts/configuration.md` | §2.2, §2.3 | The record type body may have `rules`; the field body may have the members of 4.6. | 4.6 |
| | §3.6 | `toSchemaView` carries them through. | 4.6 |
| | §4.2 | The new codes join the codes taken from `schemaIssues`. | 4.6 |

Not changed: records.md §2.1 (types), §4 (conditions), §5 (`fieldSql`), `expr-cases.json`,
`store-cases.json`, `field-types.test.ts`, §6.12 (audit detail and event payloads of record
writes), tenancy.md. If a step finds another frozen test failing, it stops and reports.

## 7. What people notice

- A bell in the header with a count; a page of notifications; a settings page where each person
  chooses, per kind of event, inbox, email (at once or a daily summary) and push, inside what
  the administrator allows. The installed app asks for permission to send notifications only
  after the person pressed "Turn on notifications on this device". A push says only that there
  is something new.
- A person field shows a name and is filled by typing a name.
- A record page can show a timeline: comments, replies, mentions with `@`, and who changed what.
  A mentioned person gets a notification if they may open the record.
- Administrators can make a field computed, give fields default values, show a field only when
  a condition holds, add rules with their own message, and number records by pattern
  (`INV-{YYYY}-{seq:5}`). Formulas are typed like in a spreadsheet, with suggestions and errors
  under the text.
- After a formula of a stored field changes on a large record type, lists show the new values at
  once; filtering, sorting and totals on that field say "being calculated" until the
  recalculation ends (about a minute per 100,000 records). Publishing does not wait.
- Values that come from other records can lag a few seconds behind a change of those records.
- Nothing changes for a tenant until a feature key is switched on.

## 8. Stand-ins and `docs/HUMAN_TODO.md` lines

| Stand-in | Used when | Line for `docs/HUMAN_TODO.md` |
| --- | --- | --- |
| Fake push service (`FAKE_PUSH_DIR`) | tests; and production without VAPID variables means push off | Section 5: "Create the push key pair with `pnpm push:keys` and set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (a `mailto:` address) in the server and worker projects." |
| `PUSH_HOSTS` from memory | always | Section 9: "Check the list of push service hosts in `packages/server/src/adapters/push.ts` against the documentation of Chrome, Firefox, Safari and Edge." (only if the step could not reach the documentation) |
| No real device | the build has no phone | Section 9: "Live check: on an iPhone (after Add to Home Screen) and on Android, turn on notifications, send a test, see the push and open the inbox from it (`pnpm test:live push`)." |
| Fake inbox | no `RESEND_API_KEY` | none new: section 5 already names the key. Add under section 12: "Notification emails use the platform's sender until part 9 adds sending from the tenant's domain." |
| Licence of `big.js` and the Chevrotain version from memory | T07B step 1 | none if the step verified them from the installed packages; otherwise section 11: "Confirm the licence of the decimal library named in `THIRD_PARTY.md`." |

`pnpm push:keys` is `tools/push/keys.mjs` (prints a P-256 key pair in the form the adapter reads).
`pnpm test:live push` is a new live check in the pattern of the existing `test:live` checks.

## 9. Tests and measurements

Suites named here are new unless marked. Acceptance commands are in each spec.

- T07A: `packages/db/test/notifications-tables.test.ts`;
  `packages/server/test/notifications/{notify,prefs,render,deliver,digest,cleanup,push-adapter,people}.test.ts`;
  `packages/server/test/procedures/{notifications,push,people}.test.ts`; isolation cases of
  section 5; check `notify-only` (`tools/checks/notify-only.mjs`, entry in
  `tools/checks/index.json`, fixtures for `pnpm check:selftest`: fails on `insert into tenant.notifications`
  or a Drizzle insert on that table outside `packages/server/src/notifications/notify.ts`);
  browser: `e2e/inbox.spec.ts`, `e2e/notification-settings.spec.ts`, `e2e/a11y/inbox.spec.ts`,
  `e2e/pwa/push.spec.ts` (the pwa configuration: grants the permission, subscribes against the
  fake, dispatches a push to the worker, sees the notification and the click).
- T07B: `packages/formula/test/{parse,print,check,eval,functions,decimal,dates,limits,expr,corpus,generated,bundle}.test.ts`;
  `packages/records/test/formula/{env,values,load,to-expr-sql}.test.ts` (the last one runs every
  `toExpr` result through `evaluate` and `compileExpr` on stored rows and compares with
  `evaluatePlan`); the browser run of the corpus in the way `expr-browser.test.ts` runs today.
  The generator is `packages/formula/test/gen.ts`, seeded, no new dependency.
- T07C: `packages/server/test/comments/*.test.ts`, `packages/server/test/procedures/comments.test.ts`,
  `packages/permissions/test/matrix/part-07c.test.ts`, `packages/blocks/test/timeline.test.tsx`,
  `e2e/timeline.spec.ts`, `e2e/a11y/timeline.spec.ts`.
- T07D: `packages/records/test/formula/{issues,plans,classify}.test.ts`,
  `packages/records/test/store/{computed,defaults,rules,numbers,not-ready,computed-read}.test.ts`
  (each in both storage layouts, `pnpm test:legacy`), `packages/server/test/jobs/{formula-reconcile,formula-recalc,formula-recompute}.test.ts`,
  `packages/server/test/procedures/formulas.test.ts`, `packages/permissions/test/matrix/part-07d.test.ts`,
  `packages/blocks/test/form-formula.test.tsx`, `packages/builder/test/formula-editor.test.tsx`,
  `e2e/formulas.spec.ts`, `e2e/a11y/formula-editor.spec.ts`.

KPIs. Every track: K1 0 leaks, K2 100 %, K3, K5, K6, K7 not worse; K4 for T07A, T07C, T07D
(they add migrations). Own measurements, each a test that prints its reading and fails over the
target:

| Id | Track | What | Target |
| --- | --- | --- | --- |
| KN1 | T07A | `notifications.list` first page, user with 10,000 notifications, p95 | at most 50 ms |
| KN2 | T07A | `me.get` with `inbox.unread`, p95 against the reading without | at most 5 ms more |
| KF1 | T07B | corpus examples passing, server and browser | 100 %, at least 300 examples |
| KF2 | T07B | generated cases (parse, print, parse again; `toExpr` equals evaluator and SQL) | 10,000 cases, 0 differences |
| KF3 | T07B | size of the bundle of `@erp/formula/eval` with the decimal library, gzip | at most 25 kB, and no Chevrotain module in it |
| KF4 | T07B | 10,000 evaluations of the reference plan (`corpus/reference.json`) on the server | at most 250 ms |
| KC1 | T07C | `comments.list` first page, record with 5,000 comments, p95 | at most 50 ms |
| KD1 | T07D | `create` with 10 `save` fields and 10 rules against the same type without, p95 | at most 5 ms more |
| KD2 | T07D | recalculation of 20,000 records with 3 `save` fields | at least 1,000 records per second |
| KD3 | T07D | K3's list reading on a type with 5 `save` fields, all ready | not worse than K3 without |

## 10. Interfaces other parts rely on, and assumptions

### 10.1 For part 8 (workflows): needs T07A and T07B only

- Conditions and values are formula texts in the workflow's configuration. Check at draft time:
  `planFormula(schema, typeId, src, 'condition' | 'value', { vars })` from `@erp/records/formula`.
  Variables are how a trigger's context enters: `vars: { old: { record: typeId } }` lets a
  condition say `old.stage <> stage`; at evaluation `EvalContext.vars.old` is a function from
  field id to value.
- Evaluation in a job: `evalOnRecords(store, typeId, rows, plan, base)`; the store decides whose
  permissions apply (a system store for a workflow that runs as the system).
- A cheap pre-filter in SQL: `toExpr(plan)`; when it answers `ok`, the result passes `parseExpr`
  and `compileExpr`.
- New functions: `defineFunction` in `@erp/formula/functions`. A function must be pure or
  marked `volatile`. Part 8 must not add a function that reads data.
- Notifications: `defineNotificationKind` with `authorText: true` for the notify step, then
  `notify(tx, { kind, userIds, typeId, recordId, text, dedupeKey })` inside the step's
  `commitChange`, or `commitNotify`. An approval is a kind with `link` to part 8's own page and
  `archiveNotifications(tx, { kind, dedupeKey })` when it is decided. Recipients by role are part
  8's to resolve; `listPeople` and `isMember` give people.
- Timeline entries (only if T07C is merged; part 8 must test for the export, not need the
  track): `logActivity`.
- Part 8 adds its own object kind for workflows; nothing here pins it.

### 10.2 For part 10 (reports, print, CRM depth): needs T07A, T07B, T07C

- The block `timeline` and its settings (4.5); `logActivity` and `defineActivityKind` for calls,
  meetings and emails logged on a record; `comments.list` returns them as `event` entries with
  `text` from the kind's catalog key and `data`.
- Calculated columns of a report: purpose `value`; filters typed as formulas: `toExpr`.
- Scheduled reports notify through `notify()` with their own kind.
- Print: a computed field prints like any field of its type; `read` fields need
  `store.computed` before printing.

### 10.3 For part 15 (invoicing): needs T07D

- A template declares totals as fields: `computed: { formula: "quantity * unit_price" }` on the
  line (mode `save`, exact inside the save), `computed: { formula: "SUM(invoice_line.amount)", stored: true }`
  on the invoice (mode `job`; the reference field `invoice` of the line must be `indexed`).
- A `job` value lags by seconds. Where a total must be exact inside a posting transaction, part
  15 calls `store.recompute(typeId, [id])` before it reads the total, or computes its own total
  in its posting code. Recompute is the supported way; it is what the job calls.
- Rules: `rules` on the record type; the refusal is `ValidationError` with
  `{ path, code: 'rule_failed', ruleId }`.
- Numbers: `autoNumber: { pattern: "INV-{YYYY}-{seq:5}", dateFieldId, perFieldId }`. Numbers are
  taken inside the save transaction, so a refused save leaves no gap; a deleted record does.
  Gap-free numbering by law is L2's to add on `record_counter_scopes`.
- Money: one currency per formula value; `currency_mix` refuses the save.

### 10.4 For other tracks

- TF14 (languages): notification, activity and formula texts are catalog namespaces
  `notifications`, `activity`, `formula`; author text of a notification is a language map.
- T09A: replaces the sender inside `sendEmail`; nothing here changes.
- T06A: may push `inbox.unread` over the change feed; event topics `notification.created`,
  `notification.read`, `notification.archived` exist for it.
- T13B (AI): reads `functionList()` to write formulas; `formulas.check` to test them.

### 10.5 Assumptions

- T02A: `defineJob`, `defineSchedule`, `onEvent` with a prefix, `enqueueJob`, `JobContext.commit`,
  queues `interactive`, `automation`, `bulk`, the 20-second run limit, `runJobsUntilIdle`, and the
  K1 rule for jobs, as `docs/design/part-02.md` section 10 states.
- T02B: record tables are named only through `tableOf`; both layouts are tested by `pnpm test:legacy`;
  `tenant.record_counts`.
- T01B: `maintainIndex(tx, view, record)` keeps the record index right for a written row, and a
  reference field that is `indexed` gives a lookup plan.
- T03: the order inside `create` and `update`, `store.history`, `useRecordHistory`,
  `autoNumber`, `record_counters`, `invalid_setting`, system writes with a request id
  `<job name>:<delivery id>`.
- T04: format 2 with optional members, units per member, the grant `config.edit.data`,
  `builder.draftApply` checking `schemaIssues` of the draft, a way for a procedure to read the
  caller's draft schema (preview).
- The server builds `today` for a request as it does for conditions today.
- `listTenantMembers(tenantId)` answers from the platform database without a tenant transaction.

If an assumption does not hold when a step starts, the step stops and reports; it does not
rebuild the other part's interface.

### 10.6 Shared files

Files where two tracks of this part, or one of this part and a running track, add lines. All
additions are single lines or one new case; none rewrites.

| File | Who adds | What |
| --- | --- | --- |
| `packages/config/src/features.ts` | T07A, T07C, T07D (and T03, T04) | feature keys |
| `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` | T07A, T07C, T07D | new tables |
| `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts` | T07A, T07C, T07D | new groups |
| `registerServerJobs()` (`packages/server/src/jobs/index.ts`) | T07A, T07C, T07D | jobs |
| `packages/blocks/src/hooks.ts` | T07A (`people`), T07C (`timeline`), T07D (`formulas`) (and T03) | optional members |
| `packages/runtime/src/data/RuntimeDataProvider.tsx` | T07A, T07C, T07D | the members above |
| `packages/blocks/src/standard.ts`, `docs/BLOCKS.md` | T07C | block `timeline` |
| `packages/blocks/src/fields/FieldInput.tsx`, `FieldValue.tsx` | T07A (case `user`), T07D (computed read-only) (and T03) | one case each |
| `packages/i18n/locales/*` | all four | new namespaces, new keys |
| `tools/checks/layout.mjs` | T07B (and T02A) | `formula` in the package list |
| `pnpm-workspace.yaml` catalog, `tools/checks/pins.mjs` | T07B | two pins |
| `packages/records/package.json` | T07B | dependency `@erp/formula`, export `./formula` |
| `packages/records/src/store/write.ts`, `get.ts`, `list.ts`, `totals.ts`, `model/schema.ts`, `contract.ts` | T07D (after T03, T02B) | the calls of 4.7 |
| `packages/server/src/notifications/kinds.ts` | T07A, T07C | kinds |
| `apps/client/src/views/shell.tsx`, `router.tsx` | T07A (and T04) | the bell, three routes |
| `apps/client/src/pwa/sw.ts` | T07A | three listeners |
| `tools/kpi/k2.mjs` | T07C or T07D if T03 and T04 have not | the matrix glob |
| `docs/ARCHITECTURE.md`, `RUNBOOK.md`, `HOWTO.md`, `HUMAN_TODO.md`, `BUILD_REPORT.md`, `DECISIONS.md` | all four | added lines only |

## 11. Corrections

- `autobuild/tracks.json`:
  - `T07A`: title "Notifications and the inbox", `needs: ["T02A"]`, 17 steps.
  - `T07B`: title "The formula language", `needs: []`, 14 steps.
  - new `T07C`: title "Comments, mentions and the timeline", `needs: ["T07A", "T03"]`, 11 steps.
  - new `T07D`: title "Computed fields, validation rules and number patterns",
    `needs: ["T07B", "T02A", "T02B", "T03", "T04"]`, 22 steps.
  - `T08`: `needs` stays `["T07A", "T07B"]`; with the new cut that no longer waits for T02B.
  - `T10`: `needs: ["T02A", "T07A", "T07B", "T07C"]`.
  - `T15`: add `"T07D"`.
  - `TF14`: add `"T07C"` and `"T07D"` if it is to translate their texts in its own run; the
    catalogs exist either way.
  - 64 steps in place of 19.
- `docs/plan/BUILD_ORDER.md`, part 7, the sentence on stored formulas becomes: "After a stored
  formula changes on a large record type, lists show the new values at once; filtering, sorting
  and totals on that field are available when its recalculation has finished. Publishing does
  not wait." (2.22)
- `docs/plan/ROADMAP.md`, F4: "SQL for stored formulas" is built as stored values plus the
  translation of the simple subset to the existing condition format; no second condition
  version (2.14). F3: push has no message body (2.6).
- `docs/plan/decisions/017-formula-language.md`: "stored as text and as the parsed tree" is
  built as text stored, plan derived and cached (2.13); a rounding rule for money is checked at
  save of the formula (2.26). `020-email-and-notifications.md`: the bell polls until T06A (2.9).
  These are recorded as lines in `docs/DECISIONS.md` by the documents step of T07B and T07A.
- `docs/DATA_MODEL.md`: `comment` and `activity` are `tenant.comments` and `tenant.activity`;
  `notification`, `push_subscription` are `tenant.notifications`, `tenant.push_subscriptions`;
  the formula of a field lives in the field's configuration body, not in a table.
- Part 3 said an email to the uploader of an infected file "waits for the group that builds
  notifications". With T07A merged, T03 (or a later repair step) can call `commitNotify` with a
  kind `files.infected` on its event `files.scanned`. This part does not build it, because T07A
  does not need T03.
