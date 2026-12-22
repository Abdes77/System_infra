# Part 40: preferences, people and files (TIMPC and TIMPF), detailed design

The detailed design of the two tracks TIMPC and TIMPF of `docs/design/part-40.md`, which this
document cuts into eight. It builds on `docs/design/part-40-core.md` ("core"; its decisions are
C1 to C20) and `docs/design/part-40-sources.md` ("sources", on branch
`claude/part-40-design-sources`). Decisions here are numbered P1 to P25. Code was read at
`origin/main` 25c73fd50 of 21 December 2026, T12D at 374d145cd, core as its independent review left it (be69d02a0). Requirement ids are Q40.500 to
Q40.583. Migrations: `4010` (TIMPC), `4011` (TIMPCP) and `4020` (TIMPF). Repaired after the independent
review, `docs/design/part-40-settings-review.md`.

Words used here:

- *Set-up*: what the old system had besides records, that is its own record types, fields,
  choices, stages and tags.
- *Importer*: the person who made the project. Every run acts with this person's rights.
- *Ledger*: `tenant.intake_writes`, one row for each record write of the intake (core, section 3).
- *Source info*: `tenant.intake_source_info` (core, section 3): the fields, pipelines, users and files a
  connected platform lists. TIMPS1 makes the table, TIMPVW fills it.
- *Link*: a row of `tenant.intake_links`, from a source row to its record.
- *Owner of a record*: the column `owner_id`. Many roles allow a change only of one's own records.

## 1. What this delivers, and what stays out

**TIMPC, preferences and people**

- What the workspace lacks compared with the old system is proposed as a list: record types, fields
  with their choices, stages and tags. The person changes it, sees it before anything is applied,
  and applies it through the builder's own draft and publish. The builder's rollback takes it back.
- The old system's people become a list. The importer matches them to members or invites them with
  the existing invitation, choosing the role. Nobody is invited or given a role silently.
- An imported record gets its old owner as soon as that person is a member. Fields that hold a
  person are filled then too.
- Look, country, currency and time zone go where the product has a place for them. The rest is
  listed as "no setting yet" and gets its place in TIMPCW.

**TIMPF, files**

- Files of imported records, from an export bundle (a zip) or from a connected platform, are
  scanned, stored as ordinary attachments and put on the right record. Each file once, resumable,
  within the storage limit. Files left out are listed with a reason.

**Out**

- Any screen (section 7a lists them). Pages for a new record type: the builder makes them already.
- The old system's roles, permissions, automations, page layouts and saved views.
- Removing choices or fields from the workspace; the builder does it.
- Downloading a file from an address found in a customer's data (P20).
- Renaming the workspace: no procedure for it exists.

## 2. Decisions

**P1. Eight tracks instead of two.** Three need nothing unmerged and start today.

| Track | What | Needs in `main` | Steps |
| --- | --- | --- | --- |
| TIMPCO | Handing a record to another owner, in the record store | nothing unmerged | 6 |
| TIMPCB | From a wished set-up to draft operations: pure functions | nothing unmerged | 6 |
| TIMPFB | Keeping a file: store, scan, attach, drop, fetch from a fixed host | nothing unmerged | 8 |
| TIMPC | The set-up of a project: propose, show, apply, settle | TIMPS1, TIMPCB | 9 |
| TIMPCP | People: list, match, ownership and person fields | TIMPS, TIMPCO | 11 |
| TIMPF | Files of imported records from an export bundle | TIMPS, TIMPFB | 11 |
| TIMPFV | The bytes of files of connected platforms | TIMPF, TIMPVW | 6 |
| TIMPCW | Workspace settings, once they exist | TIMPC, T14E, TF14 | 5 |

TIMPC, TIMPCP and TIMPF can be built beside each other: each has files of its own and adds single
lines to shared ones. Reason: `part-40.md` lets both tracks wait for TIMPS, but their hardest parts
touch nothing of the intake. Rejected: two tracks as planned (nothing could start today).

**P2. The builder's procedures apply the set-up; the client calls them.** `intake.setup.ops` hands
out ready draft operations. The client sends them to `builder.draftApply`, then calls
`builder.publish`, then `intake.setup.settle`. Reason: the feature `builder` and each procedure's
grant are checked in the request path (`middleware/rpc.ts`), not in the handlers. Calling the
configuration store from an intake procedure would skip those checks and would have to follow every
change of T12D and T13E. This way every check is inherited, no shared file is edited, and
`expectedRev` and `baseVersion` protect against changes made at the same time. Rejected: a server
procedure that applies all in one call.

**P3. Somebody's open draft is never touched.** A workspace has one draft. If one is open,
`intake.setup.ops` answers `draft_open` and gives no operations. The draft must be published or
discarded in the builder first. Reason: publishing would publish the other changes too, and an
`update` of a field would overwrite the draft's version of it. A draft opened between the answer
and the call is caught by `expectedRev`.

**P4. The set-up is stored with fixed ids.** Each item gets its object id once, with `newId()`, when
it is proposed. A repeated apply or settle uses the same ids, so nothing is made twice.

**P5. Order: preview, set-up, second preview, load.** The first preview shows `needs` and the set-up
list. After publishing and settling, the plan names real fields, so the preview is run again. The
load itself does not change (C14). A person who does not want the set-up confirms `leaveOut` as
today.

**P6. A field that fits is used, never doubled.** An item is mapped to an existing object when the
label or key is equal after `slug` and the type fits; for an option, when the label is equal.
A field with the same name and another type stays; a new field is proposed beside it.

**P7. What a proposed field looks like.** Key `x_` plus the slug of the label, made unique with
`freeKey`'s rule. Label under `en` and under the workspace's language, because `LocalizedText`
always needs `en`. Never `required` and never `unique`: old data would not pass. At most 200
options; with more, the field becomes `text`. A source type `other` becomes `text`. A reference is
proposed only when its target is an imported or existing type, else `text`. A person becomes `user`.

**P8. Stages and pipelines.** Old stages become options of the field that holds the stage. They are
matched by label, then won to won and lost to lost, and the rest are added. If the person can read
no record of the type, the added stages stand first; otherwise last. The person can change it. No
option is ever removed. Several pipelines become one more choice field, `pipeline`, and a stage
label used in two pipelines is one option. Rejected: one stage field per pipeline (boards, totals
and automations read one field), and removing the template's stages (an automation, view or formula
may name them; the builder shows that, the intake cannot).

**P9. Which field holds the stage and the tags is template data.** `templates/crm/intake/setup.json`
(M15) names them. `packages/server` knows only its shape. No word of the CRM enters `packages/`.

