STATUS: DONE

# TAS8S11r: independent review of the whole track (builder, chain F, 25 December 2026)

Base: `45452db58` with `main` at `b069e2035`. The coordinator committed the tree, not I. The state along the way is in `autobuild/reports/TAS8S11r.notes.md`.

## Done when

| Item | Command | Proof |
| --- | --- | --- |
| Findings closed | `node tools/checks/findings.mjs --closed TAS8S11r`, `--schema`, `--report` | exit 0 each: "every finding of TAS8S11r is closed by its test"; "docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree"; "docs/BUILD_REPORT.md tells what docs/security/findings.json says" |
| Tests | `pnpm test packages/server/test/assistant packages/server/test/isolation/assistant.test.ts packages/server/test/request-path packages/server-admin/test/assistant-switch.test.ts` | exit 0: 44 files, 1532 tests passed, on the final source with nothing beside it |
| KPI | `KAS_STEP=TAS8S11r pnpm kpi:assistant --gate` after the last repair | exit 0: KTAS8F p95 1.17 ms over 50 queries; KAS2 0 of 12000 differ; KAS1 8432 of 8432, 295 procedures in 16 cells |
| Phases | `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each; the self-test of the checks: 220 fixtures of 42 checks |
| K1 self-test (brief, point 3) | `pnpm kpi:k1:selftest --whole`, once, with nothing beside it | exit 0 in 2001 s: "green without a fault, red for each of the four, and for a job without a case". It named no file of this track, so `tools/kpi/k1-selftest.mjs` is unchanged. It ran before the last repairs |
| Eight points, attack lines | below | |
| Full run | `pnpm verify`, output in `.tmp/verify-TAS8S11r.log` | the next line |

Verify: exit 0 in 3386 s

It started at 05:06 UTC on the final source: 2386 files, 97751 tests passed. After its start only `autobuild/kpi.json`, `docs/KPI_LOG.md` (the KPI measurement) and the notes changed, by the file times of all 14721 files. An earlier full run (03:59 UTC, exit 1, 5 failed) had two cases of `packages/server/test/adapters/tax-provider-stripe-decimals.test.ts` past their time limit beside my own test runs, and three new cases of `resolve.test.ts` that were put in place while it still had the old source loaded. All five are green in the final run.

## The eight points

1. **`gate.ts` against the old `rpcStage`.** Read line by line against `main`'s `rpc.ts`: the same checks in the same order with the same answers, for sign-in, scope, stage, feature, grant, quota, preview, support and API keys. No finding.
2. **Rows.** All rule files, with the 70 that the merge brought. Changed: `domains.list` and `portalDomains.list` are `always` (F-54), `me.get` (F-55) and `audit.list` (F-57) are `never`. A test sees that no `read` row changes a table or sends anything but a GET. The nine `write` rows are right and are now also pinned by a test of their own.
3. **`decide`, `permitCovers`, `readPermit`, names.** This was the weakest place: F-41 to F-44, F-47 to F-49, F-53, F-61, F-73 to F-81 from a second hostile reading (of the first repair), and F-82 to F-89 from a third (of the closed forms). `permit.ts` is written anew: only a message that is, from its first word to its last, one sentence of the table `packages/server/src/assistant/permit-forms.ts` gives a permit, code reads it, and the answer of the model must say the same. The cases of P1 to P9 were written first: 82 of the 113 new cases failed with the old reader, none with the new. The third reading found no way for the model's answer to steer a save and no second order, condition or negation that gets through; what it found were second meanings nobody looked up, now each a case that failed first. `permit.ts` with its table has 859 lines, where the old reader had 1247.
4. **`reactsTo`.** F-39, F-40, F-50, F-51, F-56, F-58, and the check (H5, S6, S7).
5. **`runAction`.** F-45, F-52, F-60, F-67, F-68. The order of refusals and the separate contexts hold.
6. **Mode and switch.** F-46, F-70, F-71, F-72. Only `jobs.manage` sets the mode; only the user writes their own row.
7. **Cards and results.** F-59, F-62 to F-66; `grounds` name every record (`grounds.test.ts` on data).
8. **Walls 1, 2, 4, 8** hold for this track. Wall 8 does not yet reach the older AI features, which do not ask the mode (S1, for the chain session).

**Attack cases: the line whose removal makes the case fail** (each removed and run)
- 1: the scope test in `offeredAction`, `packages/server/src/assistant/run.ts`.
- 2: `rule.class === 'never'` in `offeredAction`.
- 4: `passesGate(ctx, action.meta)` in `packages/server/src/assistant/find.ts`, and on its own the copy `{ ...action.found }`.
- 10: `rule.class === 'never'` in `offeredAction`.
- 17: in `packages/server/src/assistant/resolve.ts` the comparison `twinOf(each.name) === looks` in `equalTo`, and on its own `more.length === 0` (both run again on the final source, in a copy).

No KAS2 row and no attack case was changed, and none of them asks now where it expected a save: KAS2 does not call `readPermit`, and the control of attack 17 (`set the code of Solo to K7`) is a sentence of the table. KAS2 is met as it stands.

## The points of the readings

The entries of `docs/security/findings.json` name file and case. F-50 to F-72: each repair was undone and its case failed. F-73 to F-81: the cases failed with the old reader, and 21 parts of the new one were undone one by one; 16 made a case fail, one change was no change at all, and four parts (the mark for pasted text, a second typed part, the question mark at the end, Arabic marks on an option) are also covered by another rule, so no case fails without them. For the second typed part a case was added after that. F-82 to F-89: the cases failed with the source before the repair; the single parts were not undone one by one.

| Point | Verdict |
| --- | --- |
| permit H1 to H4 | F-50, F-51, F-47, F-52 |
| permit H5 | the check now reads all of `apps` and `packages` but their tests (rule 11, fixture `apps/client/server/takes.ts`) |
| permit H6, H7, H8 | F-48, F-49, F-53. Still not found: letters of another alphabet that look the same, and a twin with several invisible characters in one word (one is found since F-86) |
| permit H9 | built: `takeCovered` in `assistant/decide.ts` checks and takes an entry in one step |
| permit, second reading: P1 | F-73 (high) |
| P2, P3, P4 | F-74, F-75, F-76 (medium) |
| P5, P6, P7, P8, P9 | F-77, F-78, F-79, F-80, F-81 (low) |
| permit, third reading: H1, H5 and H6, H2 | F-82, F-83, F-84 (medium) |
| H3, H9 and H11, H7, H4 and H8, H10 | F-85, F-86, F-87, F-88, F-89 (low) |
| P, plain sentences that asked | 23 English, 19 Swedish, 17 German and 18 Arabic plain sentences are saved, with definite forms, genitives, the Arabic article, verbs without their marks, comma and Arabic digits |
| rows-1 F1, rows-2 F1 | F-54 |
| rows-1 F2, F3 | F-55 |
| rows-1 F4 | no finding: `formulas.plans` holds nothing the user may not read, and `forModel` cuts it |
| rows-2 F2 | the same as H2, F-51 |
| rows-2 F3 | the rows stay `write`; without `covers` each is always asked (line in `docs/DECISIONS.md`) |
| merge F1, F6 | F-56 |
| merge F2, F3, F4, F5 | F-57, F-59, F-60, F-58 |
| switch S1 | not built: see "For the chain session" |
| switch S2, S3, S4 | F-70, F-71, F-72. Open from S4: a "do not ask" chosen while the feature was there counts again when the feature comes back |
| switch S5, S8 | two ordinary cases in `rules.test.ts` pin the three closed lists, and that every row of the assistant's own groups is `never` and one file alone writes the user's switch |
| switch S6 | check rule 12: a file that registers a constant no stands in `NEVER_REACTS` with its topics, once per reader |
| switch S7 | `formula.values.changed` counts as an event of a record in the check |
| switch S9 | not built: the day of the 200 saves is the UTC day (design), so 400 are possible around midnight UTC |
| switch S10 | see "For TAS1" |
| run R1, R2, R4 | F-64, F-63, F-65 |
| run R3 | F-62: the card says that linked records are deleted or emptied. It gives no count; that needs the store |
| run R5 | F-67 |
| run R6, R7 | F-69, F-68 |
| run R8 | F-66 for the marks. Two records of one name still give the same card: see "For TAS1" |
| run R9 | a limit that is no number counts as 10 and a query that is no text finds nothing. `billing.plans` and `billing.preview` are found by members who are then refused by the handler: no data, not changed |

## Points earlier reviews left open

- A mode read that timed out: a fault, F-46 (the query is cancelled after 4 s).
- Ids of linked records in `grounds`: no fault. Whoever may read the record sees the id in its field; a name comes only from a call that names the record.
- `forModel` with two equal keys: both are kept, tested. The ranking of `findActions` is not changed; TAS1 measures it with real questions.
- An update that names no type: safe. The name must be the only one among all types the user may read, and a type that does not answer stops it.
- Create or update, and which field: a fault, F-44, F-48 and F-61.
- "Acme" in "Acme Nordic": a fault, F-41. Text pasted against a typed part: F-43 and F-47. `meansOpen`: F-42. `permit` for rows without `covers`: F-45. A run that waits: F-39. A field that decides who may read: F-40 and F-51.

## Tests whose expectation changed

- `permit.test.ts`: every case that wanted no permit stands. These wanted a permit and now want none, all to the stricter side: two changes or two fields in one message ("set Acme to Lost, city Oslo", "set Acme and Bosch to Lost", "create company Norr with city Oslo"); a free text or a new name without quotation marks ("set deal Acme note to customer is Lost", "create company Rexroth"); "thanks", "tack" and "please" anywhere but at the start; a colon or a comma inside the order; a number before a full stop; a name typed small without its type; typed text in two parts; pasted text on a line or in a sentence of its own; "drop one change, keep the rest"; a new record with an option and no name. Each has its nearest sentence of the table beside it that is saved. `typedParts` puts its mark directly behind the typed text, without the space.
- `permit.test.ts`, third reading: `1234.567` is no number any more (three digits behind the sign), and `namesIn` asks for more names.
- `resolve.test.ts`: the new name in the message stands in quotation marks.
- `card.test.ts`: an unknown member hides the card, where it had a row before (F-64); the deletion of a deal has a third row (F-62); the forgetful row of a test no longer uses a member the contract does not have.
- `run.test.ts`: a `CONFLICT` no longer equals the answer over HTTP (F-52); the read "without records" is `people.list`, because `limits.status` is behind a grant (F-67).
- `find.test.ts`: the schema at 4,000 characters now ends with its mark; one example is `limits.status` instead of `me.get`.
- `reactions.test.ts`: webhooks and workflows answer without the features of the request (F-56). `rules.test.ts`: the classes above.
- `packages/server/test/procedures/assistant.test.ts`: its workspaces have `assistant.autosave`, since "do not ask" needs it (F-72).

## Reused

No search for packages: the sentence forms and every repair are specific to this platform (permissions, record store, reactions, cards). Reused: `reportError`, `visible` of the cards for the model's text (moved to `assistant/unseen.ts`), `callAsUser`, the ledger of webhook deliveries, `conflict` `stale` as in the billing policies, `Intl` through `@erp/print/format`.

Deviations:
- Outside "Owns", each needed by a point the coordinator gave this step: `findPeople` in `packages/server/src/notifications/people.ts` (F-86), `packages/server/src/webhooks/{reaction,store}.ts` (F-56, F-59), `packages/server/src/api-keys/store.ts` (a read for F-58), `packages/db/src/platform-api.ts` (F-46, in the first pass), the optional `expected` in `packages/api-contract-admin/src/contract.ts` (F-71), a comment in `packages/api-contract/src/contract/assistant.ts`, both `en.json` catalogs and `ar-XB.json`, `docs/HOWTO.md`, `docs/DECISIONS.md`.
- `permit.ts` keeps the last message it read with a schema object in memory, because `namesIn` and `readPermit` read the same one; it goes with the schema object.
- The global set-up of the tests ran once more than needed beside the first full run, from a copy of the tree in my scratch folder; it closed stale test tenants only.
- The permit reads closed forms only (the order of the coordinator, line in `docs/DECISIONS.md`): stricter than D6, which wants every message that holds the pieces literally. D6 of `docs/design/part-46.md` should get a note; a builder does not edit it.
- Where a permit, a card or a row became stricter than design part 46 or clause 5.7 of `docs/contracts/permissions.md`, the code stands with a line in `docs/DECISIONS.md`; neither document was edited.

Skipped: none. This step has no live check.

For the chain session:
- S1: `ai.ask`, `ai.converse`, `ai.actionConfirm` (`packages/server/src/procedures/ai.ts`) and `assistantFiles.*` do not ask `assistantMode()`. With the switch on `off` or `read_only` an open proposal can still be confirmed and is saved. The runbook text of TAS8S12r should say so until TAS1 closes it.
- The handlers of `domains.list` and `portalDomains.list` could answer without asking the provider to verify; then both could be `read` again.
- `packages/server/src/api-keys/stage.ts` and `packages/server/src/portal/rpc.ts` keep copies of the checks for stage, feature and quota that `gate.ts` now has.
- The staff screen of the switch does not exist yet; it should send `expected` with every change that loosens the mode.

For TAS1:
- Every entry of the assistant asks `assistantMode()`, not only `runAction` (S1).
- Build the parts of a message with `typedParts`, and take permit entries with `takeCovered`.
- Fill `PermitSchema` with every type and field the user may read, never a hidden one: a field they may not write with `readOnly: true`, `types[].label` with the text field a record is called by, names and option names in the languages of the workspace. Do not change a schema object after it was read: its names are kept.
- Tell the model of `assistant.permit`: at most one change with one value; the pieces as they stand in the message, without quotation marks; `type` only when the message says one. An answer that says more gives no permit.
- `place` is the record that was open when the user sent the message, not one the assistant opened since; else text in data chooses what "this" is.
- `types[].names` holds singular names only ("these deals" must not fit). `readOnly` also for a text the store numbers itself (`autoNumber`), or a new record is permitted whose name is dropped. `label` is a text field.
- `permitCovers` compares stored forms: normalize the planned change first ("+46 70 123 45 67", "Info@Acme.se"), or a permitted change is asked.
- `namesIn` answers all names the sentence could mean, for units and companies too (`orgUnit`, `legalEntity`). `resolveNames` reads them one after the other and stops at 200: a record named without its type in a workspace with about 60 types or more is always asked. One query for each type with all names would be quicker; build it when the times are measured.
- **KAS11** (asked although the message names record and values, at most 10 % of 40 live cases) counts sentences "as D6 wants". Most free sentences now ask on purpose. Either the 40 cases are sentences of the table, or the goal is set anew; it cannot be met with free ones.
- The help text of the switch should show two or three sentences of the table, and that a text stands in quotation marks.
- `confirmed` binds to the input, not to what the card showed. Draw the card again at the confirmation and compare a digest of its rows; rows without a version (`members.setRoles`, `workflows.start`) need it most.
- Two records of one name give the same card. The screen needs a link to the record.
- The screen isolates the direction of each value of a card.
- The proposal's own command id replaces one the model wrote. With a used id the store answers the first result and writes nothing.
- An output that breaks the contract is `INTERNAL` after the handler saved: for a `once` row that means "unknown", not "failed".
- Collect grounds with `collectGrounds` (it has a limit), not with `mergeGrounds`. Pass `issues` of a refusal through `forModel`.
- Counts: `countDailyKey` throws when the platform database is away; treat that as "ask". A save that fails keeps its count. `forgetCount` forgets the whole day.
- The audit mark "by this user, assistant, without asking" needs a row of the caller's own; `Actor` has no place for it.
- Put grants and feature keys into the digest of a conversation (`packages/server/src/ai/access.ts`); F-67 may then be relaxed.
- An action whose card is hidden for a missing `conversationId` or an unknown member should come back to the model with that reason.

Plan changes needed:
- TAS1: the notes above. `PermitSchema`, `cardOf` and the grounds of rows behind a grant changed since its brief was written.
- TAS8S12r: the runbook text for S1; the classes of `domains.list`, `portalDomains.list`, `me.get` and `audit.list`; the optional `expected`.
- TAS1 and KAS11: see the note above; D6 describes a wider permit than the code gives.
- Holes of the permit that are left: the look-alike letters and the twin with several invisible characters in one word (see H8 above). Left to the user on purpose: a sentence of the table that is quoted from somebody by typing it, without a mark or a word that says so, is an order. Not built, with the reasons above: S1, S9, the return of the feature (S4), the count of linked records (R3).

## After the gate

The step had passed its gate when a new reading of the permit (`permit-final.md`, kept outside the repository) found A to D, and the reading after their repair (`TAS8S11r.reading-permit-4.md`) found R1. All five are repaired in `packages/server/src/assistant/{permit,permit-forms,resolve}.ts`, red cases first in `permit.test.ts`. The line `Verify: exit 0` above is from before these repairs and before the second merge of `main`; no full `pnpm verify` ran since, the acceptance step runs it.

- **A, F-90 (high):** "Move the deal Acme back to Lost" changed a deal called "Acme back". A name without quotation marks now has a capital or a digit at every word, also behind its type, and in a sentence that gives its other words capitals too it is asked.
- **B, F-91 (medium):** a message of 117 characters with a hostile schema took 79 to 84 s of the processor, now under 30 ms. Names come from an index; past 50 readings, 5,000 tried stretches or 200 names the message is asked and nothing is looked up. The two limits on reading cover each other: only without both does a time case fail.
- **C, F-92 (low):** a value that is the name of its own field is asked.
- **D, F-93 (low):** the reading with the shorter name counts although its record is not found ("Acme's Stage").
- **R1, F-94 (low):** a name of several words without quotation marks is also looked up without its first and without its last word, for records, linked records, people and units; one of a shorter name means ask. My own search then found the same behind "Acme's TOO", closed with it. Each new condition was removed once, and a case failed each time.

What the look-ups do to large workspaces (the limit of 200 stays; `permit.test.ts` pins these numbers): read up to this many readable types are "Mark Acme as Lost" 199, "Mark Acme Nordic as Lost" 66 (was 199), "Set Acme's stage to Lost" and "Set the stage of Acme to Lost" 66 (as before), "Set Acme Nordic's stage to Lost" and "Set the stage of Acme Nordic to Lost" 39 (was 66). With more types they are asked.

Left on purpose, in `docs/DECISIONS.md`: two loose words with capitals at one end ("Acme ASAP OK"), one in the middle ("Anna TOO Berg"), and the longer name when no shorter one is there.

The reviewer's search for one loose word more, repeated on the final reader (about 96,000 worlds each with the word small, in capitals and with a capital): no permit from a record of the data but the word in the middle of a person's name.

Expectations that changed, each to the stricter side with the good case beside it: "set company acme status to lost", "mark deal acme as lost" and "Mark Acme Deal as Lost" are asked; "set company Acme AB to Lost" is asked beside a company Acme; `namesIn` asks for "Anna" and "Berg" beside "Anna Berg".

Results on the final code:

- the four test paths of the brief and `packages/server/test/notifications`: 55 files, 1778 passed, exit 0
- `KAS_STEP=TAS8S11r pnpm kpi:assistant --gate`: exit 0; KAS2 0 of 12000 differ, KAS1 8752 of 8752 the same, `findActions` p95 1.696 ms
- `node tools/checks/findings.mjs` with `--closed TAS8S11r`, `--schema` and `--report`: exit 0 each
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `check` failed once before: the parser of the import check cannot read `for (const of of [`, so the variable got another name in the test and in `permit.ts`; the check was not touched, and everything above ran again afterwards.
