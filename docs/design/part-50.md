# Part 50: inspection and preparation

Design of 23 December 2026 (chain D). What the owner wants is `docs/REQUIREMENTS.md` section 24; it wins over this page. The tracks are `autobuild/tracks/part-50.json`, their specs `autobuild/specs/TPREP<n>/SPEC.md`. Requirement ids are `Q50.<n>`, KPI ids `KPREP<n>`, migrations 5000 to 5099. Facts about code are of `main` at `7e474636`; code on a branch is named with its branch.

<!-- Sections 1 to 4 and 6 onwards follow; section 5 was published first because other designs wait for it. -->

## 5. The neighbours: what they may rely on, and what part 50 needs

`c` is a change that is already open, with the members of part 54: `{ tx: TenantWriteTx; db: TenantDb; schema: SchemaView; store: RecordStore; actor: Actor }`. A function that takes `c` writes its rows, its audit entry (`writeAuditEntry`) and its events (`writeEvent`) in the caller's transaction. A function that takes `ctx` (`{ db; store; features; now }`) only reads, with the rights of the person in `ctx`.

### 5.1 Answers to part 54 (also for parts 52 and 55)

| Id | Answer | What is built |
| --- | --- | --- |
| **A50-1** (TPREP1) | **Yes**, with one difference: a checklist hangs on any record, but it is **not a record type**. It has tables of its own and no roles of its own: who may read a record it hangs on may read it, as with comments | The three functions as asked, form below |
| **A50-2** (TPREP2) | **Yes**, exactly as asked, with more in the answer. `stepId` is the id of the step on the card, not of the template. A step of a process template may name a job template (`workTemplateId`) | `finishStep`, and its opposite `reopenStep` |
| **A50-3** (TPREP4) | **Yes**: one general mechanism, in the form asked for, plus `output`, `files` and `maxDays`. TPREP4 now holds the mechanism only and needs neither a unit nor T20D, so TWRK7, TSHO4 and TRNT3 wait for little | `defineLinkAction`, `createActionLink`, `revokeActionLinks` |

Why a checklist is no record type. A role is given rights per record type, and no rule of today can say "whoever may read the record it hangs on" when that record can be of any type: the general list of records would show checklists of units a person may not see. A record type also reaches a workspace only through its template, which waits for an answer of part 48 (A48-54-1). With its own tables it works in every workspace.

```ts
// packages/server/src/checklists/index.ts (TPREP1)
export interface Subject { typeId: string; id: string }                       // a record: type id and record id
export function startChecklist(c, i: { templateId: string; subject: Subject; fillerId?: string }): Promise<{ id: string }>;
export function checklistOf(ctx, id: string): Promise<ChecklistView | null>;   // null: unknown, or none of its records readable
export function checklistsOn(ctx, subject: Subject): Promise<ChecklistHead[]>;
export function lockChecklist(c, i: { id: string; by: Subject }): Promise<{ version: number }>; // refuses not_complete; after it nobody changes it
export function attachChecklists(c, i: { from: Subject; to: Subject }): Promise<{ count: number }>;
export function addChecklistPhotos(c, i: { id: string; itemKey: string; files: { fileId: string; takenAt: Date | null }[]; linkId: string }): Promise<void>;
export interface ChecklistView {
  id: string; templateId: string; templateVersionId: string; title: string; subjects: Subject[];
  complete: boolean; locked: boolean; version: number;
  sections: { key: string; label: LocalizedText; items: {
    key: string; kind: ItemKind; label: LocalizedText; required: boolean;
    answer: { state: 'ok' | 'remark' | 'fail' | 'not_applicable' | null; value: AnswerValue | null; note: string | null; by: string | null; at: string } | null;
    photos: { id: string; fileId: string; takenAt: string | null; addedAt: string; from: 'staff' | 'link'; scan: FileStatus; setAside: string | null }[];
  }[] }[];
}
```