**P10. A new record type gets the rule the builder gives today.** `addTypeOps` of
`packages/builder/src/schema-editor/model.ts` adds the type and, to every role with `customize`, a
rule that allows all on the new type only. Without it nobody could import into the type. So the
operations contain role updates. Several new types give **one** update per role, with the rules of all of
them, because an update replaces the whole body. A new type needs the grant `customize`, not only
`config.edit.roles`: only roles with `customize` get the rule, so another person would make a type they
cannot open, and with T12D the publishing would refuse a role wider than their own rights
(`exceeds_own_rights`). Nothing else of a role changes. A person without that grant is told so and can
leave the type out. This corrects "never a role" in
section 10 of `part-40.md`. Rejected: publishing a type nobody can open.

**P11. Without the builder nothing is changed.** If the workspace does not have the feature
`builder`, or the person lacks the grants, items can only be mapped or left out. They count in the
report. M10 speaks of a text field for that case; making one is a configuration change as well.

**P12. Taking the set-up back.** First undo the load (TIMPS2), then `builder.rollback` to the version
before, called by the client. `intake.setup.get` says whether that is safe: only while the
published version is still the one the set-up made, and no load of the project stands. The plan of
before is kept and put back.

**P13. The owner of a record is changed by one function of the record store.**
`setRecordOwner(deps, typeId, id, input)` in `@erp/records`. It hands over **a record the caller made
and still owns**: `created_by` and `owner_id` are the actor, else it is refused. It is not a member of `RecordStore`, so
no workflow, block, script or procedure that holds a store can call it. A test pins its callers. Besides,
it asks the rights of `update`, on the record as stored and on the record with the new owner. So a
person who may change only their own records cannot give one away. The rights of `update` alone would
not do: `update` never changes an owner, and many rules hang on the owner. A person with a wide `update`
could have made themselves the owner and gained what is for owners only, for example deleting, or could
have taken a record from a colleague who sees only their own. P15 needs no more than the narrow form. Reason: the CRM's
sales role changes only its own records, so records left with the importer would be locked for the
people who work on them. Rejected: `ownerId` as an input of `create` through T06C's import header
(changes T06C, the import procedure and every caller's rights at once); keeping the old owner only
as text (the sales team could not work); the wide form, any record with the rights of `update`. What
remains: the new owner gets every right their role ties to the owner, on the record and, by link rules,
on records linked to it. That is the purpose, and it is limited to records the giver made.

**P14. Owners are set after the load, not with it.** One more write per record, only for records
whose owner is not the importer. Reason: the person may join days later anyway, so the later path
is needed in any case; one path is less than two. No line of T06C changes (C3).

**P15. Only records the intake created change their owner,** and only while the owner is still the
importer. The record store refuses anything else too (P13); this is not left to the caller. Somebody who has given a record another owner wins.

**P16. The person's client invites, with `members.invite`.** The intake sends no invitation. The
procedure checks the grant `manageMembers`, the seats, 50 invitations a day, and with T12D that
nobody gives a role above their own. After it answers, the client tells the intake "asked". No role
is proposed from the old role: the names mean different things. The old role is shown as text.

**P17. Joining is recognised by e-mail, and only for a person marked "asked".** A job listens to the
existing event `member.add`. The address must be equal under `normalizeEmailKey`. Without the mark
an address alone never gives anybody a record. Members of before are matched in the list the
importer confirms.

**P18. People runs and file runs are runs.** `intake_runs.kind` has the words `people` and `files` from
core's migration `4000` on. So one run at a time per project, cancel, progress and the notices work as
for a load. Migration `4012` is not needed.

**P19. A fetched file has a kind of its own until it is attached.** `intake_file`: never listed,
downloaded or attachable by hand. In the moment of attaching it becomes `attachment` with
`created_at = now()`, as `attachStart` of `print/outputs.ts` does, and the ordinary save claims it.
Rejected: `attachment` from the start (`files.sweep` removes unattached ones after 24 hours, and a
person could use an unscanned file); a store function that skips the claim.

**P20. An address in a customer's data is never fetched.** Such a file is listed as `link_only`.
A connected platform's file comes through the connector gate, or from a signed link on a host that
is a constant of that platform's code. A link in the answer of a platform is data of a customer too:
only the constant decides, never the link. Reason: anything else lets a file make our server call any
address.

**P21. One update per record and field.** All files of a record and field are added in one
`store.update` of at most 20 ids, the field's own limit. A further set goes to a second attachment
field the person chose, up to 5; then `field_full`.

**P22. The CRM template has no attachment field.** The importer picks an existing one or makes one:
the plan's `files` part may name a `newField` of type `attachment`, which TIMPC turns into a field.
Without TIMPC, only an existing field can be chosen. TIMPF does not need TIMPC.

**P23. Storage is asked for in every slice with the real sum,** not the daily figure:
`quotaRefusal(ctx, 'storage.bytes', …)` with a cache of our own whose `usageNow` sums
`tenant.file_objects`. Where the limits only observe (`limits/mode.ts`), nothing is refused and
`storage_full` never comes; tests of it switch to `enforce`. At the start the whole need is known; if it does not fit, `start` refuses
unless the person confirms `leaveOut`. The files that no longer fit end as `storage_full`.

**P24. Workspace settings.** `main` has a place only for the look (`theme`: name shown, logo), and
that is a draft operation as any other. Country, currency and time zone go into the project's
options (`defaultCountry`, `defaultCurrency`, `zone`), because they decide how the data is read.
Address, language, fiscal year and the rest are listed with the code `no_setting_yet`. TIMPCW writes
them once T14E (`money.entities`) and TF14 (`languages.settingsSet`) are merged. No vendor client of
the sources design delivers account settings, so today the person types them. Rejected: settings of
our own, which T14E and TF14 would then have to replace.

**P25. What a platform lists is read from source info by the track that uses it.** TIMPC reads `fields`
and `pipelines`, TIMPCP `users`, TIMPF `files`. The table exists from TIMPS1 on, so these tracks do not
wait for a platform; their tests fill it. Its `items` are JSON of another track, so each reader checks
the shape and passes over an item that does not fit, with a count. Only fetching bytes needs the
platforms and stays in TIMPFV. Rejected: asking the platform a second time.

## 3. Data

All in `packages/db/migrations/tenant/`. Every table starts its key with `tenant_id` and ends with
`select tenant_fn.protect('tenant.<name>')`. All start empty; no online step; nothing of an existing
workspace changes. Restore class of all four: `restore`, so that a row never says "done" about a write the restore took
back.

**`4010_intake_setup.sql` (TIMPC): `tenant.intake_setup`**, key `(tenant_id, project_id)`:

| Column | Type | Notes |
| --- | --- | --- |
| `project_id` | `uuid not null` | |
| `version` | `int not null default 1` | +1 on every save |
| `state` | `text not null` | check in `('proposed','settled')` |
| `items` | `jsonb not null` | `SetupItem[]` (4.2), at most 500 |
| `plan_version` | `int not null` | the plan the proposal was made for |
| `plan_before` | `jsonb` | the plan before settling, for P12 |
| `base_version` | `int` | the published version the operations were made for |
| `published_version` | `int` | the version found at settling |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |

**`4011_intake_people.sql` (TIMPCP): `tenant.intake_people`**, key `(tenant_id, project_id,
person_key)`; index `(tenant_id, email_key) where state = 'asked'`:

| Column | Type | Notes |
| --- | --- | --- |
| `project_id` | `uuid not null` | |
| `person_key` | `text not null` | `i:<source id>`, else `e:<email key>`, else `n:<sha256 of the lower-cased name>` |
| `name` | `text` | at most 200 |
| `email`, `email_key` | `text` | at most 254; the key by `normalizeEmailKey` |
| `active` | `boolean` | null: unknown |
| `old_role` | `text` | at most 100; only shown |
| `state` | `text not null default 'open'` | check in `('open','asked','member','left_out')` |
| `user_id` | `uuid` | set with state `member` |
| `updated_at` | `timestamptz not null default now()` | |

**`tenant.intake_waiting`** (same file), key `(tenant_id, project_id, source_object, source_key,
target)`; index `(tenant_id, project_id, person_key)`: `source_object text`, `source_key text`,
`target text not null` (`ownerId` or a field id), `person_key text not null`, `type_id uuid not
null`, `record_id uuid not null`, `command_id uuid` (set before the write), `refused text` (a code).
A row is deleted when its value is written.

**The kinds of a run.** `4000` (TIMPS1) has all eight words in `intake_runs_kind_check`, `people` and
`files` among them. So there is no `4012`, and `4020` does not touch the check. The first step of
TIMPCP and of TIMPF looks whether the merged `4000` has them; if not, it stops and reports.

**`4020_intake_files.sql` (TIMPF): `tenant.intake_files`**, key `(tenant_id, id)`; unique
`(tenant_id, project_id, source_object, source_key, field_id, source_ref_hash)`; indexes
`(tenant_id, run_id, state, id)` and `(tenant_id, file_id) where file_id is not null`:

| Column | Type | Notes |
| --- | --- | --- |
| `id`, `project_id`, `run_id` | `uuid not null` | |
| `source_object`, `source_key` | `text not null` | the link |
| `type_id`, `field_id` | `uuid not null` | |
| `record_id` | `uuid` | from the link; compared again before attaching |
| `origin` | `text not null` | check in `('bundle','connector')` |
| `source_id` | `uuid` | the zip in `intake_sources` |
| `source_ref` | `text not null` | path in the zip, or the platform's file id; at most 1,000 |
| `source_ref_hash` | `text not null` | SHA-256 of it |
| `name` | `text not null` | after `cleanFileName` |
| `size` | `bigint` | |
| `state` | `text not null default 'listed'` | check in `('listed','stored','clean','attached','skipped')` |
| `reason` | `text` | code of a skip (5.4) |
| `tries` | `smallint not null default 0` | |
| `file_id` | `uuid` | assigned before the bytes are written |
| `command_id` | `uuid` | of the update that attaches it |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |

**Ledger.** `intake_writes.pass` gets two more meanings: 3 (owner or person field) and 4 (files).
Rows of these runs have `import_id` and `line` null, and `object_no` and `row_no` 0 when staging is
gone. They are written as `handed` before the record write, so that C5's mark finds them, and set to
`written` or `refused` after it. What was written is asked of the record's history (`writtenBy`, C3),
not of the command log. A run repeats a command id only within itself; a later run first settles rows
left `handed` and then uses new ids, as core's undo does, because a restore does not rewind the
command log. No column is added.

**How long.** `intake_setup` lives with its project. `intake_people` and `intake_waiting` are
deleted 90 days after the project was last touched, or with it; what is still waiting then stays
with the importer. `intake_files` goes with staging (30 days, C20); the counts stay in the run.
Each is one added call in `jobs/intake-sweep.ts`.

## 4. Server and API

### 4.1 Files

| Track | New files |
| --- | --- |
| TIMPCO | `packages/records/src/store/owner.ts`; `packages/records/test/owner/` |
| TIMPCB | `packages/server/src/intake-setup/` (`types.ts`, `match.ts`, `fields.ts`, `stages.ts`, `ops.ts`, `template.ts`), `templates/crm/intake/setup.json`; `packages/server/test/intake-setup/` |
| TIMPC | `packages/server/src/intake/setup.ts`; `procedures/intake/setup.ts`; `contract/intake/setup.ts` |
| TIMPCP | `packages/server/src/intake/{people,waiting,owners}.ts`; `jobs/intake-people.ts`; `procedures/intake/people.ts`; `contract/intake/people.ts` |
| TIMPCW | `packages/server/src/intake/workspace-settings.ts` |
| TIMPFB | `packages/server/src/kept-files/` (`keep.ts`, `attach.ts`, `fetch-link.ts`, `storage.ts`); `packages/server/test/kept-files/` |
| TIMPF | `packages/intake-files/src/bundle-files.ts`; `packages/server/src/intake/{attachments,file-plan}.ts`; `jobs/intake-files.ts`; `procedures/intake/attachments.ts`; `contract/intake/attachments.ts` |
| TIMPFV | `packages/server/src/intake/connected-files.ts`; one operation per platform beside its client |

`setRecordOwner` needs the inner functions of `store/write.ts` (`locked`, the computed values, the
rule check). They are exported from that file for `owner.ts`, not from the package; `update` itself does not change. T12D
does not touch `store/write.ts`.

### 4.2 Shapes

```ts
// @erp/records (TIMPCO)
export interface SetOwnerInput { expectedVersion: number; ownerId: string; commandId?: string }
export function setRecordOwner(
  deps: RecordStoreDeps, typeId: string, id: string, input: SetOwnerInput,
): Promise<RecordRow>;

// packages/server/src/intake-setup (TIMPCB), pure
export interface WishOption { key: string; label: string; order: number; outcome?: 'open' | 'won' | 'lost' }
export interface WishField {
  key: string; owner: { typeId: string } | { newType: string }; label: string;
  type: FieldTypeKey | 'other'; options?: WishOption[];
  target?: { typeId: string } | { newType: string };
  role?: 'stage' | 'pipeline' | 'tags';
}
export interface WishType { key: string; label: string; pluralLabel: string }
export interface Wishes {
  language: string; types: WishType[]; fields: WishField[];
  options: { key: string; typeId: string; fieldId: string; options: WishOption[] }[];
  look?: { appName?: string; logoFileId?: string };
}
export type SetupItem = {
  key: string; kind: 'type' | 'field' | 'options' | 'look';
  parent?: string; label: string; detail: string;
  objectId: string; optionIds?: Record<string, string>;
  choice: 'create' | 'map' | 'leave'; mapTo?: string; order?: 'first' | 'last';
  notes: SetupNote[];
};
export type SetupNote = 'other_type_exists' | 'too_many_options' | 'became_text'
  | 'shared_stage' | 'needs_roles_grant';
export function proposeSetup(w: Wishes, live: LiveObject[], hints: TemplateHints,
  newId: () => string): SetupItem[];
export function setupOps(items: SetupItem[], w: Wishes, live: LiveObject[]):
  { batches: DraftOp[][]; grants: GrantKey[]; problems: { key: string; code: string }[] };

// packages/server/src/kept-files (TIMPFB)
export const INTAKE_FILE_KIND = 'intake_file';
export type KeepResult = { ok: true } | { ok: false; reason: 'file_type' | 'file_size' | 'empty' | 'taken' };
export function keepBytes(db: TenantDb, actor: Actor,
  f: { fileId: string; name: string; bytes: Uint8Array }): Promise<KeepResult>;
export function scanKept(db: TenantDb, actor: Actor, fileId: string):
  Promise<'clean' | 'infected' | 'failed' | 'pending'>;
export function releaseForAttach(tx: TenantWriteTx, fileIds: string[], userId: string): Promise<number>;
export function takeBack(db: TenantDb, actor: Actor, fileIds: string[]): Promise<void>;
export function dropKept(db: TenantDb, actor: Actor, fileIds: string[]): Promise<void>;
export function storageLeft(ctx: QuotaContext, db: TenantDb, add: number): Promise<QuotaRefusal | null>;
export interface LinkHost { host: string; pathPrefix?: string }   // no `*`; prefix `/…/`
export type LinkRefusal = 'not_allowed' | 'refused' | 'too_large' | 'timeout' | 'unreachable';
export function fetchLink(q: { url: string; hosts: readonly LinkHost[]; maxBytes: number;
  timeoutMs: number }): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; reason: LinkRefusal }>;

// @erp/intake (TIMPF): an optional part of IntakePlan, version stays 1
export interface FilePlan {
  from: { kind: 'column'; object: string; column: string }          // the row names its files
      | { kind: 'table'; object: string; file: string; record: string; of: string }
      | { kind: 'source'; object: string };                         // a connected platform (TIMPFV)
  to: ({ fieldKey: string } | { newField: { key: string; label: string } })[]; // 1 to 5
}
// IntakePlan.files?: FilePlan[]   at most 20
```

**`keepBytes` never replaces bytes that were judged.** The place in the store follows from the file id, so
a second call could put unscanned bytes under a file that is `clean`. Therefore: (1) insert the row as
`uploading`, with kind, person, size and hash; (2) if the id exists, go on only when it is this person's
own `intake_file`, `uploading`, with the same size and hash; one that is already `scanning` or `clean`
with the same hash answers `ok` and writes nothing; everything else (another kind, person or content,
`infected`, `failed`, deleted) is `taken`; (3) write the bytes; (4) set `scanning`. `scanKept` first
compares size and hash of the stored object with the row, as `files.uploadComplete` does; a
difference is `failed`. After 24 hours without a verdict (`SCAN_GIVE_UP_SECONDS` of
`jobs/file-jobs.ts`) it is `failed` too. `infected` and `failed`: bytes removed, `deleted_at` set.
`files.sweep` looks only at attachments and will not do this for us.

**`fetchLink`, in this order.** (1) The address is text of at most 4,096 characters without `{`, `}`, a
backslash, a control character or white space. (2) It is parsed once; the parsed form is what is
compared **and** called. (3) `https`, no user name, port 443, host exactly equal to a `LinkHost`; one
with `*` in it is an error of the program. (4) With a `pathPrefix` (it starts and ends with `/`): the
path starts with it and holds no `%2f`, `%5c`, `%2e` in any case and no `//`. (5) `egress().request` with a policy
of exactly that one host, port 443, no redirect, `timeoutMs` at most 15,000 (the gate throws above
it) and `maxBytes` as `maxResponseBytes`; no header of the caller. (6) Only status 200 is a file; every
other, 206 and 3xx among them, is `refused`: the gate does not judge a status, and a storage host answers an
expired link with an error page. (7) An `EgressError` is turned into a `LinkRefusal` and never passed on
or logged, since it carries host and path. A test pins the importers of `fetchLink`, `keepBytes` and
`releaseForAttach`; all three lists are empty in TIMPFB.

`setupOps` puts types first, then fields, then options, then the look; at most 200 operations a
batch and at most `config.objects` in all. An existing field that gets options is one `update` with
its whole published body and the options added. Every object has at most one update in all batches,
because each replaces the whole body. The lines TIMPCB needs beyond this are in section 3 of the
review.

### 4.3 Procedures

Contract meta as core 4.3: scope tenant, no grant, not public, `NOT_FOUND` for anything that is not
of a project of the caller, `FORBIDDEN` for every change from a preview (`readOnlyPreview`). Feature `intake.core`; the procedures of `intake.attachments` have the
feature `intake.files`.

| Procedure | Effect | Input | Output and refusals | Track |
| --- | --- | --- | --- | --- |
| `intake.setup.propose` | change | `{ projectId, planVersion }` | `SetupView`; replaces a proposal that is not settled and keeps the ids and choices of equal items; `CONFLICT` `version`, `run_active`, `no_plan`, `already_settled` | TIMPC |
| `intake.setup.get` | read | `{ projectId }` | `SetupView`: `{ version, state, items, problems, may: { create, roles }, undo: { possible, toVersion, reason? } }` or null; `reason` `later_version`, `records_stand` | TIMPC |
| `intake.setup.save` | change | `{ projectId, expectedVersion, choices: { key, choice, mapTo?, label?, order? }[] }` | `SetupView`; `VALIDATION` `not_fitting`, `unknown_item`, `parent_left` | TIMPC |
| `intake.setup.ops` | read | `{ projectId, expectedVersion }` | `{ state: 'ready', baseVersion, expectedRev, batches }`, or `{ state: 'nothing' \| 'draft_open' \| 'not_allowed', missing? }`; `not_allowed` without the feature `builder`, for a look also `builder.theme`, or without a needed grant, said before the draft is looked at | TIMPC |
| `intake.setup.settle` | change | `{ projectId, expectedVersion }` | `{ planVersion }`; `CONFLICT` `not_published` with the item keys, `version`, `run_active`; clears `preview_run_id` | TIMPC |
| `intake.setup.revert` | change | `{ projectId, expectedVersion }` | after `builder.rollback`: puts `plan_before` back; `CONFLICT` `still_published` | TIMPC |
| `intake.people.list` | read | `{ projectId, cursor? }` | `{ mayHandOver: boolean, people: { key, name, email, active, oldRole, state, userId, waiting }[], nextCursor }`, 100 a page; `waiting` is a number of values | TIMPCP |
| `intake.people.save` | change | `{ projectId, people: { key, state: 'open' \| 'asked' \| 'member' \| 'left_out', email?, userId? }[] }` (1 to 100) | the people; `VALIDATION` `not_a_member`, `no_email`, `unknown_person` | TIMPCP |
| `intake.people.start` | change | `{ projectId }` | `{ runId }`; `CONFLICT` `run_active`, `nothing_waiting` | TIMPCP |
| `intake.attachments.get` | read | `{ projectId }` | `{ found: number, bytes, matched, notMatched, storage: { used, limit }, fits: boolean }` | TIMPF |
| `intake.attachments.start` | change | `{ projectId, loadRunId, leaveOut: boolean }` | `{ runId }`; `CONFLICT` `run_active` (a paused run counts), `not_loaded`, `nothing_to_attach`, `source_gone`; `QUOTA_EXCEEDED` unless `leaveOut` | TIMPF |
| `intake.attachments.skipped` | read | `{ projectId, runId, cursor? }` | `{ files: { name, source, reason }[], nextCursor }`, 100 a page | TIMPF |

Each enters the lists core 4.3 names. Publishing, inviting and rolling back have no procedure here.

### 4.4 Feature key and limits

- New key `intake.files`, off, needs `intake.core`. A key of its own because it uses storage and
  calls hosts. TIMPC and TIMPCP use `intake.core`.
- `packages/config/src/intake-limits.ts` gets `intake.attachments` 50,000 files a project.
  A file has at most 25 MB (`MAX_ATTACHMENT_BYTES`). `intake.people` 2,000 a project.

### 4.5 Jobs and events

Queue `bulk`, the rules, events (`intake.project.changed`, `intake.run.changed`) and audit names of
core 4.5. No new event topic besides each job's own.

| Job | Started by | Does |
| --- | --- | --- |
| `intake.people` | `people.start`; the end of a load with something to set; `intake.joined` | 5.2 |
| `intake.joined` | the existing event `member.add` | reads the member by the payload's `userId` in its own workspace (`id` is the membership; `tenantMember` takes the user), passes over projects that are being removed, finds people in state `asked` with that `email_key`, sets `member`, starts `intake.people` per project; if a run is active, `again` in 300 s for an hour. A paused run can block for days, so `intake.sweep` starts what is still due once a day |
| `intake.attachments` | `attachments.start` | 5.3 |

## 5. How it works

### 5.1 Set-up

1. **Wishes** come from the plan: `newType`, `newField` and `newOption`; `needs` of core counts the same
   things. For a connected platform, `fields` of source info give their labels, types and choices, and
   `pipelines` the stages with their outcome. Only objects the plan takes count. A column that core's
   `noHome` names as `not_in_plan` is no wish until the person gives it a `newField` in the plan.
2. **Propose** matches them with the published configuration (P6 to P10) and stores the items.
3. **Show and change**: `setup.get`, `setup.save`. `needs` and the examples of the preview show the
   values that would get a place.
4. **Apply** by the client: `builder.draftGet` is not needed, `setup.ops` gives `expectedRev`; then
   `builder.draftApply` per batch (each answer has the next revision), then `builder.publish` with
   `baseVersion`. If publishing is refused, the client shows the issues and offers
   `builder.draftDiscard`; the intake has changed nothing. It can be refused for a key that is taken by a
   field the person does not see: `setupOps` therefore chooses keys from the whole published
   configuration, without telling the person why the number was added.
5. **Settle** reads the published configuration as the server sees it. Every item with `create` must
   be there with its id, kind and type, every option with its id. Then `savePlan` writes the plan
   with field keys and option ids. A plan item whose set-up item is `leave` stays as it was, and
   C14's `leaveOut` decides.

A cut at any point is safe: the operations are equal at the next call; objects that are already
published are left out of `ops`; `settle` can be called again.

### 5.2 People, owners, person fields

1. **The list.** When a preview ends, the distinct values of the columns mapped to `ownerId` or to a
   `user` field are gathered from staging, 1,000 rows at a time, into `intake_people`. A row that
   exists keeps its state. `users` of source info add name, address, activity and old role by the id.
   A person whose address is a member's gets state `member`; the importer sees and can change it.
   An importer who may change only their own records can hand none over (P13): every waiting owner ends as
   `owner_not_allowed`, and `people.list` says so before the load (`mayHandOver` is false when the importer's `update` rule for a type with a
   mapped owner has a condition on `ownerId`).
2. **During the load** `prepareRow` puts a member into a person field directly when one is known.
   Otherwise the cell stays empty with `unknown_person`, as in core.
3. **At settling a batch** (one added call in the step that TIMPS's turn and `settleRun` share; a row
   whose staging is gone gives no waiting row and stays with the importer), for each record the ledger calls
   `create`: a waiting row for the owner unless it is the importer, and one for every person field
   that stayed empty. For a record that was there before: only person fields, never the owner.
4. **The run `people`** takes 100 waiting rows whose person is a member, grouped by record. It reads
   the records with `getMany` as the importer. First a commit writes the ledger rows (pass 3) with
   fresh command ids. Then outside of it, per record: `store.update` for the person fields that are
   still empty, then `setRecordOwner` if the owner is still the importer. Person fields go first,
   since after the hand-over the importer may no longer be allowed to change the record. Then a
   commit marks the ledger, sets `record_version` of the link (so undo and later imports still
   recognise the record) and deletes the waiting rows.
5. **Refusals** stay on the waiting row as `refused` and count in the run: `owner_not_allowed`,
   `owner_changed`, `field_filled`, `changed_here`, `gone`. A `ConflictError` is tried once more
   with the new version.

If the record had changed since the link's version, the value is still written (the store protects
the fields), but the link keeps its old version, so an undo keeps the record.

