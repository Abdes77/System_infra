STATUS: DONE

`packages/ads-wire-microsoft` is whole: `src/index.ts` gives out `wire`, `WIRE_NOTES`, `microsoftTargeting`, `microsoftCall` and `IMAGE_LIMITS` with
the types, `src/notes.ts` joins the notes of twelve files, and `test/conformance.test.ts` (1,119 tests) checks the contract for all 31 operations.

## Done when

- `node autobuild/checks/tadb-checks.mjs surface`: `tadb surface ok`
- `... fixtures all`: `tadb fixtures ok`
- `... kpi`: `tadb kpi ok`, with the two lines below
- `... tests conformance.test.ts:150 all:300`: `4014 tests passed`, `tadb tests ok`
- `... changed`, `wire`, `scope`: ok. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

KAD14: 31 of 31 operations with build, answer and error fixture; 9 confirmed, 22 unconfirmed

Plain contact data: 0 in 560 requests

The full verify ran once, with no red run before it (59,598 tests passed; the 48 skipped are the repository's own, none in this package).

Verify: exit 0

Verify time: 1696 s

To see that the conformance test can fail, nine faults were put into `src` one at a time and taken out again; each made it fail: `{}` read as done, an item without an id
read as done, a plain e-mail in a result, a change marked `read`, a note confirmed against the research document, `maxRequestBytes` in a request,
a foreign account in the header, an invented id for a create, one note name in two files.

What the conformance test does not assert: with status 200, a **read** whose answer was cut or has wrong types need only give a well-formed answer and not
throw; it must fail there only for an empty or binary body. With 400 and 500 every read must fail. Changes must fail in all these cases.

## Rule 14:

Nothing was searched, copied or added: the step only joins and tests what is in the package.

## Deviations:

- No fault was found in an earlier file of `src`, no fixture was changed.
- Outside "Owns": the search for plain values moved from `test/results.test.ts` to the new `test/plain.ts`, unchanged, so that both tests use one. No
  assertion of `results.test.ts` changed.
- `createKeywords` and `addNegativeKeywords` answer `ok: true` with an error on the item when the list of ids has the right length and an id in it is
  wrong; that is the contract's form for them. For lists that cannot be read they are held to "never `ok: true`" like the others. The brief names `sendResults` as the only exception.
- Six notes say `confirmed: false` where the research document says yes (`listAccounts`, `listObjects`, `findByMarker`, `submitReport`, `createCampaign`,
  `createAdGroup`). Each names its own open part, so they stay; the test forbids only a confirmed note against a "no".
- The last two, and the place for rules of a whole service, have their lines in `docs/DECISIONS.md`.

## Skipped:

None. No live check belongs to this step, and no screen was left out.

## Plan changes needed:

none
