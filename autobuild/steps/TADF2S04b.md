# TADF2S04b · [free] The speaker: the manager, every error, planted faults

## Outcome

The speaker is complete: all 36 operations, every error of the wire's tables in Meta's form, and a proof that the check finds what it is there for: a
renamed member, a budget in the wrong unit, a dropped page of a list, a swapped id.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1504 Q41.1506 Q41.1553`; `Q41.1551` points 4 to 6
- `docs/research/advertising-wire-meta.md`, sections `createAccount`, `findAccounts`, `requestIdentity`, `identityState`, "Error codes"
- the fixtures of these four operations; the names of all `error*` fixtures
- `packages/server/test/advertising/platforms/meta/`: `speaker.ts`, `speaker/*.ts`, `speaker-check.ts`, `unheard.json`, `speaker.test.ts`, `cases/errors.ts`

## Owns

- `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/unheard.json`, `PT/speaker-check.ts`, `PT/speaker.test.ts`
- `PT/speaker-manager.test.ts`, `PT/speaker-faults.test.ts`, `PT/faults.ts`

## Do not change

- `PT/cases/**`, `PT/fields.json`, `PT/fixtures.ts`; the wire package. The check may gain rules, never lose one.

## Interfaces

- `PT/speaker/manager.ts`. Operations are heard as `manager.<name>`, with `managerId` the business and `accountId` null.
- `PT/faults.ts`: `faultyWire(wire: AdsWire, fault: MetaFault): AdsWire` with the four shared faults of Q41.1504 (`renamed_member`, `budget_unit`, `dropped_page`,
  `swapped_id`). It changes finished requests or answers of a copy; the wire's files are never touched. S12 adds the twelve faults of B4 there.

**Settled**

- `createAccount`: the name's marker, the currency, Meta's number of the zone (own small table for the fixtures' zones, from Meta's page) and the billing form are heard; `country`, `advertiser` and
  `identityId` are never sent (`unheard.json`). A value of `end_advertiser` other than `UNFOUND` throws: it could never be changed again.
- `findAccounts` is heard without its marker, because the wire compares by itself; so the simulated platform must answer with **all** accounts, as for `findByMarker` (`For TADR:`).
- `identityState` answers with both lists, 100 entries each at most, `paging.next` when there are more, so that `list_truncated` can happen.
- An error is said with the status its fixture has, else 400 (401 for 190, 403 for 200 to 299). A wait stands in `x-business-use-case-usage` in minutes.

## Done when

- all 36 pass the check; `OPEN` is empty and the list is removed from the test
- `speaker-manager.test.ts`: every row of `cases/errors.json` that the wire can answer, said by the speaker and read by the wire's `parse` of its operation, has the class and code of its row
- `speaker-faults.test.ts`: each of the four faults is found by `checkSpeaker` and named with its operation; the unchanged wire gives no finding; a fifth run plants each fault in every operation
  that has such a member and none passes
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/speaker.test.ts
  packages/server/test/advertising/platforms/meta/speaker-manager.test.ts packages/server/test/advertising/platforms/meta/speaker-faults.test.ts` and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Not confirmed:`, `Provides:`, `For TADR:` (this step gathers the points of S03a to S04a and its own: one list, each with
  the reason and the smallest addition to Q41.1503 or Q41.1504 that would settle it)

## Out of scope

- The runs against the simulated platform (S11 to S13).

## Review

By an agent that did not see the work: is the speaker anywhere kinder than Meta? Take five errors and five answers of Meta's pages that no fixture has and compare.