An undo of the load removes its created records; waiting rows of them are deleted by the run when it
finds them gone. A people run has no undo of its own. After a hand-over an importer who may delete or
read only their own records can no longer undo the load for those records; they are kept as
`forbidden`. The screen says it before the hand-over. The org unit of a record, if its type fills one from
its creator, stays that of the importer: a rule on the org unit does not follow the new owner.

### 5.3 Files from a bundle

1. **List.** `listBundleFiles(bytes)` of `@erp/intake-files` gives path and size of every entry that
   is not a table, with the zip rules TIMPR has (no `..`, no absolute path, no encrypted entry, no
   nested archive opened, the limit on unpacked size). `readBundleFile(bytes, path, maxBytes)`
   gives one entry.
2. **Match.** `FilePlan` says where the names are. `column`: a cell holds one or more names or
   paths, separated by `;`, `|` or a new line. `table`: one row per file with its name and the row
   it belongs to. The whole path is compared first, then the last part, but only when it is unique
   in the bundle; else `ambiguous_name`. The proposal is made by rules: a column whose filled cells
   name entries of the bundle in at least 8 of 10 cases. The AI is not asked.
3. **`attachments.start`** needs a finished load. The first phase writes the `intake_files` rows,
   1,000 at a time; the unique key makes a repeat harmless. `record_id` comes from the link; no link:
   `record_not_imported`.
