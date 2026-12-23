# Part 54: service, work orders and staff time

Design of 23 December 2026 (chain D). What the owner wants is `docs/REQUIREMENTS.md` section 24; it wins over this page. The tracks are `autobuild/tracks/part-54.json`, their specs `autobuild/specs/TWRK<n>/SPEC.md`. Requirement ids are `Q54.<n>`, KPI ids `KWRK<n>`, migrations 5400 to 5499. Facts about code are of `d57681e5`; code on a branch is named with its branch.

<!-- Sections 1 to 4 and 6 onwards follow; section 5 was published first because other chains design against it. -->

## 5. What part 54 needs from part 48 (the unit record) and from parts 50, 52 and 55

Part 48 had no design when this was written (looked for on 23 December 2026: no branch for part 48 or a TIP track). So this section says what is assumed, so that each point can be answered yes or no. Points A48-1 to A48-8 are chain C's, word for word in `autobuild/designs/parts-49-53-55-57-common.md` on `claude/parts-49-53-55-57-design`; this part assumes the same, and adds its own as A48-54-n. Function names are proposals; the owning part may choose others.

All calls go through **one file of ours**, `packages/server/src/work/ports.ts`: an interface per neighbour with a stand-in for tests. A different decision of a neighbour changes that file and nothing else, except where the last column says more.

`c` is a change that is already open: `{ tx: TenantWriteTx; db: TenantDb; schema: SchemaView; store: RecordStore; actor: Actor }`. A function that takes `c` writes in our transaction, so both writes happen or neither. A function that takes `ctx` only reads, with the rights of the person in `ctx`.

### 5.1 From part 48, for TWRK1, TWRK5, TWRK9 and TWRK10

| Id | Assumed | Used for | If part 48 decides otherwise |
| --- | --- | --- | --- |
| A48-1, A48-3 | A unit is a record of the type with key `unit`, in the record store, with the normal rights. A customer's unit is also a `unit` | The field `unit` of a work order is an ordinary optional `reference` to that type | The field's target changes. A unit that is no record would cost a new field type and about 4 steps |
| A48-2 | A unit has a class, identifiers, a title, a life-cycle state, a branch and usage readings | Shown on the order; the class picks templates and reminder rules | Missing members are left out of the match |
| A48-4 | TIP3 books costs of a unit through one function | TWRK5 | see A48-54-5 |
| A48-5, A48-6, A48-7 | A module has its own section of the pack with its own schema; words are catalog terms; feature keys decide | Section `work` (section 10 of this page) | The same content is read from another place |
| **A48-54-1** | **How the record types of a module reach a workspace.** Today a workspace has one template (`PINS_MAX` = 1, `docs/contracts/configuration.md` 3.1), and a type on a typed table may come only from a template layer (T15D). Part 54 delivers its objects (types, fields, role rules, pages) once, as files with fixed ids in `templates/modules/work/objects/`. Part 48 says how they get into a workspace whose pack has the module `work` on: as a second pinned layer, or copied into each industry's template when it is published | Everything. It is also what "a service module without the sales modules" (B 13.01) rests on | The files stay as they are; only the way they are put in differs. **Without any answer TWRK1 cannot close**, because no workspace would have the types |
| A48-54-2 | `findUnits(ctx, { identifier: string }): Promise<{ id: string; title: string; classKey: string \| null }[]>`: at most 10, only units the caller may read | Starting an order from an identifier | The platform's record search is used, which finds text fields only |
| A48-54-3 | `unitHolder(ctx, unitId, at: Date): Promise<{ kind: 'own' } \| { kind: 'other'; ownerTypeId: string; ownerId: string } \| { kind: 'unknown' }>`, from the ownership periods | An internal order needs `own`; a customer order proposes the owner as customer | The person chooses the customer; the check of internal orders is lost |
| A48-54-4 | `addUnitReading(c, { unitId, value: string, at: Date, source: { typeId, id } }): Promise<{ accepted: true; lowerThanLast: boolean }>`. Part 48 keeps the readings; a lower one is kept and marked, not refused. The measure (distance, hours, none) comes from the class | Reading at the start and end of an order, and of a loan | The reading stays on the order only, and reminders by usage are left out |
| A48-54-5 | `addUnitCost(c, { unitId, kind: 'work' \| 'part' \| 'outside', amount: { minor: number; currency: string }, legalEntityId, date: string, source: { typeId, id }, key: string }): Promise<{ id: string; repeated: boolean }>`; a second call with the same `key` changes nothing; a negative amount takes a cost back. It never needs the person to have a right to see costs | TWRK5: own work and parts raise the unit's cost | Costs stay on the order, and part 57 adds them up from there |
| A48-54-6 | Part 54 never writes a unit's life-cycle state. It only sends events and holds the unit through TSAL1 | | Nothing |
| A48-54-7 | TIP7's registry takes one more purpose, `technical_data`; the pack names the supplier's key for it | TWRK9 | TWRK9 keeps a small registry of its own |

