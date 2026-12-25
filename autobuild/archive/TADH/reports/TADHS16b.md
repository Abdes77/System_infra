STATUS: DONE

# TADHS16b: second look at what the last reviewer changed

Read: `git diff 58fba5bf0 e0aa2c335 -- . ':!autobuild'` (seven files). The later merge of main changed only `docs/DECISIONS.md` among them.

Verdict: repaired: packages/server/test/isolation/advertising-transport.test.ts, docs/DECISIONS.md

The review's source code is right in every hunk. One of its tests proved less than it says, and one of its DECISIONS lines claims more than the code does.

## Hunks

`iso` = `packages/server/test/isolation/advertising-transport.test.ts`, `reach` = `packages/server/test/advertising/transport/reach.test.ts`, sources in `packages/server/src/advertising/transport/`.
For each source hunk I put the old code back and ran `iso` and `reach` (231 tests); the count is what then failed.

| File | What it changes | Verdict | Test that proves it |
|---|---|---|---|
| `request.ts`, `copyOf` | bytes of a body copied with `new Uint8Array`, not `slice()` (a view for a `Buffer`); the gate takes any `Uint8Array` | right | `iso` "nor through the bytes of a body", 2 failed |
| `index.ts`, `isOwn`, `accountOf` | gets a copy of the request; the checks and their order are the same | right | `iso` "nor through what the caller's functions are given", 10 failed |
| `index.ts`, `isOwn`, `owned` | gets a copy of the ids; the answer is held against our own list | right | `iso` "nor the list of objects", 10 failed |
| `index.ts`, comment of `isOwn` | says that both get copies | right | none needed |
| `managed.ts`, `isManagerCall` | `accountOf` gets a copy at the manager's door; inside the same `try` | right | `iso` "at our manager's door neither", 1 failed |
| `accounts.ts`, `MEMBERS.meta` | eleven more names count as objects: narrower, nothing becomes allowed. All requests Meta's wire builds still pass | right, not complete (below) | `reach` "an object under a member whose name does not say that it holds an id", 5 failed |
| `reach.test.ts` | five new cases, nothing removed | right | fails without the `accounts.ts` hunk. `post`, `application`, `offer`, `dataset`, `excluded_connections` have no case of their own |
| `iso`, `atTheLastMoment` and "functions are given" | overwrites the kept request at once or later | **wrong, repaired** | see below |
| `iso`, bytes, list of objects, manager's door | three new groups, nothing removed | right | each fails without its source hunk |
| `docs/DECISIONS.md`, line on copies | the reason of the copies | right | the tests above |
| `docs/DECISIONS.md`, line on Meta | says that "the members that list bare ids" count as objects, "and the like" | **too wide, corrected by a new line** | probe below |

No check became wider, no order of checks changed, no value reaches a log or an answer, and the diff holds no migration.

## Repaired

1. **The test on `accountOf` did not test the headers.** It ran `Object.assign(one, theirs)` first, which puts B's own header object in place of the copy's, and then wrote B's headers into B's object. So a copy that shares its headers with the request that is sent passed. Microsoft's account id stands in a header.
   Shown with `accountOf({ ...request })` in `index.ts`: the review's test 10 passed; the repaired test 2 failed (Microsoft, both origins). The real code passes both.
   The test now writes into the given headers first, and also asserts that the overwriting ran.
2. **DECISIONS.** A new TADHS16b line says which Meta members are covered.

## Found, not changed

- `friends_of_connections` in `targeting`, and `offsite_pixel`, `object` and a bare `creative` in `tracking_specs`, are still neither compared nor refused: `named('meta', ...)` gives no object id for them and `strange` is false. This was so before the review, no wire sends one, and the names are from memory, because Meta's pages cannot be reached from here. A binding that begins to send `targeting` or `tracking_specs` must add them first.
- The builder's older test "what was checked is what is sent" (TADHS16, not a hunk of this diff) writes its headers in the same wrong order, so it does not prove the header copy for the caller's own request. The code is right (`copyOf` copies them).

## Done when

- **A verdict per hunk and the line `Verdict:`**: above.
- **`pnpm test` for the folders of the changed files**: `pnpm test packages/server/test/isolation/ packages/server/test/advertising/`: `Test Files 64 passed (64)`, `Tests 3602 passed (3602)`, exit 0.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: each `verify: ok`, exit 0.

No full `pnpm verify`, as the brief says.

Deviations: none.

Skipped: none.

Existing code (rule 14): nothing generic was built, so nothing was searched. No UI.