4. **Each slice** then works on a few files: `listed` → read the entry, check the type from the
   bytes (`detectType`, `ATTACHMENT_TYPES`, `nameFitsType`), ask for room (P23), write the bytes
   under the `file_id` already stored → `stored`; `scanKept` → `clean`, or bytes removed and
   `infected`; no verdict in 24 hours: `scan_failed`; pending: the row waits, the job goes on with others or `again` after
   `scanDelaySeconds`. The zip is read from the store once a slice. `keepBytes` answering `taken` gives
   the row a new `file_id` and counts a try.
5. **Attach** the clean files of a record and field together: the link and `record_id` are compared;
   the importer's rights are of now; the ids in the field are read; free places are 20 minus those.
   Commit: ledger row (pass 4), `command_id` on the rows, `releaseForAttach`. Then `store.update`
   with old and new ids. Then a commit: `attached`, ledger, link version. A refusal calls
   `takeBack`, then `dropKept`, and ends the rows with its code: a file nobody may attach does not stay.
6. **A cut** between those commits: `writtenBy` says what was written; the rest is sent again with the
   same command id. If
   the run stopped for longer than a day, `files.sweep` may have removed a released file: the row
   goes back to `listed` with a new `file_id`, and after three `tries` it is `internal`.
7. **Left-overs**: `intake.sweep` drops files of kind `intake_file` that no `intake_files` row in a
   living run names, after 24 hours.

