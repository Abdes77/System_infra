# Part 40, preferences, people and files: independent review of the design

What was reviewed: `docs/design/part-40-settings.md` and the specs TIMPC, TIMPCO, TIMPCB, TIMPCP,
TIMPCW, TIMPF, TIMPFB, TIMPFV, first at `f86073f4`, then at `57e40d3eb`, which took in the names of the
reviewed core. The reviewer did not write them. Code was read on `main` at `25c73fd5`; file and line
numbers are of that commit. Sister designs: the core as reviewed (`3da415846`) and the sources as
reviewed (`54c24965`). Only documents were changed. **No test, build or `pnpm verify` was run**: there
is no code yet, and every statement comes from reading.

"Design" is `part-40-settings.md`; the section in brackets is where the repair stands.

## 1. Verdicts

**TIMPCO: start with these changes.** The function is needed, but not as specified. The CRM's sales role
changes only records it owns (`templates/crm/objects/roles.json:213` and following), so imported records
would stay locked for the people who work on them, and nothing in the store sets an owner after
`create`. As specified, though, it opened a right that nobody has today (finding 1). Built differently:
it hands over only a record the caller made **and** still owns. The import needs no more (P15), and then
no person can take a record or move somebody else's. One added function is almost all: it needs parts of
`write.ts` exported to a sister file, one line in `index.ts` and four clauses.

**TIMPFB: start with these changes.** The kind of its own, the move to `attachment` only at the moment
of attaching, and the fetch through the gate are right. Two gaps had to be closed first: scanned bytes
could be replaced by unscanned ones (finding 2), and `fetchLink` left open what the gate does not check
(finding 3). Both are now written out step by step in 4.2.

The others: TIMPC, TIMPCP, TIMPF and TIMPFV start as repaired, when their needs are merged. TIMPCB goes on,
with the lines of section 3. TIMPCW waits for T14E and TF14, as its spec says.

## 2. Findings, sorted by what would be lost

**1. `setRecordOwner` with "exactly the rights of update" gave access that did not exist.** `update`
asks the rule on the row before and after (`packages/records/src/store/write.ts:414`, `:465`), but it
never changes the owner: the only writer of `owner_id` is `create` (`write.ts:293`, `:318`). Many rights
hang on that column. A person who may change every record but delete only their own could have made
themselves owner and deleted. They could have taken a record from a colleague who sees only their own,
or given a third person reading, history and files. Link rules (`via`) carry it on to linked records.
Fields locked for the person did not stop it, because the owner is no field. The guard, P15, stood only in the caller.
Changed: `created_by` and `owner_id` of the stored row must be the actor, else `ForbiddenError` (P13,
P15, 6a; Q40.501; attack cases 71 to 74; the oracle of K2). What remains is stated in P13: the new owner
gets what their role gives an owner, also on linked records.

**2. `keepBytes` could put unscanned bytes under a clean file.** The place in the object store follows
from tenant and file id, and the design let the caller repeat the call under an id "already stored".
A repeat after the scan, or with the id of somebody's attachment, would have replaced bytes that were
judged. Changed: the row first, bytes only while that row is this person's own `intake_file` in
`uploading`, everything else `taken`; size and hash compared before the scan, as uploads by hand do (4.2;
Q40.547, Q40.548; cases 75 to 77).

**3. `fetchLink` relied on the gate for things the gate does not do.** `checkUrl`
(`packages/egress/src/check.ts:50`) covers scheme, user name, IP numbers, port, private names and hosts;
the request pins the address it looked up. But a policy takes patterns such as `*.example.com`
(`check.ts:94`), no path is compared, no status is judged, so an error page or a part (206) would have
been "the file", a time above 15,000 ms throws (`check.ts:10`, `:111`), and `EgressError` carries host and
path, which would have put a signed address into a log. `LinkRefusal` was named and never defined.
Changed: seven steps in order, the type, its mapping to the codes of a skip (4.2, 5.5; Q40.552, Q40.553; cases 78 to 80,
82). "An address found in customer data is never fetched" means: TIMPF never fetches at all; TIMPFB
fetches only on a host its caller names as a constant; TIMPFV treats the link in a platform's answer as
data too, and a storage host where customers have their own place needs a path prefix.