- `section.key` and `item.key` are permanent inside a template: a later version may remove a key, never give it another meaning. So TRNT3 pairs handover and return by key and `templateVersionId`.
- `attachChecklists` makes the checklists of one record also hang on a second one. An inspection made in a purchase case is then on the unit too (B 06.01). `lockChecklist` attaches `by` the same way.
- Photos that came through a link cannot be removed or replaced by anyone; staff can only set one aside with a reason (TRNT3, Q55.64).
- Events: `checklist.completed`, `checklist.reopened`, `checklist.locked`, each `{ id }`.

```ts
// packages/server/src/processes/index.ts (TPREP2)
export function finishStep(c, i: { subject: Subject; stepId: string; source: Subject }):
  Promise<{ moved: boolean; reason: null | 'same_source' | 'already_finished' | 'checklist_missing' | 'unknown_step'; stageKey: string | null; ready: boolean }>;
export function reopenStep(c, i: { subject: Subject; stepId: string; source: Subject; reason: string }): Promise<{ moved: boolean }>;
export function stepsOn(ctx, subject: Subject): Promise<StepView[]>;          // each with id, key, state, stageKey, owner, dueAt, workTemplateId
export function readinessOf(ctx, subject: Subject): Promise<{ hasProcess: boolean; ready: boolean; missing: { stepId: string; label: LocalizedText }[]; expectedAt: string | null }>;
```

- `moved` is true for exactly one call per `source`, also when eight calls arrive together. `source` is an identity and is never read, so its `typeId` may be a record type id or a module's own word (`transport_order`).
- A step with an approver goes to "to approve": `moved` is true and `stageKey` stays the same until the approval.
- A finished job may finish a step whose stage has not opened yet. The step counts as done and the card moves when the steps before it are done.
- Finishing a step that has a checklist needs that checklist complete. A job cannot go round a required inspection.
- Events: `process.run.started`, `process.step.opened`, `process.step.finished`, `process.run.ready`, `process.run.unready`, each `{ runId, subject, stepId? }`.

```ts
// packages/server/src/action-links/index.ts (TPREP4)
export function defineLinkAction<I, V>(def: {
  key: string;                       // 'work.estimate_answer'
  feature: FeatureKey;               // the module's own key; checked at creation and at every request
  input: z.ZodType<I>;               // a union when the page offers more than one thing to do
  output: z.ZodType<V>;              // strict: a field not named here never leaves the server
  files?: { most: number; kinds: 'pictures' | 'documents' };
  maxDays: number;                   // 1 to 90
  view(c: LinkRead): Promise<V | null>;                       // null: closed
  run(c: LinkChange, input: I): Promise<{ done: true } | { refused: string }>;
}): LinkAction<I, V>;
export function createActionLink(c, i: { action: LinkAction | string; subject: Subject; expiresAt: Date; language?: string; replaces?: boolean }): Promise<{ id: string; url: string }>;
export function revokeActionLinks(c, i: { action: string; subject: Subject }): Promise<{ count: number }>;
// LinkRead: { tx, tenantId, subject, linkId, language, now }.  LinkChange: LinkRead with a TenantWriteTx, the actor of the link, and files(ids): FileRef[]
```

- `subject` comes from the stored row, never from the request. `LinkRead` holds no record store: a module that must read records does so through its own limited system store and names each field in `output`.
- A link has one action and one subject. Several things to do are a union in `input`; several units are one subject of the owning module that holds a fixed list (TPREP7 does this for partners).
- `run` is executed in one change of ours, under a lock on the link's row, once per command id of the page. `files(ids)` gives only files uploaded through this link.
- `replaces: true` ends earlier links of the same action and subject. The address of a link is shown once.
- The token has 32 random bytes and only its SHA-256 is stored, as T20D does. It stands behind a `#` in the address (`https://<portal host>/a#<token>`), so it reaches no server log and no mail scanner's request.
- **T20D stays as it is.** Its links only read, and its KPI "0 writes" holds.
- **TRNT3** (part 55, D16) fits: action `rental.evidence`, `files: { most: 40, kinds: 'pictures' }`, `run` calls `addChecklistPhotos`.
- The owning module draws its part of the page: one component registered under the action's key in `apps/portal/src/action/views/`.

### 5.2 What part 50 needs from part 48