A second run takes only rows that are `listed`, or skipped with a reason that can pass
(`storage_full`, `forbidden`, `field_full`, `source_timeout`,
`source_refused`). After an undo and a new load the
record is another one: rows whose `record_id` differs from the link start again. Undoing the load
removes created records, and the store detaches their files. A record that existed before keeps the
files that were added; the report says how many.

### 5.4 Reasons of a skipped file

`file_type`, `file_size`, `empty`, `infected`, `scan_failed`, `storage_full`, `record_not_imported`, `record_gone`,
`forbidden`, `field_full`, `not_in_bundle`, `ambiguous_name`, `link_only`, `source_refused`,
`source_timeout`, `source_gone`, `too_many`, `internal`.

### 5.5 Files of a connected platform

- **Listing** (TIMPF): the first phase of the run turns the `files` of source info into rows with
  origin `connector`; object and record id of the platform give the link (`i:<id>`, the form of
  `read_id`). Source info goes after 30 days with staging; then `start` answers `source_gone`. Until
  TIMPFV is merged these files end as `source_refused`.
- **Getting** (TIMPFV): `file(ctx, { id })` gives the bytes. The operation behind it is one
  of two kinds: the answer of the platform's own host (with TINB2's `raw`, else base64 in JSON), or
  a link that `fetchLink` gets. For a link the platform's file names `fileHosts: LinkHost[]`, each
  taken from the platform's documentation with the address of the page in a comment. A storage host
  shared by many customers needs a `pathPrefix`. The connection's secret is never sent to such a
  host. A platform whose links go to hosts that cannot be named so gets no `file`; its files are
  listed as `source_refused` and the report says it.
