# Part 40: independent review of matching, changes, cut-over and learned profiles

Reviewed: `docs/design/part-40-changes.md` and the specs `TIMPDW`, `TIMPD1`, `TIMPD2`, `TIMPD`, `TIMPL1`,
`TIMPL`, as they stood at `e6ba9466`. Read against `main` at `25c73fd5` (it holds T06C), the reviewed core
(`faa835cf`), the reviewed sources design (`54c24965`) and every unmerged branch that touches the same
files. The reviewer did not write the work. This was a reading: no test of the repository was run.

The design and five specs are repaired in the same commit. `TIMPD1` is being built, so its spec is not
changed; section 3 lists what it needs. Code paths below are on `main`; "design" is the changes design.

## 1. Two verdicts

**TIMPDW: start with these changes** (all are in the repaired spec).

- *Is it needed?* Yes. A batch has one header, so a line repeats the values of fields it does not change.
  `writeRow` updates at the version the record has at that moment (`csv-import.ts:319-335`), so those old
  values would overwrite what a person typed since the preview.
- *Is it the smallest?* Yes: one optional `version` in `Line` and `lineOf` (`records-import.ts:90,124`) and
  one in the row of `writeRow`. Without touching these files TIMPD would need a second writer, which rule
  M5 of the part design forbids.
- *Does it change existing imports?* No. `importStart` writes no `version`; without it the present version
  is used, as today. K1, K2 and T06C's tests must show it.
- *Does it collide with T09F?* No. T09F has no branch. It sets `match_field_id` and never a version
  (`part-09.md` 2.44); the intake does the reverse. The two add beside each other.
- *Changes:* three registrations of uses in place of two, and a test that reads the catalog (finding 2);
  `version` without an id or in mode `create` is `invalid_row`; the true rule of the store (finding 3);
  pull request 103 is taken in before the acceptance step.

**TIMPL1: start with these changes, and not today: after TIMPK is in `main`.**

- *Is the proof real?* In the main, yes. Offers and profiles are two tables, profiles name no tenant, the
  body is a closed format, code stays in the staff packages, the platform half is reached by definer
  functions and no SQL joins platform and tenant. The workspace's server strips values (L4), the schema
  refuses other members (L3), staff confirm every unfamiliar header (L5). A sheet name is never stored.
- *Where it was not:* the staff audit kept the confirmed headers for ever (finding 6); a withdrawal could
  leave the text standing (finding 7); one member of staff could be all three hands (finding 8); a
  customer's name could pass as a header (finding 15).
- *Why TIMPK first:* the format needs `normalizeHeader`, and staff work the unfamiliar headers out again
  with the dictionary of `@erp/intake`. Neither is in `main`.

## 2. Findings, by how much would be lost

"Changed" means repaired in this commit. "D", "L" and "Q40" are the marks of the design and the specs.

