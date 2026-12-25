# Spec of track T14N: numbering per entity and fiscal year

Part 14 of `docs/plan/BUILD_ORDER.md`, last piece of work group L1 of `docs/plan/ROADMAP.md`. The
design is `docs/design/part-14.md` (D11, D12, D17, sections 4.6, 5, 6, 9, 10 "Numbering"); it
holds the exact names and this spec points at them. Step ids are `T14NS01` to `T14NS05`. No
migration, no online step. Branch `claude/final-build-t14n`. Needs: T07D (number patterns) and
T14F (the legal-entity field, and through it T14E and T03).

Words: a *number pattern* is the text a record number is built from (T07D:
`INV-{YYYY}-{seq:5}`). Its *scope* is the key of its counter row, `<period>|<per>`: the period
the pattern counts in and the value of its `perFieldId`. A *fiscal year* starts on day 1 of the
entity's start month; its *label* is the calendar year in which it ends.

## Where the track starts

- From T07D (`docs/design/part-07.md` 2.27 and 4.6): `autoNumber.pattern`, `dateFieldId`,
  `perFieldId` (a `choice` or `reference` field), the tokens `{YYYY}`, `{YY}`, `{MM}`, `{seq}`,
  `{seq:N}`, the table `tenant.record_counter_scopes (tenant_id, field_id, scope)`,
  `nextPatternNumber(tx, field, row)` in `packages/records/src/store/numbering.ts`, the pattern
  parser (`packages/records/src/model/pattern.ts`), the `invalid_setting` cases (`patternSound` in
  `packages/records/src/model/schema.ts`), and T07D's record lines on records.md §3.1 and §3.2. The planner first compares these names with the code; where the
  merged code differs, the merged name is used and the behaviour of design 4.6 stays.
- From T03: `autoNumber: { prefix?, digits? }` and `tenant.record_counters (tenant_id, field_id)`.
- From T14E and T14F: `tenant.legal_entities`, `entitiesIn`, the field type `legalEntity` with the
  default fill on create, `money.context`, the contract, schema and handler files `money.ts`,
  `packages/server/src/money/entities.ts`, `fiscalYearOf` and `localDay` from `@erp/money`, the K1
  and K2 files of part 14.

## Requirements

- **Q14.50 Entity and fiscal-year tokens.** In T07D's parser and `nextPatternNumber`, as design
  4.6: `perFieldId` may be a `legalEntity` field; tokens `{ENTITY}`, `{FY}`, `{FYY}`; each needs
  `perFieldId` to be a `required` `legalEntity` field; `{FY}` and `{FYY}` never with `{YYYY}`,
  `{YY}` or `{MM}`; violations are `invalid_setting` at the field's
  `.autoNumber`; the period `FY<label>`; the
  entity's local day when there is no `dateFieldId`; the entity read inside the save. A pattern
  without the new tokens and a `perFieldId` that is not a `legalEntity` field behave exactly as
  T07D built them (its tests pass unchanged). records.md §3.1 and §3.2 get the wording of design
  section 6 with a record line.
- **Q14.51 Numbers stay.** A stored number never changes when the entity, its code, its time zone,
  the date or the pattern change. A changed code applies to numbers taken afterwards. 50 parallel
  creates in one scope give 50 consecutive numbers; a refused save gives its number back.
- **Q14.52 The fiscal year start is locked once used.** `money.entities.update` refuses a change
  of `fiscalYearStartMonth` while a scope `FY…|<entity id>` exists (design 4.6).
- **Q14.53 Counters.** `packages/server/src/money/numbering.ts` (`listCounters`, `raiseCounter`)
  and the procedures `money.numbering.list` and `money.numbering.setNext` with the feature, grant,
  effect, input, output, scope check and errors of design 4.6; feature key `money.numbering`, in
  no plan. Raising inserts a missing row and never lowers one.
- **Q14.54 Screens.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the screens
  built later: Page `/settings/numbering` (counters per record type and field, the sample of the
  next number, raise with confirmation), lazily loaded, in the menu only with the feature and
  `customize`; T07D's pattern editor lists the three tokens with `money.numbering` and shows a
  sample with the default entity; catalog namespace `money`; the page passes the accessibility
  scan.