- Links are asked for in the slice that uses them, and never stored. A fetch starts only with at least
  16 seconds left of the job's time. A file of 25 MB must come within the gate's 15 seconds, about
  1.7 MB a second; a slower one ends as `source_timeout` after three tries.
- `not_allowed` and `refused` of `fetchLink` become `source_refused`, `too_large` `file_size`, `timeout`
  and `unreachable` `source_timeout`. `fetchLink` writes no call record of the connection as
  `callConnector` does; the run's counts are the record.

Which hosts the platforms use was not checked for this design. TIMPFV's first step does it.

## 6. Isolation, sign-in and permissions

What changes: a record's owner can be changed by one server function (permissions); four tenant
tables; a job that acts on `member.add`; a file kind and a fetch from fixed hosts. Sign-in, roles
and grants do not change, except through the builder as today.

**K1.** Rows for the four tables; every procedure of 4.3 with the other workspace's project; the
three jobs with foreign ids in the event.

**Attack cases** (from 40 on, as core, section 6, uses 1 to 18; 71 to 82 came with the review and stand where they belong; each its own test in
`packages/server/test/isolation/`, in the file in brackets):

Owner (`record-owner.test.ts`, TIMPCO)

40. A record of another workspace, a deleted one, an unreadable one: all `NOT_FOUND`, alike.
41. A person who may change only their own records hands one to a colleague: refused, nothing kept.
42. A person who may read but not change, or not write at all (read-only preview): refused.
71. A person who may change every record takes a colleague's: refused. They hand on a colleague's record,
    or one they made that somebody else owns by now, or one they own but did not make: refused.
72. A person whose role deletes only own records cannot gain that right on any record they did not
    already own.
73. A role in which every field is read-only or hidden: the answer is that of `update` for the record,
    and nothing about a hidden field shows in answer, audit entry or error.
74. After the hand-over the giver's list, totals, files, comments and linked records follow the rules for
    the new owner at once, totals within 60 seconds.
43. No procedure, block, workflow step, script or AI tool reaches `setRecordOwner`; the list of
    importing files is pinned. `ownerId` sent to `records.create` and `records.update` is refused as
    today.

People (`intake-people.test.ts`, TIMPCP)