| # | Where | What was wrong | Evidence | What changed |
| ---: | --- | --- | --- | --- |
| 1 | D13 | An unseen run linked a new row to the one record with the same address and filled its empty fields. Whoever fills in a public form of the old system with a customer's address would steer that customer's record, for the whole watch | D13, first list: "a row with exactly one holder … gets its link and fills empty fields" | A first match in an unseen run is always a hold (`suggested`). Case 27 |
| 2 | D17, TIMPDW | The register of uses left out inbox channels, and drafts with a broken body. The cut-over would delete a connection in use, tokens too | `tenant/3601_inbox_channels.sql`; `tenant/3724_schedule_calendly.sql`; `workflowRefs` answers `[]` for a body that fails its shape (`packages/workflow/src/refs.ts:15-16`); `removeConnection` (`connectors/store.ts:624`) | Three registrations, a search in the text of broken bodies, a catalog test (Q40.603b), uses asked again by the sweep. TINT's `integration_sync_rules` and T09F join when they merge. Case 35 |
| 3 | D10 | "The store then sees no change of it" was wrong: the store compares a sent value with the one stored **now** | `mergePlan`, `packages/records/src/store/merge.ts:59`; `records.md` 6.9 | The text is right now: such a row is refused as `conflict` and decided again. No value is lost, but more rows go round twice |
| 4 | D7, D15 | A run that applies decisions stages held rows only. In an object without ids, every record whose row is not staged looked free, so links would move, and keys counted anew would take a twin's link | D7 "taken only when the row … is in the staging of this run"; D15 | In such a run every linked record is taken and the hold's `source_key` is kept. Case 31 |
| 5 | D7 | A key held by a taken and a free record gave the free one. With a shared `info@` address the wrong person gets the next colleague's data | D7: a linked record "is no holder" | Such a row is `ambiguous_match`. Case 28 and line 3 for TIMPD1 |
| 6 | L7, TIMPL1 | The staff audit keeps lists of up to 20 texts word for word, for ever. `confirmHeaders` would survive every withdrawal | `packages/server-admin/src/audit.ts:131-175` | `confirmHeaders` in `REDACTED_INPUT`. Case 37 |
| 7 | L9 | A profile stayed when another offer stood behind it, though `replace: true` may have put the withdrawn offer's text into it | L9 with `.publish` in section 7 | It stays only if another workspace's standing offer has the same body; else it goes and the others wait for staff again |
| 8 | L1 | Staff can sign in as a person of a workspace, so one of them could switch sharing on, offer and publish | `procedures/support.ts:45`; `actor.staffId`, `middleware/session.ts:94` | `offer` is `FORBIDDEN` in a support session. Case 36 |
| 9 | D8, D18, section 3 | Raw rows in holds and hashes of fields outlived an erasure and the 30 days. A short hash of a phone number can be found by trying | D8; the core's `markStagingStale` knew neither | Both go with the raw rows; `markStagingStale` closes holds and empties hashes. Case 34 |
| 10 | D15 | After a restore closed the holds, the question was gone for good: a full read passes over rows whose `source_changed_at` is the link's | Sources design, unchanged rows of a `full` read | `source_changed_at` moves only when nothing of the row waits |
| 11 | D13 | The gate looked at one run. Hourly runs, each just under the limits, could change or empty everything. A small workspace had no limit for emptied values. Nobody asked the quota | D13, table of the gate | Counts over 24 hours, a second arm of `many_cleared`, `quota_exceeded`. Case 32 and line 2 for TIMPD1 |
| 12 | D15 | A decision taken on an old state would overwrite a later edit | D15 stored no check of `record_version` | It is void when the version changed; the question comes back. Case 30 |
| 13 | D13 | Nothing said how a watch goes on after a person loads a stopped run | D13: "and the watch goes on" | The commit that ends that load sets marks and plan version and arms the watch |
| 14 | D11 | `ends_at` could be moved by 90 days again and again on one day: reading for years | D11 | Never more than 90 days from the present day. Case 33 |
| 15 | L4 | A header was compared with cells of its own table only. A sheet with one column per customer has their names as headers | L4 rule 2 | Compared with every staged table of the project, and with names as whole words. Unused columns are not listed |
| 16 | 5.1, 5.4, D17 | The limit of records, the group "linked and deleted here", and the uses of a connection told a person of things they may not read | 5.1, 5.4, 4.3 | Only readable records count; one group for "not here for this person"; uses only with `config.edit.workflows`. Case 29 and line 4 for TIMPD1 |
| 17 | D14 | `remove` could be given for all of a kind, and an id reported as deleted while it also came as a row was judged at once | D14, D15 | Named items only, at most 200 a call; judged when the object was read to its end |
| 18 | Section 12, TIMPL1 | "The values of part-40.md 14.3": it has no list of date formats and none of pairs of words | `docs/design/part-40.md:618` | The two lists are TIMPL1's own; a test proves `planSchema` takes each entry, and TIMPL tests that they fit |
| 19 | KPI tables | The slow tests were given with a command that finds no test, so the KPI would pass by not running | `vitest.config.ts:41-42` | `ERP_SLOW_TESTS=1` in front |
| 20 | Section 7 | Not said: staff permission texts, `READ_ONLY_PROCEDURES`, two shared files, the place of the line in `deleteTenant` | `audit.ts:17`; `docs/HOWTO.md` | Named in the design and in TIMPL1 |

