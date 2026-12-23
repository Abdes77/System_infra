# Part 47, each user's own app: independent review of the design

What was reviewed: `docs/design/part-47.md`, the specs `autobuild/specs/TUP1` to `TUP6`, `autobuild/tracks/part-47.json` and the additions to `docs/OPEN_QUESTIONS.md`, `docs/HUMAN_TODO.md` and `autobuild/UI_DEFERRED.md`, at `5f9eb8797`, on 23 December 2026. The reviewer (Opus, high effort) did not see the work. It read code, the frozen contracts and the neighbours' branches. It ran no test: there is no code yet.

**Verdict of the reviewer.** "Not ready to build as it stands; ready after M1 to M3 are repaired in the design and TUP5. The architecture is sound [...] I found no path by which the layer widens what a user may read or do. The S items can be fixed in the specs without changing the tracks."

**State.** Every finding was accepted and is repaired in the documents by the session that wrote the design; it looked up the code behind M1 to M3 before that. The repairs have not been reviewed a second time. The Fable review of `autobuild/COORDINATION.md` section 13, point 4, is still owed (`autobuild/FABLE_OWED.md`) and should read them first.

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