**4. A new record type needed a grant that is not enough.** The builder gives the new rule only to roles
with `customize` (`addTypeOps`, `packages/builder/src/schema-editor/model.ts:203`). A person with
`config.edit.roles` alone would have made a type they cannot open, and T12D's check would refuse the
publishing (`exceeds_own_rights`). Changed: `customize` (P10, 4.3; Q40.519); line 3 for TIMPCB.

**5. Two new types in one set-up would have lost the rule of the first.** An `update` replaces the whole
body. `addTypeOps` called once per type with the published roles gives two updates of the same role, and the
second drops the first type's rule: nobody could import into it. The same holds for a field that gets
options twice. Changed: at most one update per object (P10, 4.2); line 1 for TIMPCB.

**6. Files that never end.** The scanner may never answer; an upload by hand gives up after 24 hours
(`packages/server/src/jobs/file-jobs.ts:48`), but that job looks only at attachments, so these files
would have waited for ever. Changed: `failed` after 24 hours, reason `scan_failed` (4.2, 5.3, 5.4; Q40.548, Q40.564). A refused
attaching called only `takeBack`, while case 65 demands "bytes gone": now `dropKept` follows (5.3).

**7. `intake.joined` would have found nobody.** The payload of `member.add` is `{ id, userId }`; `id` is the
membership, while `tenantMember` takes the user. Changed (4.5; Q40.535).

**8. A key taken by a field the person does not see.** `proposeSetup` may not name it (case 57), so the
proposal would have chosen the same key and publishing would have failed without a reason the person can
understand. Changed: keys are chosen in `setupOps` from the whole published configuration (5.1; Q40.519);
line 5 for TIMPCB.

**9. Importers who can hand nothing over were not told.** Whoever may change only their own records is refused
on every owner, rightly. The list says it now before the load (`mayHandOver`; 5.2, 4.3; Q40.530).

**10. What the hand-over costs was not said.** After it an importer who may delete only their own records
cannot undo those records (`forbidden`), and the org unit a type fills from the creator stays the
importer's, so a rule on it does not follow the new owner. Changed: both stated (5.2).

**11. A look needs the feature `builder.theme` too** (`packages/server/src/procedures/builder.ts:144`). Without it the whole call
is refused. Changed (4.3; Q40.519); line 4 for TIMPCB.

**12. One speed target could not be tested.** 1,000 files of 200 KB are 200 MB, and an uploaded bundle has at
most 25 MB (core, C16). Changed: from ten bundles. The practical ceiling, about 500 MB of files a project, is
now a line for `docs/HUMAN_TODO.md` (8, 9; TIMPF).

**13. The storage limit refuses nothing where the limits only observe** (`packages/server/src/limits/quota.ts:253`).
`storage_full` then never comes. Stated in P23; tests must switch to `enforce`.

**14. The owner change does not show in the record's history**, because an entry without a changed field
is left out there (`entryOf`, `packages/records/src/store/history.ts:262`). It is in the audit log, with old
and new owner. The design says so in section 7; this is right and needs no change.

### The words `people` and `files` in the check of migration `4000`

**The request is right, and it is settled.** The constraint is core's to write once; a word nobody uses yet does
no harm; two later migrations that each drop and add it could take each other's words away. The reviewed core
(`3da415846`) has all nine words in `intake_runs_kind_check`, and TIMPS1's branch has merged it, though it
had not written `4000` when this was read. So `4012` and the first lines of `4020` are removed from
the design and the specs (3, P18; Q40.528, Q40.557). The first step of TIMPCP and TIMPF looks once more.

## 3. Lines for track TIMPCB

Its spec was not changed. To be passed on:

