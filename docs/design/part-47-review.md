# Part 47, each user's own app: independent review of the design

What was reviewed: `docs/design/part-47.md`, the specs `autobuild/specs/TUP1` to `TUP6`, `autobuild/tracks/part-47.json` and the additions to `docs/OPEN_QUESTIONS.md`, `docs/HUMAN_TODO.md` and `autobuild/UI_DEFERRED.md`, at `5f9eb8797`, on 23 December 2026. The reviewer (Opus, high effort) did not see the work. It read code, the frozen contracts and the neighbours' branches. It ran no test: there is no code yet.

**Verdict of the reviewer.** "Not ready to build as it stands; ready after M1 to M3 are repaired in the design and TUP5. The architecture is sound [...] I found no path by which the layer widens what a user may read or do. The S items can be fixed in the specs without changing the tracks."

**State.** Every finding was accepted and is repaired in the documents by the session that wrote the design; it looked up the code behind M1 to M3 before that. The review on Fable that `autobuild/COORDINATION.md` section 13, point 4, asks for followed the same day and is the section "Third review" below; where it changed a repair of this page (M1, by dropping D5), the later one holds.

## Must

| # | Finding | Repair |
| --- | --- | --- |
| M1 | The second policy (D5) breaks two frozen tests (`rls-catalog.test.ts`, `sql-isolation.test.ts`), a case of the isolation suite, and the probe `isolation-probe.ts`, which runs hourly on every database and would raise an alarm for each. With no user set, cases on another tenant's rows would also pass without the tenant policy | Q47.2, now the first step of TUP5, deployed before any table has the policy: exactly this policy on exactly the listed tables is accepted; the suites name the user of the row they attack, so that the tenant policy is proven alone. Clauses 2.2 and 2.4 of `tenancy.md` named |
| M2 | An audit row per personal change, even an empty one, tells an admin when and how often a colleague wrote | `auditItems` leaves `personal.changed` out in the query, for the list and the export (Q47.14, D11); the canary looks for the rows |
| M3 | The sweep could not be built: `getMany` opens its own read inside the one transaction a user; a daily audit row a user; a removed record type throws instead of answering nothing; `recipientAccess` is also null for an inactive tenant; with a `personal.*` feature the job would stop when the tenant loses it | Read first, then short batches, a second look before deleting; `swept_at` in one change without user ids; a type gone from a configuration that was read counts as lost; `tenantMember` decides who left; feature `core` (Q47.9, Q47.205) |

## Should

| # | Finding | Repair |
| --- | --- | --- |
| S1 | Hiding the last column or field breaks the block's own settings schema; own columns could pass its largest number | The last one stays; `too_large`; KUP1 checks every block of the result against its schema (Q47.101, Q47.103, Q47.106) |
| S2 | Sections have no id and their numbers shift, also by a role | No section is named any more: one order and one `hidden` for all fields of a block, each section sorts what it holds (Q47.111); the cases are in KUP9 |
| S3 | Pages in a drawer or modal were forgotten | One helper at all three places (Q47.110) |
| S4 | "Off within 10 seconds" holds for the server, not for an open browser | Said so; browsers read anew on the feed subject, a changed feature or a refused call (Q47.15); KUP8 measures both |
| S5 | Two early steps needed the feature keys and the KPI tool of TUP5 | KUP5 moved to TUP1S08; TUP2 starts early with S01 and S02 only |
| S6 | Removing an own field was class `write`; part 46 says `always` | `always` |
| S7 | A restore would open shares again that were taken back | Restore kind `keep`; what a restore does to own values and erasures is written down |
| S8 | One second for 200 users was not credible | A run of at most 60 s that goes on; the time a user is measured first; a user with 20,000 records is a case |
| S9 | Moving a tenant (TS6D) needs an entry for each table | In the rules of every spec |
| S10 | An own field without a place stood in no container, so it could not be hidden; TUP6 changes a file of TUP1 | TUP1 lays it at the end of the last section and accepts `hide`; the file is named in TUP6 |

## Notes

All six taken: the reason for the exception of `personal_page_shares`; KUP3 on `personalCaller` until the first procedure exists; an unknown type in `values.get`; the check's path for the KPI's own rows; the 30 days as an open point (C47-5); this page, which the catalog already named.

## Checked by the reviewer and found right

`set_config(…, true)` works in `getTenantDb` and `commitChange` and ends with the transaction; which database roles the policy limits; the rights of the app's role; the full export; the change feed for one user; the functions named in section 1; TAS10's `trimScreen` and `AnswerScreen`; the device copy; stored AI conversations; the migration numbers; what part 46 asked for.

## Third review (Fable, 23 December 2026)