Part 48 had no design on 23 December 2026, 18:15 UTC (looked for on origin). Points A48-1 to A48-8 of chain C (`autobuild/designs/parts-49-53-55-57-common.md` on `claude/parts-49-53-55-57-design`) are assumed unchanged; so are A48-54-4 and A48-54-5 of part 54. **Please answer yes or no to the five lines below.**

All calls to neighbours are in one file, `packages/server/src/processes/ports.ts`, with a stand-in for tests (`ports.stand-in.ts`). A different answer changes that file, except where the last column says more.

| Id | Needed | Used for | If the answer is no |
| --- | --- | --- | --- |
| **A48-50-1** | One event when a unit is taken in: `unit.received { unitId }`, once per intake, also when a unit comes back later | TPREP2: one card per intake, made by itself | We listen to `record.created` of the type `unit`: a unit that returns gets its card by hand |
| **A48-50-2** | The unit's branch is an ordinary field of type `orgUnit`; class, title and an identifier are ordinary fields that can be filtered and searched. We find them by the keys `branch`, `class`, `title`, `identifier` (another key is fine, tell us) | TPREP2: the template by branch and class, and the filter of the board by branch and identifier | The board filters by title only, and the template is chosen by hand |
| **A48-50-3** | `moveUnitState(c, { unitId, to: 'in_preparation' \| 'ready', source: Subject }): Promise<{ moved: boolean }>`. Part 48 owns the list of states and which moves are allowed; a move that is not allowed answers `false` and breaks nothing | TPREP2: "in preparation" when the card starts, "ready" when all required steps are done | We only send `process.run.started`, `process.run.ready` and `process.run.unready`, and part 48 listens |
| **A48-50-4** | `moveUnitToBranch(c, { unitId, orgUnitId, at: Date, source: Subject }): Promise<{ moved: boolean }>` | TPREP5: a unit that was delivered is at the other branch | A person changes the branch; the order still shows "delivered" |
| **A48-50-5** | Part 50 has its own section `preparation` in the pack, checked by our schema (section 10), and the page of a unit in the template carries our blocks `checklist_list`, `process_card` and `transport_list` | All tracks | An admin copies our example templates by hand and adds the blocks in the builder |

**A48-54-1 (how a module's record types reach a workspace) does not concern part 50**: it adds no record type. Costs of a transport use `addUnitCost` of A48-54-5 with `kind: 'outside'`; readings in a checklist use `addUnitReading` of A48-54-4.

**Without any unit record** everything but five steps works: a checklist hangs on any record, and a process runs on any record type that an admin allows (an installation at a customer, a room to be cleaned, a new employee).

### 5.3 From parts 51 and 54, and what they get

| Id | Assumed | Used by | If otherwise |
| --- | --- | --- | --- |
| A51-1 (TLST5) | `startListingDraft(c, { unitId, key: string }): Promise<{ id: string; repeated: boolean }>`: makes an empty draft for the unit once per `key` and never publishes. TLST5 connects it with one line, `setListingDraftStarter(startListingDraft)` | TPREP3 | We only send `process.listing.due`, and TLST5 listens |
| A51-2 (TLST2) | When the required pictures of a unit are complete, TLST2 calls `finishStep` with itself as source. A step says so with `finishedBy: 'pictures'` | TPREP2 | A person finishes the step |
| A54-1 (TWRK1) | `openJobForStep(c, { workTemplateId, subject, step: Subject, key }): Promise<{ id: string } \| null>`: an internal order made when a step with a job template opens | TPREP2 | A person opens the order from the card; `finishStep` works the same |
| A54-2 (TWRK5) | It calls `finishStep` when the order is done and `reopenStep` when it is reopened, with the order as source; it finds the step with `stepsOn` by `workTemplateId` | TWRK5 | Nothing changes here |
| A54-3 (TWRK3) | `daysOff(db, { orgUnitId, from, to }): Promise<string[]>` | Working days in due dates | Only weekly hours count |
| A54-4 (TWRK6) | `platform.feature_stops`: a feature is stopped for all companies at once | All tracks, KPREP12 | Staff take the key out of the plans; it takes effect within 30 seconds in the same way |

**TPREP3 therefore no longer needs TLST5**, and no track of part 50 waits for part 51 or 54.