### Names taken from the core and the sources design

| The changes design said | True | Repaired in |
| --- | --- | --- |
| `markGone` for deleted ids of a page | The collector keeps them in `intake_source_info`, kind `deleted` | Design 4.3, D14; TIMPD |
| The collector of kind `source` | It is registered as `connector` | TIMPD |
| The chain's step stands in `phase` | `phase` belongs to the core's jobs | New column `intake_runs.stage` |
| One kind of run has one job | The kind `changes` has several, so the sweep cannot find the topic by kind | `topicOf(run)` |
| KPI ids `KIMP30` to `KIMP36` | `KIMP31` to `KIMP36` are taken by the documents design | `KIMP50` to `KIMP56` |
| Marks are small | One mark may have 65,536 characters | At most 1 MiB in `marks` |
| Nothing about the read-only preview | Every changing procedure refuses there | Design 4.3. Case 33 |

### Does TIMPD need T09F?

No. **The changes design is true.** T09F's match branch decides while it writes, shows no preview and
takes only a field marked `indexed` (`part-09.md` 2.44); the e-mail fields of the CRM template are not
marked. The intake decides before, in the preview, and hands over a record id. **These lines are wrong and
stand in documents this review may not change:** the core design, section 1 ("TIMPD, on T09F") and
section 10 ("passing T09F's `match_field_id` in `hand-over.ts`"); `part-40.md` sections 5 and 13.1 and
rule M7.

## 3. What TIMPD1 needs (its spec is not changed)

The branch `claude/final-build-timpd1` held no code of the track at `230540c7`.

1. The KPI ids `KIMP30` and `KIMP31` become `KIMP50` and `KIMP51` (Q40.610 and the KPI table).
2. `judgeRun`, `many_cleared`: it also stops at 10 or more emptied values that are more than half of all
   values to write. Test both edges. The counts it gets may cover the last 24 hours; its shape stays.
3. `matchRows`: count the holders of a key before the taken ones are removed. Two or more holders with at
   least one free: `several_records` with the free ones. Only when all are taken: next field, or `none`.
4. `compareObject`: the second group is "linked and not here for this person"; deleted and unreadable are
   not told apart. A row counts in the first group it fits, in the order of design section 5.4.

## 4. Checked and right

- No unmerged branch changes `csv-import.ts`, `records-import.ts`, `connections.ts`, `schedules.ts`,
  `notifications/kinds.ts`, `restore/replay.ts` or `roles.ts`. TINT changes `leads-resolve.ts`; T20E changes
  `delete.ts`. One added line in each is enough.
- No branch holds a migration from 4000 to 4099: tenant 4040 and 4041 and platform 4030 are free.
- The definer functions follow the pattern in `main`; `erp_client` gets no right on a platform table.
- `store.list` sorted by id, `recipientAccess`, `nextRunAt`, `revokeTokens` and `removeConnection` do what
  the design says. A restore does not bring tokens back.
- No CRM word in `packages/`, and no screen, in any of the six specs.
- The specs meet the brief's bar: requirements that can be tested, small steps each with a command, exact
  needs, KPIs with a command and an independent review step. The gaps are in the table above.

Accepted as small: a default value set at creation can cause a needless question.

## 5. Not checked

- How the vendors behave: deleted ids, marks, revoking.
- The code of TIMPS, TIMPVW and TIMPK: it does not exist yet. The first step of TIMPD2, TIMPD, TIMPL1 and
  TIMPL compares the names again.
- Speeds: every number of KIMP55 is an aim.
- Whether hashes of values for the length of a watch are right in law: a question for a lawyer.
- `verify` on `main` at `25c73fd5` was red when read; pull request 103 repairs the order of the import
  tests. It was read, not run.