44. An owner who is not a member of the workspace, or only of another: refused by the intake.
45. The importer loses the right between two slices, or leaves: no further write.
46. A forged `member.add` with a member id of another workspace, or an unknown one: nothing moves.
47. A new member whose address is in a project but not marked "asked": gets nothing.
48. A member changes their address to that of an "asked" person: no event `member.add`, nothing.
49. An invitation above the importer's own rights, without `manageMembers`, over the seats or the
    daily number: refused by `members.invite`; the intake has no other way.
50. A record the importer has since given to someone else, or that another person took: unchanged.
51. Another administrator reads the list of people: `NOT_FOUND`.
52. An owner change starts no workflow and no message; one by hand afterwards does.

Set-up (`intake-setup.test.ts`, TIMPC)

53. The operations never touch a role except to add the rule of a new type to a role with
    `customize`; no grant, no other type, no field rule. Tested over generated wishes.
54. A person without builder rights gets no operations and does not learn that a draft is open.
55. An open draft of a colleague is neither changed nor published.
56. `settle` before publishing, with another project's version, or with an object of the same id but
    another type: refused, the plan unchanged.
57. A hidden field of the same name is not named in the proposal: the item reads `create`. The
    builder, which such a person can open only with the grant, decides at publishing.
58. Labels with control characters, 10,000 characters, or the text of a formula: cleaned and cut,
    never evaluated.

Files (`kept-files.test.ts`, TIMPFB: 59 to 63; `intake-files.test.ts`, TIMPF: 64 to 68)

59. An `intake_file` id in `files.pending`, `files.info`, `files.download` or as the value of an
    attachment field: not found, `unknown_file`; also of the same person.
60. `releaseForAttach` with an id of another workspace, another person, not clean, or already
    attached: changes nothing.
61. An infected file: bytes gone, never `attachment`.
75. `keepBytes` with the id of an attachment, of a clean, infected, failed or deleted file, of another
    person's file, or with other content under the same id: `taken` or nothing written; the stored bytes
    are the same before and after.
76. The bytes in the store differ from size or hash of the row: `failed`, never `clean`.
77. `takeBack` and `dropKept` with the id of a file a record holds, of another person or another kind:
    nothing changes.
62. `fetchLink`: another host, a host that only ends in or contains the allowed one, another port,
    `http`, a user name in the address, an IP number, a private address behind an allowed name, a
    redirect, a wrong path prefix, more bytes than allowed, an endless answer: refused, no further
    request.
78. `fetchLink`: `{{secret:…}}` in the address, `/allowed/../other`, `%2e%2e`, `%2f`, a backslash, `//`,
    a trailing dot or capitals in the host, a `LinkHost` with `*`: refused before any name is looked up
    (a trailing dot and capitals may also be read as the same host, by the parsed form alone).
79. Status 206, 302, 403 or an error page with status 200: never a file. The last is caught by type and name, and
    by the size the platform listed; an error page for a `.txt` without a listed size cannot be told apart.
80. The refusal, the log and the run hold neither path nor query of a signed address.
63. No secret, cookie or authorisation header leaves with `fetchLink`.
64. A zip entry `../x`, an absolute path, a wrong extension, a zip bomb: never stored under that name
    and never read past the limit.
65. A file for a record or field the importer may not change: not attached, bytes gone.
81. One zip entry named by two rows, two entries with names that differ only in case or in Unicode form,
    a name with a right-to-left mark or a line break: each file once on the right record, or
    `ambiguous_name`; the name is shown cleaned.
66. Two runs of two projects at the storage limit: together over it by at most one file each.
67. An address in a cell: no request.
68. The skipped list of another person's project: `NOT_FOUND`.

Connected (`intake-connected.test.ts`, TIMPFV)

69. A file list of platform A names an address on another host, or one of platform B: refused.
70. A connection of another workspace, or one that was removed between two slices: nothing read.
82. The answer of a platform names a link on a host of our own, or an address behind the platform's
    host that a customer can choose (a bucket of their own): refused by host and `pathPrefix`.

**K2** (`packages/permissions/test/matrix/part-40-settings.test.ts` with its oracle): roles with every
mix of read, change, "own records only", field hidden and field read-only. `setRecordOwner` succeeds only
if the actor made and owns the record **and** the `update` rule holds before and after. A person field and an
attachment give what `records.update` of that field gives.

**What the independent reviewer examines** (an agent that did not see the work, opus at high, with
its line in `autobuild/FABLE_OWED.md`):

- TIMPCO: whether anybody can gain a right on a record they did not make and own (71, 72); that the condition is tested on the new
  row; the callers; that totals, rules, saved values, history and audit see the change.
- TIMPC: the role updates (53); that nothing is published for somebody; cases 54 and 55.
- TIMPCP: who becomes an owner and on whose word (44 to 50); that people's data stays with the
  importer's project; whose rights each slice uses.
- TIMPFB: the kind's change and who can use it (59 to 61); `fetchLink` line by line (62, 63).
- TIMPF: the rights of the attaching update; zip reading; the storage sum.
- TIMPFV: each platform's `fileHosts` against its documentation; where secrets go.

TIMPCB is pure and gets the ordinary review; TIMPCW depends on what T14E and TF14 merged and gets
the ordinary review, since it only hands out calls of theirs.

## 6a. Frozen clauses changed (TIMPCO only)

1. `docs/contracts/records.md` §6.8, after "The row gets … the time of the transaction.": "Only
   `setRecordOwner` (§6.16) changes `owner_id` afterwards, and only the owner who created the row can
   call it."
2. `docs/contracts/records.md` §6.12, a new row of the table: "`setRecordOwner` (§6.16) |
   `record.owner` | `{ typeId, version, changes, owner: [old, new] }` | `record.updated`".