The review of a new part's design that `autobuild/COORDINATION.md` section 13, point 4, asks for, at `92dcc254`, arranged by chain D's session, which passed on its findings and decided where they left a choice. It is called the third because the repairs of the first page were read with it.

**Verdict of the reviewer.** Ready after the must findings. It found no way for the personal layer itself to widen what a role may read or do.

**Decision on D5, by the chain session: dropped.** The second policy by user is sound but not necessary, costs changes to frozen isolation tests and the isolation probe, would put tenant isolation at risk through a later mistake (a permissive policy joins by OR), and its release order cannot be enforced. In its place: the branded `PersonalUser` with its makers in one file, one builder of the `where`, the check by SQL and Drizzle names, an attack by a second user of the same tenant with a control, and counts that fail loudly. This undoes the repair of M1 of the first review; no frozen test, isolation test or probe changes any more.

| # | Finding | Repair |
| --- | --- | --- |
| M1 | The assistant's own audit rows told an admin what the first review's M2 had closed | One predicate `hiddenFromTenant` in `packages/db/src/logs.ts` for all such rows, whoever writes them (Q47.14, D11); a line for TAS1, TAS6 and TAS8 in design section 19; a case in the canary |
| M2 | The release order "deploy before 4710" cannot be enforced | Gone with D5, everywhere |
| M3 | Erasing or exporting a person who is a record left every colleague's hidden notes about them | `erasePersonalOnRecord` and `personalOnRecord` (Q47.210); design sections 7 and 19; 12.TUP2-1 in `docs/HUMAN_TODO.md`. Added by us: T12I's erasure and export are run by an admin of the tenant, so the admin is not told whether there were notes, and the list is given on the staff side only |
| S2 | Section 3 claimed that the database answers nothing by itself; closed must not mean silent | Reworded: between users of one tenant the wall is code; counts that throw |
| S3 | The sweep's writes had no audit action or object | Named per kind of batch (Q47.9), covered by the predicate, with a case |
| S4 | Shares were never cleaned up, and the list was not bound to the test of opening | One test `openShares` for both; the part `share` with `forget` and `sweep` (Q47.403, Q47.408); KUP7 counts them |
| S5 | Showing pages to named colleagues and teams is not the owner's word | C47-6; built, and off in every tenant until he answers |
| S6 | C47-2 and C47-4 did not say plainly what goes where | Reworded; D12 names labels and dictated values |
| S7 | Nobody owned `own` | TUP5's loader builds it (Q47.16) |
| S8 | The step tables named Opus for the last review | "fable, high (arranged by the chain session)" |
| S9 | Small gaps | `personalCaller` has three arguments everywhere; every preview is refused, by `previewOptions`; `keep` holds only ids of the user's app; `after: null` for an own field; one `PersonalBase`; one rows file a track; the staff list keeps its rows; the shared files are named under "Owns"; clause 6.17 of `records.md`; the topics are never offered to webhooks; a field of a removed type stays listed; figures for an open browser (KUP8) and for 5,000 daily jobs (KUP13) |

### Check of the must repairs (Opus, high, an agent that did not see the work; at `30e4389b`)

M1 and M2 right and complete. The decision on D5 right and stated the same everywhere, but not buildable as first written; M3 right in substance, not wired. All repaired; as agreed with the chain session there is no further round, so **these last repairs have not been reviewed**.

| Finding | Repair |
| --- | --- |
| `createPersonalValues` and `markPersonal` took a bare user id | they take a `PersonalUser` |
| The statement over all users of one record had two homes, one of which the check refuses | `person.ts` is a named exception, read line by line like `makers.ts` |
| `personal_page_shares` has `owner_id`; three statements had neither owner nor exception | the column comes from a closed map; the exceptions are named one by one (design section 4) |
| Nobody owned the calls of M3; T12I's export has no staff side | the staff procedure `personalData.export` in TUP2; Q47.211 says who joins the two tracks |
| The brand had no constructor, inserts no builder, the loader no maker | `personalUser`, `ownColumns`, `personalReader` |
| Limits and field types stood where their users cannot import them | `packages/config/src/personal/limits.ts`, `packages/records/src/model/personal-field.ts` |
| Counting with the same `where` proves little and can raise a false alarm | keys locked, exactly those deleted, repeated; and said that the attack rows, not the counts, find a wrong user |
| The predicate hung on an unnamed member; a null would drop ordinary rows | `detail.procedure`, null-safe, with a case |
| Part 46 and T12H would not learn of it | sections 15 and 19; their specs belong to their chains, which chain D's session tells |
| Audit object of an erasure, export of a member, T12I's own list of tables, a signature | written down |