- **Q14.55 Isolation and permissions.** K1 cases 12 and 13, K2 cases 6 and 7 of design section 5;
  reviewer item 9 examined by an agent that did not see the work.
- **Q14.56 Documents.** `docs/ARCHITECTURE.md` (numbering per entity in the section of T14E),
  `docs/contracts/records.md` as changed, `docs/HOWTO.md` only if T07D wrote a recipe for number
  patterns (then the three tokens are added to it), `docs/HUMAN_TODO.md` (`money.numbering` in the
  plan decision line), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; two more procedures covered; cases 12 and 13 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, cases 6 and 7 included | `pnpm kpi:k2 --gate` |
| KN1 numbers per entity | 100 % of the cases of `numbers-entity.test.ts`, the 50 parallel creates included | `pnpm test packages/records/test/store/numbers-entity.test.ts` |
| K3, K6 | not worse than at the start | `pnpm kpi:k3`, `pnpm kpi:k6 --gate` |
| KA browser suite | 100 % pass, none skipped (existing files; no new screen, owner 9 December 2026) | `pnpm test:e2e` |

## What changes for people using the app

At the release: nothing; existing numbers and patterns behave as before. With `money.numbering`
on, a builder can write `INV-{ENTITY}-{FY}-{seq:6}` and choose a legal-entity field to count by:
each company then has its own series per fiscal year. An admin sees every counter under Settings,
Numbering and can move one forward, for example to continue the numbers of an older system.

## Frozen clauses changed

| File | Clause | Step |
| --- | --- | --- |
| `docs/contracts/records.md` | §3.1, §3.2 (as T07D worded them, plus the tokens and cases of design 4.6, the refused edge days and the records the fill leaves without a number); §6.8, bullet "Automatic numbers": the one sentence on the fill, which §3.1 would else contradict | T14NS01 |

With a `- CONTRACT` line and the review report of the step naming the file. No frozen test is
expected to change; if one fails, the step stops and reports.

## Out of scope

