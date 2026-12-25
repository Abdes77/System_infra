# TADF2S04b · [free] The speaker: the manager, the extras, every error, planted faults

## Outcome

The speaker is complete: all 37 operations, every error of the wire's tables in Meta's form, and a proof that the check finds what it is there for: a
renamed member, a budget in the wrong unit, a dropped page of a list, a swapped id.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1504 Q41.1544 Q41.1551.4 Q41.1551.6`; the notes of `packages/ads-wire-meta/src/extra-notes.ts`
- `docs/research/advertising-wire-meta.md`, sections `createAccount`, `findAccounts`, `requestIdentity`, `identityState`, "Error codes"
- `node autobuild/steps/tadf2-checks.mjs fixtures createAccount findAccounts requestIdentity identityState readDsaDefaults setDsaDefaults readPageInstagram createPageInstagram createAdOnInstagram readSpendByCountry listConversions`
- `packages/server/test/advertising/platforms/meta/`: `speaker.ts`, `speaker/*.ts`, `speaker-check.ts`, `unheard.json`, `speaker.test.ts`, `cases/errors.ts`

## Owns

- `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/unheard.json`, `PT/speaker-check.ts`, `PT/speaker.test.ts`
- `PT/speaker-manager.test.ts`, `PT/speaker-faults.test.ts`, `PT/faults.ts`; `PT/fixtures.ts` (repairs only)

## Order and size

The ten operations that stand in `OPEN` first (the manager's four, the six extras), then the errors, then the faults. Up to about 1,600 changed lines are accepted here, as in the other speaker steps; what goes beyond is tests repeated for each fixture.

## Do not change

- `PT/cases/**`, `PT/fields.json`; the wire package. The check may gain rules, never lose one.

## Interfaces

- `PT/speaker/manager.ts`, `PT/speaker/extras.ts`. The manager's operations are heard as `manager.<name>`, with `managerId` the business and `accountId` null.
- `PT/faults.ts`: `faultyWire(wire: AdsWire, fault: MetaFault): AdsWire` with the four shared faults of Q41.1504 (`renamed_member`, `budget_unit`, `dropped_page`,
  `swapped_id`). It changes finished requests or answers of a copy; the wire's files are never touched. Meta's own faults of B4 are mistakes of the binding or of the core, not of the wire: S12 and S13 build a seam for them.

**Settled**

- `createAccount`: the name's marker, the currency, Meta's number of the zone (own small table for the fixtures' zones, from Meta's page) and the billing form are heard; `country`, `advertiser` and
  `identityId` are never sent (`unheard.json`). A value of `end_advertiser` other than `UNFOUND` throws: it could never be changed again.
- `findAccounts` is heard without its marker, because the wire compares by itself; so the simulated platform must answer with **all** accounts, as for `findByMarker` (`For TADR:`).
- `identityState` answers with both lists, 100 entries each at most, `paging.next` when there are more, so that `list_truncated` can happen.
- `readDsaDefaults` answers with `id` `act_<account>` always. `setDsaDefaults` with one name, or with two empty ones, throws: Meta would take the empty pair and delete both. `createAdOnInstagram` is told from `createAd` by `instagram_user_id`; all else is the reading of S03b, used again.
- `readSpendByCountry` is told from `readFigures` by `breakdowns`, which must be exactly `country`; any other member, level or value throws, as in `speaker/figures.ts`, whose helpers are used. It answers rows with `account_id`, `date_start`, `date_stop`, `spend` and `country`; a row whose country is null
  has no member `country` (no page shows what stands there; it goes under `Not confirmed:`).
- A dropped page of `listConversions` is found by the wire's fixture `answer-next.json` (TADF2S04e); before, no fixture could show it (review of TADF2S04a).
- What `checkSpeaker` cannot see is written down, not hidden: `findByMarker` that no longer compares the marker (review of TADF2S03a; it needs a world with other objects, TADF2S12), and the owner of an id, because `lookOf` answers the same owner for every id (TADF2S13).
- `dayBegins` in `speaker-check.ts` takes the offset at midnight UTC and can be an hour off far east of UTC on the day the clock changes: repaired, with a case for `Pacific/Auckland`.
- An error is said with the status its fixture has, else 400 (401 for 190, 403 for 200 to 299). A wait stands in `x-business-use-case-usage` in minutes.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S04b.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S04b <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `Rule 14:`, `Not confirmed:`, `Provides:`, `For TADR:` (this step gathers the points of S03a to S04a and its own: one list, each with
  the reason and the smallest addition to Q41.1503 or Q41.1504 that would settle it)
- the ten operations and with them all 37 pass the check; `OPEN` is empty and the list is removed from the test
- `speaker-manager.test.ts`: every row of `cases/errors.json` that the wire can answer, said by the speaker and read by the wire's `parse` of its operation, has the class and code of its row
- `speaker-faults.test.ts`: each of the four faults is found by `checkSpeaker` and named with its operation; the unchanged wire gives no finding; a fifth run plants each fault in every operation
  that has such a member and none passes, a dropped page of `listConversions` and of `readSpendByCountry` among them
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/speaker.test.ts
  packages/server/test/advertising/platforms/meta/speaker-manager.test.ts packages/server/test/advertising/platforms/meta/speaker-faults.test.ts` and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- The runs against the simulated platform (S11 to S13).

## Review

By an agent that did not see the work: is the speaker anywhere kinder than Meta? Take five errors and five answers of Meta's pages that no fixture has and compare.