3. `docs/contracts/records.md`, new §6.16: "`setRecordOwner(deps, typeId, id, { expectedVersion,
   ownerId, commandId? }): RecordRow` gives a record another owner. It is a function of
   `@erp/records`, not a method of `RecordStore`; only the import of another system's data calls it.
   Permission: that of `update` (permissions.md §4.3), on the stored row and on the row with the new
   owner; besides, `owner_id` and `created_by` of the stored row must be the actor's user, otherwise
   `ForbiddenError`, also for an actor without a user (a system or staff actor). `ownerId` is a lower-case UUID (otherwise `{ path: 'ownerId', code: 'invalid_id' }`); the
   caller has checked that it is a member. `expectedVersion` must be the stored version, else
   `ConflictError`; there is no merge. The `save` fields and the rules of the type are evaluated on
   the new row as in `update`. The row gets the owner, `version` plus 1, `updated_at` and
   `updated_by`; a history row is always written, with the command id and the computed values that
   changed. It is
   repeat-safe with `commandId` (§6.14)."
4. `docs/contracts/permissions.md` §4.3, last sentence added: "`setRecordOwner` (records.md §6.16)
   follows the order of `update`; its new row has the new owner, so a person whose `update` rule
   names their own records cannot give one away. It also refuses a record the actor did not create or
   no longer owns."

Why: §6.8 fixes the owner at the creator, and imported records would stay locked for the people who
work on them (P13). The change of a rule needs its record line in `docs/DECISIONS.md` and the
independent review. In 2, `changes` holds the computed values that changed; mostly it is `{}`. T12D adds to the
same two documents in other clauses; whoever merges second keeps both and records the line again. If
T12D has taken §6.16, the next free number is used.

## 7. What people notice

Nothing while the keys are off. With `intake.core` on: a list of what the workspace lacks, with one
button to apply it; a list of people with "invite" and "is this person"; records that move to their
owner when the colleague joins. With `intake.files`: a line with the number and size of the files
found, and afterwards the list of those left out. Members of the workspace who did not import see
new fields and stages only after the importer published them. The owner's change shows in the
record's `updated_at`, not in its history, because no field changed.

## 7a. Screens for later

Builder rule 16: none is built. Lines for `autobuild/UI_DEFERRED.md`, by the track in brackets:

| Screen | What it must do | Procedures |
| --- | --- | --- |
| What your workspace lacks [TIMPC] | items by record type; add, use an existing one, leave out; what needs another right; one button "add these" that sends the draft and publishes; publish issues in plain words | `intake.setup.*`, `builder.draftApply`, `.publish`, `.draftDiscard` |
| Take the set-up back [TIMPC] | only when possible, else why not | `intake.setup.get`, `builder.rollback`, `intake.setup.revert` |
| Pages for a new record type [TIMPC] | after publishing, offer the builder's "make pages" | the builder's existing function |
| People of the old system [TIMPCP] | name, address, old role as text, active; match to a member; invite with a role the person picks; seats left; who has not joined and how many records wait | `intake.people.*`, `members.invite` |
| Files [TIMPF] | found, size, room left; which field; "leave out what does not fit"; progress; the list of those left out | `intake.attachments.*` |
| Settings of the old system [TIMPCW] | current and old value side by side, a tick each | TIMPCW's list, `money.entities.update`, `languages.settingsSet` |

## 8. Stand-ins and `docs/HUMAN_TODO.md`

No new account or key. The scanner's stand-in of the tests is used. The connected platforms are
fake servers in TIMPFV's tests. Lines for `docs/HUMAN_TODO.md`:

- [TIMPF] "Before `intake.files` is switched on for customers: check once with a real export bundle
  that files arrive on the right records, and that the scanner of the live system answers."
- [TIMPF] "An uploaded bundle is at most 25 MB and a project takes 20, so at most about 500 MB of files
  come from bundles. A customer with more needs the connected platform or several projects."
- [TIMPFV] "For each connected platform: try the download of one file with a real account. The hosts
  were taken from the documentation only."

## 9. Tests and measurements

| KPI | Target | Command | Track |
| --- | --- | --- | --- |
| K1, K2 | whole; all cases of section 6 refused | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | all but TIMPCB |
| KIMP40 set-up | on 200 generated set-ups: 0 changes of a role beyond P10, 0 doubled fields, a second apply gives 0 operations | `pnpm test packages/server/test/intake-setup` | TIMPCB |
| KIMP41 owners | after a load and a join: 100 % of records with a known owner have that owner, or a listed reason; stopped at 50 seeded points: 0 doubled writes | `pnpm test packages/server/test/intake/people.test.ts` | TIMPCP |
| KIMP42 files | 100 % of listed files attached once or skipped with a reason; stopped at 50 seeded points: the same end, 0 orphans after the sweep | `pnpm test packages/server/test/intake/attachments.test.ts` | TIMPF |
| KIMP43 speed | 10,000 owners set within 20 minutes of job time; 1,000 files of 200 KB from ten bundles within 20 minutes | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/people.slow.test.ts`, `…/attachments.slow.test.ts` | TIMPCP, TIMPF |
| K3, K6 | not worse than at the start | `pnpm kpi:k3 --gate`, `pnpm kpi:k6 --gate` | TIMPCO, TIMPCP, TIMPF |

The two speeds are targets, not measurements; the first run of each decides whether they are kept or
corrected with a line in the report. Acceptance of every track:
`pnpm accept:run --only verify,check:selftest --strict`.

## 10. What others may rely on, and what is assumed

- `setRecordOwner` for later parts ("hand over all records of a person who leaves" would be one):
  each new caller changes the pinned list and gets a review.
- `packages/server/src/kept-files/` for any job that attaches files for a person.
- `intake.setup.ops` and `proposeSetup` for any other source of a set-up.
- TIMPD (following a platform): after a first load, owners are not changed again.
- Runs of these kinds that stand still are found by core's daily sweep as any other (core 5.4).
- T12I (erasing a person): `intake_people` and `intake_files` hold names and addresses; its list of
  tables gets both.

Assumed of unbuilt tracks: `savePlan`, `ownProject`, `needs`, `RunView` and the ledger of TIMPS1; `settleRun`, `writtenBy` and TIMPS's `prepareRow`; the readers' zip rules of TIMPR;
`IntakeSource` of TIMPV1; `intake_source_info` as core has it. Each track's first step reads them again and names differences. If a
place for the one added call is missing, the step stops and reports.

## 11. Corrections

1. **`part-40.md` section 5**: TIMPC and TIMPF become eight tracks (P1), 62 steps instead of 16.
   TIMPC needs TIMPS1, not TIMPS. Three tracks need nothing unmerged.
2. **Section 10, "never a role"**: a new record type needs the rule the builder adds (P10).
3. **M10, "a text field when the feature is missing"**: that is a configuration change too (P11).
4. **M10, core C13 and correction 5**: the owner is changed after the load by TIMPCO's function.
   `source_owner` of the link stays the one lasting place of the
   source's owner (C13); `intake_waiting` is only the list of what is still to do. The text of the link
   is not read, since it is a cell and not the person's key.
5. **Section 7**: `4010` is `intake_setup`; `intake_people` is `4011` with `intake_waiting`; `4012` is
   free.
6. **Company settings**: `main` has a place for the look only (P24). `needs` of TIMPCW: T14E, TF14.
7. **TIMPS1**: `people` and `files` stand in the check on `kind` of `4000` (core as of 3da415846).
8. **Section 14.3**: `IntakePlan` gets the optional `files`; `attachment` stays impossible for a
   mapped column.
9. **The CRM template** has no attachment field (P22). Adding one to the template would help every
   new customer; that is for the owner of `templates/crm`, not part 40.