- Numbers taken at posting and gap-free series (part 15 adds the mode on T07D's counters).
- A `{BRANCH}` token (part 16).
- Fiscal calendars other than twelve months from a start month (part 15).
- Lowering or deleting a counter.
- A new counter table: T07D's and T03's are used as they are.

## Decisions taken by default

- Build on T07D's grammar and table instead of a second numbering (design D11).
- Fiscal and calendar period tokens are not mixed in one pattern.
- The day of a number is the entity's local day; without an entity field, T07D's UTC day.
- Codes may change; numbers already stored do not (design D17).
- Raising a counter needs `customize` and the feature; it is audited like every change.
- (Plan review) A record without a company gets no number from the fill when the pattern needs one: it is left out and counted, and a later fill (every publish starts one) numbers it once it has a company. No permanent
  number under a guessed company. Design 4.6 says nothing about this case.
- (Plan review) For a fiscal pattern a day before 0002-01-01 or after 9998-12-31 is refused (`out_of_range`): `fiscalYearOf` cannot compute a year there.
- (Plan review) `money.numbering.list` leaves out what the caller may not read, is bounded, says so with one more member `more`, and names the current scope of each live company without a counter.
- (Plan review) Changing `{YYYY}` to `{FY}` starts a new counter and can repeat printed numbers. Known, not prevented; the remedy is to raise the counter right after the publish.
- (Plan review) A tenant restore can bring back an old fiscal start month beside later `FY` counters; it is then locked. Known, with its remedy (T14NS03).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T14NS03 | Client `/settings/numbering` (counters per record type and field, sample of the next number, raise with confirmation), lazy, menu entry with the feature and `customize`; T07D's pattern editor lists the three tokens with `money.numbering` and shows a sample with the default entity | `money.numbering.list`, `money.numbering.setNext`, `money.context` |
| old T14NS04 | `e2e/money-numbering.spec.ts` (two entities with fiscal years from July, raise a counter, the next record's number); the page in the `e2e/a11y` scans | as above |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T14NS05 → T14NS03, T14NS06 → T14NS04, T14NS07 → T14NS05; removed: T14NS03, T14NS04.

## Step outline

Tier and effort are suggestions. T14NS02 changes permissions and isolation (writes to counter rows
from a procedure) and has a Fable review. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T14NS01 | Entity and fiscal-year tokens | build | The parser, schema cases and `nextPatternNumber` changes in T07D's files; `packages/records/test/store/numbers-entity.test.ts` (KN1); records.md §3.1, §3.2 with a record line. Proven by the test, T07D's number tests unchanged, `pnpm test:contract` | opus, high | opus, high | Q14.50, Q14.51 |
| T14NS02 | Counters and their procedures | build | `numbering.ts`; `money.numbering.*` in the contract, schemas and handlers; the feature key; the fiscal-year lock in `entities.ts`; isolation inputs; `packages/server/test/money/numbering.test.ts`; K1 cases 12 and 13; K2 case 7. Proven by the test, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | fable, high (permissions and isolation) | Q14.52, Q14.53 |
| T14NS03 | Harden | harden | K2 case 6; repairs of what the review of T14NS02 left open. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `node tools/checks/frozen.mjs --reviewed` | opus, high | opus, high | Q14.55 |
| T14NS04 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k6 --strict`; `pnpm kpi:k3` compared with the start; KN1 in the step report; `node tools/accept/run.mjs --floor` | sonnet, medium | none | all |
| T14NS05 | Documents | docs | The added lines of Q14.56. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q14.56 |

Order and dependencies: T14NS01 first. T14NS02 after T14NS01 (samples use the new tokens).
T14NS03 after T14NS02. T14NS04, then T14NS05, last.

## Corrections (planner, 22 December 2026: merged names and places; nothing required changed)

- `nextPatternNumber` is in `packages/records/src/store/numbering.ts` (the spec and design said `numbers.ts`); the parser is `parsePattern`, `patternPeriod`,
  `formatPattern` in `packages/records/src/model/pattern.ts`; the schema rule is `patternSound` in `model/schema.ts`.
- `invalid_setting` of a pattern is reported at `types.<type id>.fields.<field id>.autoNumber` (T07D's path, records.md §3.2), not at the field itself.
- T07D built no pattern editor in the builder; its members are edited through `builder.draftApply`. Q14.54 stays deferred as a whole (`autobuild/UI_DEFERRED.md`).
- "No frozen test is expected to change" holds. One test that is not frozen must: T14F's `packages/records/test/entity-field/type.test.ts`, "refuses a number pattern
  counted per legalEntity field", asserts the state before this track (T14NS01).
- `@erp/records` did not depend on `@erp/money`; T14NS01 adds the workspace dependency for `fiscalYearOf` and `localDay` (`.dependency-cruiser.cjs` allows it).
- "The K1 and K2 files of part 14": T14F's open steps still edit both `part-14.test.ts`, so this track's cases go into `part-14-numbering.test.ts` beside them, which the same two commands read.
- Q14.56: docs/HOWTO.md has a recipe line for patterns, so the tokens are added; docs/HUMAN_TODO.md item 1.14 already names `money.numbering`, so nothing is added.
- Step table: no `fable` in this chain. The review of T14NS02 runs on opus at high (`autobuild/FABLE_OWED.md`), that of T14NS05 on opus at high (owner's order 15).
  T14NS04 runs the suites of the table in separate commands, with K5 and K7; the builder runs the full `pnpm verify` (`autobuild/CHAIN_C.md` difference 8).
- T14F was merged only up to T14FS04 at the start: T14NS01 and T14NS02 do not wait; T14NS03 waits for T14FS05, T14NS04 and T14NS05 for all of T14F. The track session merges (`autobuild/PLAN_REVIEW.md`, "Rules for the track session").
- T14NS03 also makes part 14's own K1 cases cheaper in setup (`isolation/part-14.test.ts`), because K1 is at its 240 s cap; `accept:run` holds K1 to that cap in T14NS04, and a miss is reported as missed.
