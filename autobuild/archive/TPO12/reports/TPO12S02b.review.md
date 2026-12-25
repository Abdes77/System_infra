# Review of TPO12S02b: What an answer that is no success means

`src/errors.ts` is right as built and was not changed. Two gaps in the tests were closed.

## Found and changed

1. **Should (test missing).** No test noticed when the quota row ("not approved") was applied to every 4xx instead of 403 and 429 alone. A 400, 401, 404 or 409 with that member would then be `refused` instead of `unclear`, and a post that may stand there would count as not made. Added `a quota of 0 under %i is in no row` (400, 401, 404, 409, 499).
2. **Should (test missing).** No test held that the quota row, too, counts only when `error.code` is the HTTP status. Added `a quota of 0 under %i counts only when the body repeats the status` (403, 429; another number, the number as text, no code).

Both are in `packages/posts-wire-google/test/errors.test.ts`. No frozen contract file and no protected path was changed.

## Planted mistakes

22 changes in `src/errors.ts`, one after the other, the file restored after each (`git diff` shows no change in it). `test/errors.test.ts` was run for each.

| Change | Seen by (first failing test) |
| --- | --- |
| a 503 read by its body | `503 is unknown whatever its body says` |
| 408 as an ordinary 4xx | `408 is unknown whatever its body says` |
| 429 by its status | `429 PERMISSION_DENIED with a quota of 0 is not approved` |
| 404 by its status (so `{}` too) | `404 is not believed by its status alone` |
| the quota also from the sentence | `never reads the quota from a sentence or from another place` |
| the quota under any 4xx | **none at first**; now `a quota of 0 under 400 is in no row` |
| the quota before `code` is compared | not tried against the old tests, which had no such case; now `a quota of 0 under 403 counts only when the body repeats the status` |
| the quota with any word | `a quota of 0 needs the word of its row and does not move other rows` |
| the quota compared loosely | `a quota of 0 changes nothing` |
| the quota after the other rows | `403 PERMISSION_DENIED with a quota of 0 is not approved` |
| `code` not compared; compared loosely; a word that is no text (3 changes) | `400 is not believed by its status alone` |
| 2xx with `error: null` as a success | `2xx with a member error {"error":null} is unknown` |
| 2xx with a list as a success | `2xx with no JSON object ("[]") is unreadable` |
| no longest wait; a wait cut to 24 hours (2 changes) | `waits after retry-after "86401": null` |
| a wait on every row | `takes a wait from no other row` |
| `readAnswer` drops 0 and `''` | `keeps values that are false or empty` |
| an answer without a row as `refused` | `a quota of 0 needs the word of its row ...` |
| 403 as `sign_in` | `403 PERMISSION_DENIED` |

## Each row: had Google done the thing and still answered so

- `later` and `sign_in` need the status, the same number in the body and the word, so a proxy's page is never taken for either.
- `not_found`, `gone`: the comment at `errorOf` says that it tells nothing about the sending before it. At a create, `errorOf` still gives `not_found`; TPO12S03 must turn that into `place_gone`, as its brief plans.
- `refused`: only the listed words. All else in 4xx, `OUT_OF_RANGE` and 409 among it, is `unclear`.
- The quota member stays an assumption of the research page; without it a 429 is `later`.

The table of the brief and `## Errors` of the research page agree in class and code, as the build report says. I compared the texts and did not open Google's pages again.

## Ran

- `pnpm test packages/posts-wire-google`: 6 files, 483 tests passed (476 before).
- `node autobuild/steps/tpo12-checks.mjs verified TPO12S02` and `step TPO12S02b`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run: section 4 of `TPO12-COMMON.md` gives it to the session.

## Read

The brief, `TPO12-COMMON.md`, the build report, the diff; `src/{errors,json,read}.ts` and `test/errors.test.ts` of the package, the start of its `test/pure.test.ts`; `packages/posts/src/wire.ts` (the types, `WireErrorClass`, `errorOf`); `## Errors` of `docs/research/posting-google.md`; the last lines of `docs/DECISIONS.md`. The step has no recorded files and adds no member of `PostWire`. `packages/posts/src/stand-in/wire-read.ts` also reads `retry-after`, but for the stand-in network's own wire: no second copy to join. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
