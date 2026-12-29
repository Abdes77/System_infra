VERDICT: repairs needed
Reviewed: 64786c4f0391e9303f8da76d368c827004dbd612
Model: fable

# T20B: the one independent review on Fable, before the merge

Scope read: the 115 files the track's own commits changed (`git log --first-parent --no-merges`
from the plan commit `0ba89f2a1`), and the merge's own decisions in `git show --remerge-diff
41d03b036` for `packages/config/src/resolve.ts`, `src/server/loader.ts` and
`packages/server/src/files/held.ts`. Also read, because the track's code stands on them:
`packages/records/src/store/{computed,attachments,commands,guard,filter-check}.ts`,
`packages/records/src/formula/classify.ts`, `packages/records/src/model/values.ts`,
`packages/db/src/write-path.ts`, `packages/server/src/auth/instance.ts` (acceptance).

Ran: 13 of the track's suite files at HEAD, 5,151 tests, all passed (the portal and delegation
matrices, `cover`, `portal/{ways-in,writes,access,records,files}`, `portal-users-roles`,
`isolation/portal-data`, `config/portal-access`, `portal-resolve`, `workflows/portal-roles`).
Ran five scratch cases of my own on a tenant built like `ways-in.test.ts` (three portal roles, two
companies, an office clerk); the file was removed from the repository and is kept at
`/tmp/claude-0/s/647614242345/scratchpad/fable/zz-fable-scratch.test.ts`, its output in `run2.txt`
and `run3.txt` beside it. The full `pnpm verify` was not run, as told.

T20B-F4 (= F6) and T20B-F5 were not proven again, as told; MUST-1 and MUST-2 say what their repair
must cover.

Examined:

- Point 1, every place roles are read: read every `getUserRoleIds(`, `rolesOf(`, `roleIdsOf(`,
  `heldRoleIds`, `liveRoleDef(` and every SQL on `user_roles` and `role_ids` outside tests. `rolesOf`
  defaults to `members`; `loadAccess`, `resolve`, `tenant-admins.ts`, `access-explain.ts`,
  `workflows.start`, `workflows/principal.ts` (`role_gone`), `publish-check.ts`, `steps/notify.ts`,
  `members.setRoles`, `members.invite` and both acceptance hooks (through `delegation.uncovered`,
  default audience) leave portal roles out; `loadPortalAccess` asks `portal`; `any` is used only to
  compare (`delegation.ts`, `role-compare.ts`, `viewedRoles`). No place found that gives a member a
  portal role or the reverse.
- Point 2, where `portalRecord` and the role ids come from: `rpc.ts` reads only the `erp_portal`
  cookie and the host, `readPortalSession` reads the row in the tenant of the host, `withPortalAccess`
  never gets the request, no header is read anywhere under `portal/`. Found nothing.
- Point 3, `covers`: read `packages/permissions/src/delegation.ts` and `packages/server/src/delegation.ts`
  whole, and `judgedRoles` of `portal-users.ts`. With `linked` every rule with a variable or `via` is
  held only by an unconditional rule; the actor's roles are member roles only, so the equal-body
  shortcut never applies to a portal role; two roles, a group of rules (named actions, `export`,
  fields through `fieldProbe`) and the order of giving all end at "the giver holds each part without
  a condition". Added, removed, a new address, a changed or emptied record: all judged under the lock
  with the published version checked. Found no way around it; see the residual on a later publish.
- Point 4, deny by default: pages, items, groups and views drop without a held portal role
  (`showsTo`), data sources are absent, `roles` are the held ones, grants all false, features cut.
  Not so for fields (SHOULD-1), and `portal.config` carries office text (MUST-2).
- Point 5, cache keys: `resolvedKey` holds tenant, version, audience, features and held roles;
  `heldRolesOf` keys by audience and ids per stack object; the linked record goes only into the
  policy, which is not kept; the portal store gets no shared totals. Found nothing.
- "I manage members and see no invoices": read the code paths for one role, two roles, my own
  address, a record linked or unlinked, a role taken and given back; each is refused by `covers`
  with `linked` or by `unknown_record`. `enable`, `disable`, `remove`, `sessionsEnd` and a change of
  name judge nothing and give the caller nothing. A role published later by somebody else: residual.
- "I am a member with a portal role's id in my row": every reader drops it (point 1); the track's
  cases `a portal role in user_roles` and `opens a workflow button` passed.
- "Portal user of X reaches Y": ran S1 (an own order made out of reach, then pointed at Y's account:
  `NOT_FOUND`, Y sees nothing), S2 (a record rule over a reference tells about Y: MUST-1), S4 (an
  error text tells which record types exist: MUST-3). Id, filter, sort, total, label, cursor and file
  id: read the store's rules and the track's cases, which passed. Computed value: F4, MUST-1.
- "What the portal tells about the tenant": ran S3 (the whole `portal.config` of a customer) and S5
  (the large-list guard). Formula text and role conditions: MUST-2. Record types: MUST-3. Counts:
  SHOULD-2. No plan, limit, member name, other role, view or page of others found.
- "What starts when a portal user writes": read `triggers.ts` and `principal.ts`. A workflow that
  runs as the writer does not start (`tenantMember`), with or without a filter and for `deleted`; a
  service-role workflow runs with its role; notifications go to members only. The change for members
  (a member removed before the event is handled starts nothing, where a failed run was recorded
  before) is harmless.
- "What can I send that is believed": header, other app's cookie, `scope`, `vars`, preview header,
  request id: none is read for access; the track's cases passed.
- "Between two steps": read the pre-commit check (`portal/access.ts`) and `commitChange`: the actor
  object keeps its identity through `withCommand`, the check runs after `authorize` in the write's
  transaction with `for share` on user and session. A publish between check and write: residual, as
  the threat model says.
- "What becomes true on null": `ne`, `not` and `empty` over a null `user.portalRecord` are true; a
  rule that names it is strict in `covers` for member and portal roles alike, and a preview as portal
  roles is cut to the member's own policy. Found nothing beyond the residual the threat model names.
- "The thirty-second cache": only the tenant's features and limits (and a member's own roles for
  their own requests); the threat model says so. The portal user's row and the published version are
  read at every request.

MUST-1: What the store calculates as the system reaches a portal user in three ways, and the repair
of F4 must close all three, not only the lookup.
(a) A stored computed field (`save` or `job`) that reads through a reference: F4, known.
(b) A stored rollup: the same class; read only, not run.
(c) A record rule that reads through a reference: `checkRules` loads its inputs with `systemReader`
(`packages/records/src/store/computed.ts:1539-1547`), so whether a save passes tells about a record
the writer may not read. Ran S2: rule on the order `ISBLANK(x_second) OR LEN(x_no) <=
LEN(x_second.x_name)`; the office points `x_second` of Ann's order at company two; Ann, who gets
`{}` from `records.labels` for that account, updates `x_no` with 20, 12, 11 and 10 characters and is
answered `rule_failed`, `rule_failed`, 200, 200: she now knows the name has 11 characters. With a
rule such as "amount not over the customer's credit limit" she reads the limit by halving, also the
one hidden from her own role on her own account.
Who: any portal user who may update a record that holds such a reference; for another company's
record the office must have set the reference (the portal user cannot, `references.ts` holds: S1).
Smallest correction, in one place each:
1. One function beside `effectivePolicy` (`packages/records/src/formula/classify.ts`), for a portal
   policy: before the fixpoint, every computed field whose plan is not `read` mode and whose
   `readsOf(plan).types` is not empty (a path through a reference, or a rollup) joins `hidden` of its
   type; the fixpoint then hides what reads it, at any depth and on any type. A field may stay only
   where it is provable that the reader reads every record on the path (one step through the single
   `via` field of a read rule without its own `when`); otherwise hidden. Use it in
   `packages/server/src/portal/access.ts:61`, in `packages/config/src/resolve.ts:737` when the
   audience is `portal` (so the field, and a page or view naming it, is not in `portal.config`), and
   for the policy of a preview as portal roles in `loader.ts`.
2. For a portal store, a rule whose plan reads another record is evaluated with the writer's own
   reader; an input the writer cannot read is `rule_error`, whatever the hidden value is.
Sibling paths looked at and found closed: computed fields of `read` mode (loaded through the
caller's own store), defaults (own sent values only), labels (through the target type's policy; a
hidden label field gives `''`, so the repair covers a label that is such a computed field), file
names (only through a readable record and a visible field), sort, filter, group and measure on a
hidden field (`unknown_field`; today they are a second way to read the F4 field, closed by hiding
it), change feeds (none on the portal).
Test: S2 as a case of `ways-in.test.ts`: the four updates get one answer; and for (a) and (b) the
field is absent from `get`, `list`, `computed` and `portal.config` and is `unknown_field` in a
filter and a sort.

MUST-2: `portal.config` hands a customer text the office wrote for itself (F5, known; this is the
list the repair must cover). Ran S3: Ann's configuration holds the rule text of the order type,
`"check": "ISBLANK(x_second) OR x_second.x_name <> \"Company two\""`, the name of another customer.
`packages/config/src/resolve.ts:183` passes a field's `computed`, `defaultValue`, `showWhen`, number
pattern and `tags` on, `:191` keeps `check` of every rule, `:111` gives the `when` of a role's rule
when it names no variable (S3: the delete rule as written).
The portal must not get: the formula of a computed field (a mark that it is computed is enough; the
value comes from the server); `check` of a record rule (`id`, `message` and a visible `fieldId` stay,
the server checks); the formula of a default (the server applies it at a create); the `when` of a
role's rule (answer `opaque: true`, as for a rule with a variable: an office condition may hold ids
or names of other customers); a field's `tags`. `showWhen` is needed to draw a form and reads only
fields the role sees: it may stay if `configuration.md` §5.13 and the threat model say so. A view's
filter and a page's formulas stay: they name a portal role, so they were written for the portal.
Smallest correction: in `resolveType` for the audience `portal`, and the clause §5.13.
Test: in `packages/config/test/portal-resolve.test.ts`, the JSON of a portal configuration holds
none of these members and none of the literals of a stack that has them all.

MUST-3: A refusal tells which record types the workspace has. Ran S4: for a type the portal user's
roles do not name, `records.list`, `totals`, `get` and `create` answer `403 FORBIDDEN` and `labels`
and `computed` answer `200 {}`; for an id that is no type all six answer `404 NOT_FOUND`. The types
of a template have the same ids in every tenant (`templates/crm/objects/lead.json`:
`0190f200-0000-7000-8000-000000036003`), so a customer learns which templates and types their
supplier uses. Low, but an answer that differs.
`packages/server/src/portal/data.ts:98-140` (each handler hands the type id to the store, whose rule
is permissions.md §3.1).
Smallest correction: in `data.ts` and `fileAccess`, a `typeId` without an entry in `policy.types`
is answered `NOT_FOUND` before the store is asked.
Test: S4 as a case of `access.test.ts`: the eight record procedures and the two file procedures
answer a type of another role and an id that is no type alike.

SHOULD-1: Fields are not deny by default, and the threat model reads as if they were. A field
without an entry in a role is visible (permissions.md §1.4), so a field the office adds to a type a
portal role reads ("internal remark") is in `portal.config` and in every row of the customer at
once, on no page. S3 shows it: the role names no field and all five are answered. The design chose
this (2.9), so it is no fault of the code; PR-10 says "deny by default: only what names a held portal
role is answered". Smallest correction: say it among the residual risks and in PR-10, and warn in the
field editor when the type is read by a portal role; a later part may make fields of a portal role
an allow-list. The same paragraph should say that the key and the name of a held role are told to
its holder.

SHOULD-2: The portal tells how large a type is, and PR-10 says it does not. Ran S5: with the type's
live count at 60,000 a `records.list` with a filter on a field without index answers `422
QUERY_LIMIT FILTER_NOT_INDEXED` to a customer who reads two orders; at 10 it answers 200. The count
is the tenant's, not the reader's (`packages/records/src/store/guard.ts`). Read, not run: `not_unique`
answers whether a value the asker chose exists anywhere in the type; the residual says "never which
or whose", but the asker knows which value they sent. Smallest correction: name both in the
residual risks; a unique field a portal role may write deserves a warning in the role editor.

SHOULD-3: Unproven, read only: `references.ts` judges `reference` and `multiReference` fields; a
`user` or `orgUnit` field a portal role may write takes any well-formed id
(`packages/records/src/model/values.ts:105`). A portal user who knows a unit's id could file their
record into a unit and so decide which members read it by their unit rules. Smallest correction: a
case that shows what the store answers, then either the same rule as for references or a line among
the residual risks.

Residual risks:

- A role that is widened by a later publish is held by whoever holds it then; the publisher is
  judged (`roleDelegationIssues` with `linked`), the earlier giver and the holders are not. The same
  holds for members, and there is no way to judge a holder at a publish without a list of who gave
  what. Accepted.
- An id in `portal_users.role_ids` whose role was removed gives the role back when a portal role of
  that id is published again (an object's id is the client's to choose). The publisher must cover
  that role without conditions, and could have changed the role itself to the same effect. Accepted.
- The value of a visible reference field is returned as stored, so a customer sees the id of a
  record of another company that the office named there (permissions.md §3.7), and nothing else of
  it once MUST-1 is repaired. Accepted.
- A read that began before a change may finish; a write is judged by the roles as they were
  published when the request began; features and limits are kept 30 seconds. All three are in the
  threat model and I found them as written.
- A workflow of a service role acts for a portal user's write with its role's rights, and may copy
  into the record what that role reads. It is the office's automation and was published by somebody
  who covers the role. Accepted.

## Repairs checked

Read: `git diff 64786c4f0391e9303f8da76d368c827004dbd612 4e8d4b7b1a8a81df490e82fc43af697525448c5f`
(product code whole: `packages/config/src/portal-policy.ts`, `resolve.ts`, `server/portal.ts`,
`server/loader.ts`, `workflow-check.ts`; `packages/server/src/portal/rules.ts`, `access.ts`, `data.ts`,
`references.ts`), `autobuild/reports/T20BS09b.md`, and the working tree's review changes
(`T20BS09b.review.md`, three test cases, permissions.md §1.7 (d), the threat model).
Ran, on the working tree: the seven repaired server suites and all of `packages/config/test`
(67 files, 1,793 tests, all passed, the golden file of a member's configuration among them); my
scratch cases S1 to S5 again and three new ones, N1 to N3 (removed from the repository; kept at
`/tmp/claude-0/s/647614242345/scratchpad/fable/zz-fable-scratch-2.test.ts`, output `run4.txt`).

REPAIRS: approved

Second check, of the repair of T20B-F21 in the working tree on top of `4e8d4b7b1` (the first check,
below, did not approve, for T20B-F21 alone). Read `packages/server/src/portal/rules.ts` whole, the
changed clause permissions.md §1.7 (d), the threat model and the section "Repair after the Fable
check" of `T20BS09b.review.md`. Ran the six changed suite files (207 tests, all passed) and four
scratch cases A to D, once as the code is and once with `onlyReadableRules` switched off by a mock,
to tell the store's own answers from the new ones (removed from the repository; kept at
`/tmp/claude-0/s/647614242345/scratchpad/fable/zz-fable-scratch-3.test.ts`, output `run5.txt` and
`run6.txt`).

- **T20B-F21: repaired.** A (N2 again): with the cost hidden, the prices 100, 10, 40, 36, 37, the
  stored 50 sent back, an emptied price and a price sent beside a name all answer `rule_error`; a
  create with and without a price too; a write of the name alone is judged and answers 200.
- **My ways around it, all closed.** B: the rule compares a price the role cannot write with a
  floor calculated from the hidden cost and a bonus the role may write; four bonuses all answer
  `rule_error` (the reading goes through computed fields of the record however deep). Read in the
  code: a default that takes a sent field at a create; a create that leaves the field out; the
  clock; `updatedAt`, `updatedBy`, `version`; a reference the writer can empty by a deletion; a
  stored field made of other records. Each counts as moved, and the rule is refused. With the mock
  the same writes answer 200 or `rule_failed`, so it is this check that closes them.
- **The role's own condition.** C: an update rule "price not below cost" with the cost hidden: the
  prices 100, 10, 37 and 36 all answer `FORBIDDEN` (200 for 100 with the mock). The read rule, the
  delete rule and the branches of a link rule are looked at in the same way.
- **Nothing an ordinary role needs is refused by it.** D: the role of design 2.11 (`account eq
  user.portalRecord` on read, create and update) with the link shown, read-only and hidden: with the
  link shown a ticket for the own company is created; with it read-only or hidden the create is
  `FORBIDDEN`, and it is so with the mock too: the store drops a value the role may not write, so
  the role's own rule fails, as before this track's repairs. The new rule does not fire, because the
  comparison names one field and that one is locked. An update of the text of a ticket of the own
  company answers 200 in all three, and the customer role that writes through the link creates and
  updates as before. A tenant that hides the link and wants customers to make tickets needs the link
  rule (`via`) with the link shown, or a default; that is no finding of this check.
- **The signal of a rule: accepted.** A write that sends nothing of a rule tells whether the rule
  holds on what the office stored. The writer cannot change any input of it through the portal
  (every write that sends one is refused, and what moves unsent refuses the rule altogether), so
  asking again gives the same bit; and a member's write is judged by the same rule, so the stored
  values nearly always pass.
- **The signal of a role condition: accepted.** Whether a condition on a hidden field holds shows
  in whether a write is allowed or a record is listed; that is what such a role rule is for. C shows
  the same bit for a comparison of a hidden field with one the write does not send (name only: 200
  on the record priced 50, `FORBIDDEN` on the one priced 5). It is one bit for each record and each
  comparison, the writer cannot steer it, and repeating it tells no more, unless the office itself
  changes the price over time. The threat model speaks of "a hidden field alone"; a later step
  should add this case to that sentence. Not a reason to hold the merge.
- **Members: untouched.** The only product file changed is `packages/server/src/portal/rules.ts`,
  called from the portal store's pre-commit check alone.
- **The price,** as the threat model says: a type with such a rule cannot be created by a portal
  role that may write a field the rule reads, and no write may send that field. That fails closed.

### First check (before the repair of T20B-F21), kept as history

The verdict then was "not approved". One thing was still wrong, and only this one: the oracle of
MUST-1 (c) was closed for other records and left open on the record itself (T20B-F21). Everything
else was approved as it stood. T20B-F21 is repaired since; see above.

- **MUST-1 (a), (b), F4: repaired.** `portalPolicy` hides every `stored: true` field (the only
  stored fields that read other records, `formulaMode`) unless each type on its path is read without
  a condition or a link rule, and a formula that cannot be read is hidden: fail closed.
  `effectivePolicy` follows it on every type. It is applied in all three places: the store's policy
  (`loadPortalAccess`), the configuration (`resolve` for the audience `portal`, so also what §5.9
  cleans from pages and views), and a preview as portal roles (the policy in `loader.ts`, the drawn
  types and the draft's own fields in `resolve`). The exception for a total over the record's own
  lines is sound: the parent has no link rule, the lines are read through the very field the total
  walks back, without a branch condition, so whoever reads the parent reads every line counted.
  The provable case I allowed (one step through the role's own link) stays hidden, which is stricter.
- **MUST-1 (c), other records: repaired.** S2 again: 20, 12, 11 and 10 characters all answer
  `rule_error`. N1: the stored reference sent back answers `rule_error` long or short; emptied, the
  rule is judged. The check runs in the write's transaction after the permission, keeps its actor
  through `commandId`, and does not believe a sent value for a field the role may not write.
- **A rule with a total over records the role is not known to read all of always refuses:** right.
  The answer is the same for every record and every value, so it tells nothing of the data; it tells
  that such a rule exists, which `portal.config` tells too (its id and message). For a rule that
  follows a reference the refusal depends only on whether the writer reads the record named, which
  `records.labels` already answers. No new signal found.
- **Open at the first check, repaired since: T20B-F21, not accepted as a residual risk.** N2: the order has a cost hidden from the customer's role
  and the rule "price not below cost". The office sets the cost to 37; Ann, whose rows and
  configuration hold no cost, sends prices 100, 10, 40, 36, 37 and is answered 200, `rule_failed`,
  200, `rule_failed`, 200: she has the exact cost in five writes. This is the reading by halving
  that MUST-1 names, on a field her role hides. I called a refusal that tells a record type exists a
  MUST; one that tells a hidden value cannot be a residual risk. That the same holds for members
  (records.md §6.9) was accepted for colleagues, not for customers, and nothing warns the office
  when it writes such a rule. Smallest correction, in `packages/server/src/portal/rules.ts` only: a
  rule that reads a field hidden from the writer (`readsHidden`, already asked for rules that read
  other records) and also reads a field of the record the writer may write, directly or through a
  computed field of the record, is `rule_error`: always, or at least for a write that sends such a
  field (at a create, one that takes a default counts as sent). A rule whose inputs the writer can
  all not write stays the store's: they cannot steer it. The price is the one PR-12 already states
  for references: the tenant shows the field, or locks the compared field for the portal role. Then
  permissions.md §1.7 (d), last sentence, and the residual risk say so. Test: N2 as a case of
  `ways-in.test.ts`: the five prices get one answer; a write that sends no input of the rule is
  judged as before; a member is answered as today.
- **T20B-F22: accepted.** A shown reference field names its target type. The field itself, with its
  name, already tells that the workspace keeps such records, and its values are their ids; the role
  can hide the field. A customer cannot ask about a type no shown field points at.
- **MUST-2, F5: repaired.** N3 and S3: no check text, no formula, no default, no tag, no `when` in
  Ann's configuration; a rule keeps `id` and `message` with an empty `check`, and a rule that reads
  something hidden is not listed at all. `showWhen` stays and is said in §5.13 and the threat model.
- **MUST-3: repaired.** S4: all eight record procedures and `files.info` answer `404 NOT_FOUND` for
  a type the roles allow nothing on, as for an id that is no type.
- **SHOULD-3: repaired.** Read `references.ts`; the new case passed.
- **SHOULD-1 and SHOULD-2: enough for the merge.** Both are now said plainly in PR-10 and the
  residual risks, and S5 behaves as written there. The two warnings are screens and are handed on
  as T20B-F19 and T20B-F20; they should be built before a tenant opens a portal to real customers,
  since no tenant reads the threat model.
- **Members: unchanged.** Every changed line of `resolve.ts` and `loader.ts` acts only for the
  audience `portal` (the schema now handed to `resolveTypes` in a preview is the one its default
  made before); the pre-commit check returns at once for an actor that is no portal store's; the
  rest is under `portal/`. All of `packages/config/test` passed.
- **What the repairs opened:** nothing found. Tried: a sent value for the rule's reference (N1), a
  type id in every procedure (S4), the reference rule again (S1: `NOT_FOUND`, the other company sees
  nothing). The moment between the rule check and the store's own judgement is in the threat model.
