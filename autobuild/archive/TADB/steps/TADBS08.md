# TADBS08 · Places and phone: the side operations

## Outcome

The server can limit a campaign to its places and to people who are **in** them, read back that it
is so, and show a telephone number. These five are exported beside the contract, never through `AdsWire` (design section 11, "Notes for tracks").

## Read

- autobuild/SPEC.md: Q41.814, Q41.815, "Decisions taken by default"
- docs/research/advertising-wire-microsoft.md: the headings of these five operations, "Sensitive categories", "Open points", "Corrections to the spec"
- packages/ads-wire-microsoft/src/wire.ts; the contract's rules: `sed -n '/^.src.index.ts. exports/,/^### 14.3/p' docs/design/part-41.md`
- packages/ads-wire-microsoft/src/{request,errors,money,time-zones,languages,note}.ts (use them; write no second one)
- packages/ads-wire-microsoft/test/fixtures.ts and the folders of these operations in test/fixtures
- Microsoft's page of an operation only where these leave a gap

## Owns

- packages/ads-wire-microsoft/src/targeting.ts, src/call.ts, test/targeting.test.ts, test/call.test.ts
- a correction of a fixture of these operations, with its row

## Do not change

- `packages/ads-wire-microsoft/src/wire.ts`, `test/wire.test.ts`, `test/imports.test.ts`: the
  contract and the proof that the package stays pure
- the shared lists (`tools/checks/**`, `.dependency-cruiser.cjs`, `pnpm-workspace.yaml`,
  `pnpm-lock.yaml`): TADBS02 added this track's lines, and nothing else may change there
- the root configuration, `tools/verify.mjs`, `tools/accept`, `autobuild/checks`, `autobuild/specs`,
  `docs/design`, `docs/plan`, `docs/contracts`, `docs/REQUIREMENTS.md`: they judge or rule this track

## Interfaces

