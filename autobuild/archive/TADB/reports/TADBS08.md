STATUS: DONE

# TADBS08: Places and phone, the side operations

Built in `packages/ads-wire-microsoft`: `src/targeting.ts` (`setTargets`, `readTargets`, `setIntent`, their types, `TARGETING_NOTES`),
`src/call.ts` (`microsoftCall` with `createPhone` and `attachPhone`, their types, `CALL_NOTES`), and a test file for each.

## Done when

- **`runFixtures` passes for every operation of this step, with `accountOf`.** The five calls stand at the top of `targeting.test.ts` and
  `call.test.ts`. No fixture was changed. `node autobuild/checks/tadb-checks.mjs tests targeting.test.ts:18 call.test.ts:6`:
  `1761 tests passed`, `tadb tests ok`.
- **A test walks the order.** `targeting.test.ts`, "the order: places, read, intent, read": the output of `readTargets` for
  `answer-intent-wide.json` goes into `setIntent` and gives the `PUT` with that id. No body built from a `setTargets` fixture
  holds the word `Intent`. Without a wanted place nothing is built while `hasPlace` is false, nor with no row at all while it is true.
- `node autobuild/checks/tadb-checks.mjs`, each exit 0: `fixtures setTargets readTargets setIntent createPhone attachPhone`, `changed`,
  `wire`, `scope`, `scope frozen`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Full `pnpm verify`, first run: 1417 test files and 52502 tests passed, 0 failed; 26 files and 46 tests were skipped, none by this step.

Verify: exit 0
Verify time: 1721 s

No earlier run was red.

## Where a campaign could end up without places

For the reviewer; each has a test.

- `setTargets` is done only when there are exactly as many readable ids as rows and no error. An error of any row, one without an `Index`,
  one with an `Index` that was not sent, and one that cannot be read all give the outcome `unknown`. When all ids are there but the member
  `NestedPartialErrors` is missing, it is done: the ids decide (research document, "Open: answer of a change").
- `readTargets` gives `inForce: true` only for `Active`, and `PeopleIn` only for that exact word in a row that is `Active`.

## Rule 14:

Nothing was copied and no dependency added. `libphonenumber-js` (MIT, already installed for this package) checks the number and writes it the
national way. I made no search on npm: the rest is this package's own mapping, and the brief forbids a vendor SDK.

## Deviations:

- `src/objects.ts` lies outside "Owns": `readRows` and `MAX_LIST_BYTES` now have the word `export`, and nothing else changed there. This
  avoids a second reader for a list with partial errors. It repairs no fault, and `objects.test.ts` still covers it.
- Stricter than the brief, with lines in `docs/DECISIONS.md`:
  - `readTargets` is `unreadable` for a row that names another campaign, for a radius that cannot be read, and for an excluded row of intent. A row
    without `CampaignId` is read.
  - A fault beside anything but `null` in the list of ids has the outcome `unknown` in `setTargets` and `createPhone`.
- `call.test.ts` uses one number outside the 555-01xx range, `+442079460018`. It shows that the leading 0 of a British number is sent; the
  research document uses it too, and it comes from the range Ofcom keeps free for fiction.

## Unconfirmed:

Only a live account can settle these; the notes of the operations name them: the form of the telephone number, which code says that a place is
there already, what comes for a campaign without a row, the answer of a change that went well, what happens to a first number when a second is
attached, and whether an explicit intent in the first call would be kept.

## Skipped:

No live check belongs to this step (no call to an advertising platform is allowed), so there is no new entry in `docs/HUMAN_TODO.md`.
No screen was built or left out.