**What changes if there is no unit record at all.** TWRK1 (but for two steps), TWRK2, TWRK3, TWRK4, TWRK6, TWRK7 and TWRK8 work without it: an order "without a unit" is a normal case (a cleaner, an installer, an office repair). Only TWRK5 has no meaning without units. TWRK9 looks up by a text instead, and TWRK10 reminds by customer.

### 5.2 From part 50 (inspection and preparation)

| Id | Assumed | Used by | If otherwise |
| --- | --- | --- | --- |
| A50-1 (TPREP1) | A checklist is a record that can hang on **any** record, not only on a unit: `startChecklist(c, { templateId, subject: { typeId, id } }): Promise<{ id }>`, `checklistOf(ctx, id): Promise<{ complete: boolean; version: number; sections: … } \| null>`, `lockChecklist(c, { id, by: { typeId, id } })`, after which nobody changes it | TWRK7: checks, readings and photos of the service report | TWRK7 can only report on orders with a unit |
| A50-2 (TPREP2) | `finishStep(c, { subject: { typeId, id }, stepId, source: { typeId, id } }): Promise<{ moved: boolean }>`; the same `source` twice moves nothing the second time. A step of a process template may name a job template (`workTemplateId`) | TWRK5: a finished job moves the right stage once | TWRK5 sends the event, and part 50 listens |
| A50-3 (TPREP4) | **One mechanism for links on which someone without an account does something**, open to other modules: `defineLinkAction({ key, feature, input, view(c), run(c, input) })` and `createActionLink(c, { action, subject, expiresAt }): Promise<{ url }>`. Token as T20D's: 32 random bytes, only the hash stored. A link has fixed actions and one subject | TWRK7: a customer answers an estimate. Also fits TSHO4 and TRNT3 | T20D's links only read (its KPI KP4 is "0 writes"). TWRK7 would have to build the mechanism itself: about 4 steps more and a review of its own |

### 5.3 From part 52 (sales and agreements)

| Id | Assumed | Used by | If otherwise |
| --- | --- | --- | --- |
| A52-1 (TSAL1) | `holdUnit(c, { unitId, purpose: 'job' \| 'loan', from: Date, to: Date \| null, source: { typeId, id } }): Promise<{ held: true } \| { held: false; reason: 'unit_taken' }>` and `releaseUnit(c, { source, at: Date }): Promise<void>`. `to: null` holds until released. A unit on hold cannot be sold, rented or delivered | TWRK5: loans, and jobs that keep an own unit | TWRK5 waits: a lock of our own beside TSAL1 would allow a double booking |
| A52-2 (TSAL4) | `requestSignature(c, { file: { id, sha256 }, signers, source })` and the event `signature.completed { source, fileId, sha256 }`; paper is one of the ways | TWRK7: the signed service report | The report is locked with the name of who accepted it and a drawn signature as a picture |
| A52-3 (TSAL7) | `mayContact(ctx, { typeId, id }, purpose: 'service_reminder'): Promise<boolean>`: opt-out and shortest interval; and a way to hand over a recipient to a campaign | TWRK10 | TWRK10 tells staff only and sends nothing to customers |

### 5.4 From part 55 (rental and storage)

| Id | Assumed | Used by | If otherwise |
| --- | --- | --- | --- |
| A55-1 (TRNT4) | Places (room, rack, shelf) belong to TRNT4. It calls our `setPartPlaces(read: (db, pairs: { warehouseId; productId }[]) => Promise<Map<string, string>>)` when it is merged | TWRK4: the worker sees where a part lies | No place is shown. **So TWRK4 no longer needs TRNT4**: whoever comes later connects the two |

Part 54 does not use the rental agreement of TRNT1 for a loan during a job. A loan has one rate per day and no periods to bill.

### 5.5 From the accounting parts (chain C), for completeness

| Id | Assumed | Used by |
| --- | --- | --- |
| A15-1 (T15D) | The registry of typed tables, `writeSystemColumns`, `insertSystemRows`, as on `claude/final-build-t15d` | TWRK1 |
| A15-2 (T15I, T15Q) | A draft invoice with lines can be created inside an open change through the caller's store, as `invoicing.documents.fromQuote` does. Asked: export that body as `createDraftInChange(c, { customerId, legalEntityId, currency, lines }): Promise<{ id: string; lineIds: string[] }>` | TWRK2 |
| A15-3 (T15I) | An invoice's customer is a `company` record. Many service customers are private persons. This part uses the same target as the invoice, whatever it is; chain C is asked how a private person is invoiced | TWRK1, TWRK2 |
| A16-1 (T16C, T17S) | `createMoveInChange`, `postMoveInChange`, `reverseMoveInChange`. Asked: one hook in posting, `registerStockHolds(read: (tx, pairs) => Promise<Map<string, bigint>>)`, so that an issue that would take reserved goods is refused with `reserved`. TWRK4 adds the hook if T16C is already merged | TWRK4 |
| TFIN6 | "One invoice for several jobs" (B 12.05, 14.08) is TFIN6's. It uses our `billableWork(c, orderIds)` and `claimBilling(c, …)` of TWRK2, so that both ways to bill share one guard against billing twice | TWRK2 |