- `targeting.ts`: `setTargets`, `readTargets`, `setIntent`; `call.ts`: `microsoftCall` with `createPhone`,
  `attachPhone`. Each is a `WireOperation` and obeys all rules of 14.1. Export their types. (TADBS12b joins
  the first three with TADBS10's places file into `microsoftTargeting`.)
- `setTargets` takes `{ campaignId; targeting: WireTargeting; hasPlace: boolean }` and gives `{ criterionIds:
  string[] }`. `readTargets` takes `{ campaignId; type }` (`Location`, `Radius` or `LocationIntent`) and gives `{ type; places: { criterionId; place: WirePlace; excluded: boolean; inForce: boolean }[]; intent:
  { criterionId: string; option: 'PeopleIn' | 'other' } | null }`; `places` is `[]` for `LocationIntent`, `intent` null for the other two. `setIntent` takes `{ campaignId; criterionId }`, the id from `intent`, and gives `{ id }`, that id. `createPhone` takes
  `{ country; phone }` (E.164) and gives `{ id }`; `attachPhone` takes `{ campaignId; extensionId }` and gives `{ id }`, the campaign's.
- `TARGETING_NOTES: Record<string, WireNote>` in the same file as the operations (type from
  `src/note.ts`): `page`, `read`, `confirmed` and `note`, which says what is not sent, what is refused and what a
  caller must know. TADBS12b joins them. `CALL_NOTES` likewise.

Settled (do it so):

- **Places first, intent second.** Microsoft's guide says that its own wide intent is added with the first
  place "whether or not you tried to explicitly set" one. So `setTargets` sends only places and
  excluded places, and the order, on a paused campaign, is `setTargets`, `readTargets` (places and intent),
  `setIntent` (`PUT` to `PeopleIn` with the id read), `readTargets` again. The notes of all three give this
  order and say: never active before the last read shows a wanted place in force and `PeopleIn`. Whether an explicit intent in the first call would be kept
  is unconfirmed; this order is right either way, so `setTargets` never sends an intent row.
- **Excluded places alone do not limit a campaign: it runs in the rest of the world.** So `setTargets` without a wanted place is refused (`no_place`) while `hasPlace` is
  false. `hasPlace: true` is the caller's word that `readTargets` has just shown a wanted place or radius in force; then a repeat may add only the missing exclusions.
- If Microsoft refuses **any** row, the answer is an error with the class and code of the first refused row and outcome `unknown`: some rows are in force.
  Never a success with fewer places: done only when every row has an id and none an error. The caller reads back and sends only the missing rows. Which code says
  "there already" is unconfirmed (4517, 4521, 1043, 807: all `conflict`).
- Refused too: no row at all (`no_place`), more than 100 rows (`too_many`), an excluded radius, `ageMin`, `ageMax`
  or a `gender` other than `all` (they only change bids in search campaigns), a non-empty `targets`, a
  radius of 0 or over 800 km, a latitude beyond 85 or a longitude beyond 180 degrees. Kilometres are rounded **up** to whole ones; `Radius` goes as **text** (`"2"`), the degrees as numbers. `languages` were sent by
  `createCampaign`: ignored here, noted. Each wanted row has `CriterionBid` `{ Type: 'BidMultiplier', Multiplier: 0 }`; an excluded one has none.
- The note of `setTargets` gives Microsoft's rule for financial services, insurance, education, employment and housing: place counts as a
  personal trait there, and no size of a place is excepted; the wire does not see the category, the planner decides.
- **Reading.** `inForce` is true only for the `Status` `Active`; a row that is not stays in the list. Only a row with `excluded: false` and `inForce: true` proves that the campaign is limited.
  `Criterion.Type` is read with and without `Criterion` at its end. Miles become kilometres times 1.609344, rounded to three decimals. An intent it does not know is `other`, never `PeopleIn`. `[]` is an answer: no places means
  worldwide, no intent row means the wide one (`intent: null`); the note says so. A list that is `null`, missing or holds `null`, a row of another type than asked for, two rows of intent, or a partial error: an
  error, never a shorter list. 4526 stays an error of class `notFound`; it means "open to the world" as well.
- `setIntent` sends `Type`, `CampaignId`, `Id` and the `Criterion`, never `CriterionBid`; done as `changeResult(response, 'NestedPartialErrors', 1)` says. Only `readTargets` proves it (note).
- `attachPhone`: association `Campaign`; done as `changeResult(response, 'PartialErrors', 1)` says. A campaign holds one number at most; what happens to a first one is unconfirmed, so the note says: only for a
  campaign without one.
- `createPhone` sends the digits of the national way of writing (`formatNational()` of `libphonenumber-js` without anything but digits: `2025550155`); that form is unconfirmed (note). Refused, without quoting the
  number: one that is not valid, one whose country calling code is not that of `country`, and a `country` outside the document's 33. `IsCallOnly` and `IsCallTrackingEnabled` are `false`;
  `RequireTollFreeTrackingNumber` is not sent. A repeat makes a second number that nobody sees (note).

## Rules

- **Fixtures are the specification**, written from Microsoft's pages by another agent. Make the code
  meet them. If a fixture contradicts the page it names, the contract or this brief, correct that
  fixture and add a row to `test/fixtures/CORRECTIONS.md`:
  `| `<operation>/<file>.json` | TADBS08 | <page address, or "contract", or "repository rule"> | <what it says> |`.
  The gate refuses a changed fixture without its row, and the reviewer opens the page of every row.
  Never bend a fixture to the code. New fixtures need no row.
- **A fault in an earlier file of `src`** is repaired there, with a test in that file's test, and named
  under "Deviations". Never work around it and never write a second copy.
- **Pure code.** Under `src`: no clock, no random value, no `fetch`, no Node built-in, no `@erp`
  import, no `Buffer` or `process`; time comes from `ctx.now`. JSON is imported
  `with { type: 'json' }`. A word the `no-crm-code` check refuses (Microsoft's "Company",
  "Contact") stands in `src/vendor/words.json`; the check is never changed.
- **The contract.** `src/wire.ts` is `autobuild/specs/part-41/wire.ts.txt` byte for byte and is
  never edited. Where the spec and design 14.1/14.2 disagree, the design wins; what this brief
  settles stands. If the contract itself cannot be met, report `STATUS: BLOCKED` and say why.
- **A refusal** (an input Microsoft or this contract does not allow) is
  `refuse(code, field, message)` of `src/request.ts`: a `TypeError` whose `cause` is a `WireError`
  (class `invalid`, outcome `not_applied`). An input that is allowed but only partly sent is never
  refused; it is named in the operation's note. `parse` never throws.
- **No call to an advertising platform**, no account, no app, no real credential, no sandbox token.
  Microsoft's documentation may be read, one page at a time and only its REST part:
  `curl -s "https://learn.microsoft.com/en-us/advertising/<path>?view=bingads-13&accept=text/markdown" -o <scratch>/<name>.md`,
  then `sed -n '/zone pivot="rest"/,/zone-end/p'` or `grep -n`. The scratch folder is `.tmp/ms/`. Test values are invented: ids like `9000000101`, addresses under
  `example.com`, telephone numbers from the 555-0100 to 555-0199 range.
- **Existing code first** (builder rule 14): an installed package, then npm, then GitHub; licences
  MIT, Apache-2.0, BSD, ISC, Unlicense, PostgreSQL only; a copied file gets its row in
  `THIRD_PARTY.md`; nothing from n8n or a project of `docs/SPEC.md` section 4; no vendor SDK. The
  report says under `Rule 14:` what was used.
- **No screen, no migration, no procedure, no feature key, no Fable, no commit.** Files outside
  "Owns" are other tracks' ground.
- A choice you had to make gets one line: `printf '%s\n' '- TADBS08: …' >> docs/DECISIONS.md` (TADBS01a
  made the heading; look with `tail -n 5`; the file has 2 MB, never open it or print a search of it).

**Reviewer:** you did not see this work being made. Run the package's tests, the three
`verify.mjs --only` phases and the checks below; the full `pnpm verify` belongs to the builder and
to TADBS14b (after a repair in `src` say so in your report). Leave the report line `Verify: exit 0` as it is. Look hardest at: any way in which a campaign ends up without places or with the wide intent while the
answer says done.

## Done when

- `runFixtures` passes for every operation of this step, with `accountOf`
- a test walks the order: the output of `readTargets` with Microsoft's own intent, put into `setIntent`, gives
  the right `PUT`; no `setTargets` request holds an intent row; none without a wanted place is built while `hasPlace` is false
- `node autobuild/checks/tadb-checks.mjs tests …` (this step's files), `fixtures …`, `changed`, `wire` and `scope` pass;
  the report has `Rule 14:`
- the report has the line `Verify: exit 0` ("Full verify" below)

The orchestrator then runs the commands of this list again, with `node tools/verify.mjs --only
typecheck`, `--only lint`, `--only check` and `node autobuild/checks/tadb-checks.mjs scope`.

## Full verify

Once, after everything above passes (`CLAUDE.md`): `pg_ctlcluster 16 main start`, then in the background
`(pnpm verify > .tmp/v.log 2>&1; echo "exit $?" >> .tmp/v.log) & echo $!`. Wait only with `timeout 590 tail
--pid=<pid> -f /dev/null`, repeated until it ends (about 20 minutes; set no limit of your own), then
`tail -n 5 .tmp/v.log`; search the log with `grep`, never print it whole. Only a run that exited 0 gives the
report line `Verify: exit 0`, on its own, and `Verify time: <n> s`; name every earlier red run too.
If only tests outside this package fail, repair nothing: run those files alone, then verify again.
Known: `packages/server/test/limits/import-start.test.ts` can fail 9 of 9 with 404 NOT_FOUND on a fresh
test database (a fault of `main`, pull request 103); run verify again on the same database. After
three red runs of that kind report `STATUS: BLOCKED` with the names.

## Out of scope

- The places file (TADBS10); portfolio strategies; insertion orders (TADB2).