1. **At most one `update` per object over all batches.** One update per role holds the rules of all new types;
   one per field all its new options (stages and tags together). Test it with two new types and with one field that gets options
   from two wishes. (Q40.512, Q40.513)
2. **The label field.** `addFieldOps` also sets `labelFieldId` of a type that has none, on its first text,
   e-mail, phone or address-of-a-page field. Send it as one update of the new type, after its fields. The shared
   expected file covers it. (Q40.512)
3. **Grant `customize` for a new type**, not `config.edit.roles`; a set-up without a new type changes no role
   and does not need it. (Q40.514)
4. **The look**: `setupOps` also returns the features needed: `builder`, and `builder.theme` for a look. It sends
   `add` when no theme is published and `update` of the published one otherwise. (Q40.512, Q40.514)
5. **Keys are chosen in `setupOps` from all of `live`**, fields hidden from the person included. `proposeSetup`
   gets only what the person sees; it names no hidden object and gives no reason for a number added to
   a key. (Q40.509, Q40.515)
6. **`config.objects` cannot be judged from the inputs of `setupOps`.** It counts the objects of the workspace's own
   configuration, not `live`. Leave the limit to the builder, or take an optional number. (4.2)
7. **`setup.json` is handed in as data.** `packages/server/src` loads nothing from `templates/crm` today. Use the
   same way as TIMPP for its template file; not a second loader. (Q40.511)

## 4. Attack cases that were missing

Added to section 6 of the design: 71 to 74 (owner), 75 to 77 (keeping), 78 to 80 (fetching), 81 (names in a
bundle), 82 (links in a platform's answer). They are named in the specs of the tracks that write them.

## 5. What was checked and holds

- **The builder's path.** The shapes of the draft operations (`packages/config/src/contract.ts:633`), 200
  operations a call, the prefix `x_`. The client calls `builder.*` itself, so every feature, grant and check
  applies; an open draft gives no operations; `expectedRev` and `baseVersion` catch one made meanwhile.
- **Invitations** go only through `members.invite`: grant, seats, 50 a day, and with T12D nobody above their own rights.
  No role is proposed. A person gets records only when the importer marked them, by an address
  compared as the product compares addresses. An import gives nobody a role.
- **Attaching.** `claimFiles` takes a released file only from the saving person and only when free. `files.*` and
  `files.sweep` ask for the kind `attachment`, so an `intake_file` is out of their reach.
- **TIMPCW.** `money.entities.update` exists only on T14E's branch, `languages.settingsSet` only in TF14's spec.
  "Needs T14E, TF14" is right; `main` has a place only for the look.
- **Template data.** The fields named for `setup.json` exist in the template; it has no attachment field.
- **No CRM word** goes into `packages/`, no screen is built, tests and migrations 4010, 4011 and 4020 collide with nothing.
- **The specs** meet the brief: requirements that a test decides, steps with a proof, needs, KPIs with a command,
  an independent review where rights or outgoing requests change. TIMPCB has none; that is acceptable, since it applies
  nothing and TIMPC's review reads its role updates again.

**Files that unmerged work changes too.** No track edits more than an added line in them:

| Branch | Same files | Effect |
| --- | --- | --- |
| T12D | `records.md`, `permissions.md`, records `index.ts` and `contract.ts` | TIMPCO adds clauses and one line; `store/write.ts` is not touched by T12D |
| T14E, TS10A | `records.md` | other clauses |
| TINB2 | `records.md` §6.8, `files/complete.ts`, `store/attachments.ts` | §6.8 is changed by both: whoever merges second keeps both sentences; TIMPFB edits none of its files |
| T13E | `procedures/builder.ts` | not edited here |

## 6. What could not be checked

- Which hosts the platforms use for files. Nobody has looked; TIMPFV's first step does.
- What TIMPS1, TIMPS, TIMPR and TIMPVW will really merge. The names are those of the designs.
- Whether 10,000 owners or 1,000 files fit in 20 minutes. Both are targets, not measurements.
- The final form of T12D, T14E and TF14.
