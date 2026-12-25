STATUS: DONE

# TPO9 closing · Five properties that were not awaited

All five calls are awaited now. None of the properties was red once awaited, so nothing under `packages/posts/src` changed.

## What was dropped

| Test | Property | Runs |
|---|---|---|
| `check.test.ts`, contains | answers as `includes` | 1000 |
| `check.test.ts`, any value at all | is answered without an exception, and the same twice | 1000 |
| `check.test.ts`, any value at all | texts of awkward parts: the same twice, places inside, the input as it was | 500 |
| `read-doc.test.ts`, any value at all | by itself | 500 |
| `read-doc.test.ts`, any value at all | in any place of a document, also behind a getter or another prototype | 1000 |

Each was `void fc.assert(` in a test that was not async; each is `await fc.assert(` in an async test. Nothing else in the two files changed: same properties, runs, limits and expectations.

No other call is dropped. The remaining fast-check calls are in `files.test.ts`, `text.test.ts` and `slots.test.ts` (`fc.sample`); all are awaited directly in the test's own async function. No helper wraps fast-check, and `test/walk`, `test/stand-in`, `tools/kpi/posts*` and `tools/kpi/test/posts.test.ts` do not use it.

## How blind the old form was

With each planted fault, the old file (from `HEAD`) and the new one were both run. In the old form the test itself passed every time, but vitest reported the lost promise as an `Unhandled Rejection` and the run ended with exit 1. So the fault stated for this repair holds for the test, not for the whole run: a broken property would have turned these filtered runs red without naming its test. Whether that holds in every longer run was not tested.

## Was any property red once awaited

No. They pass at their own number of runs. A temporary copy (removed) with forty times the runs, 20,000 or 40,000 each with random seeds, passed too. The slowest now takes 0.74 s, so no test was split.

## Planted fault for each

Each was planted alone and undone; the new test failed by name.

| Property | Planted in `packages/posts/src` | Smallest case found |
|---|---|---|
| answers as `includes` | `check/words.ts`: `contains` begins again at 0 instead of at what stands again | `"aaab"`, `"aab"` |
| without an exception, the same twice | `check.ts`: `checkPost` calls `String(doc)` | an object without a prototype: `Cannot convert object to primitive value` |
| texts of awkward parts | `check.ts`: a place in the text ends one unit late | Facebook, `"@a"`: 3 is more than 2 |
| by itself | `check/read-doc.ts`: what is no plain object is no fault | `"[]"` |
| in any place of a document | `check/read-doc.ts`: an id that is no text is no fault | `base.mediaIds.0`, an empty `Uint8Array` |

The second property was seen red for its exception half only; no fault was planted for "the same twice".

## Commands

| Command | Exit | Output |
|---|---|---|
| `pnpm exec vitest run packages/posts` | 0 | 20 files, 3718 tests passed |
| `pnpm test tools/kpi/test/posts.test.ts` | 0 | 99 tests passed |
| `node tools/kpi/posts.mjs --only KPO3 --gate` | 0 | accepted and refused 0, exceptions 0; 45 of 45 numbers |
| `node tools/kpi/posts.mjs --only KPO3 --plant all --gate` | 0 | 63 of 63 found |
| `node tools/verify.mjs --only typecheck` | 0 | ok in 67.0 s |
| `node tools/verify.mjs --only lint` | 0 | ok in 13.6 s |
| `node tools/verify.mjs --only check` | 0 | ok in 75.9 s |

The full `pnpm verify` was not run, as ordered.

Changed: `packages/posts/test/check.test.ts`, `packages/posts/test/read-doc.test.ts`, one line at the end of `docs/DECISIONS.md`, this report.

Deviations: none.

Skipped: none.
