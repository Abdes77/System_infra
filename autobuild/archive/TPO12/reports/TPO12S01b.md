STATUS: DONE

`Stage` has `removedIsEmpty` and `someId`; without them the wire cases are as before.

## Done when

- The tests that stood there pass unchanged, and no other test file is touched: `git diff --stat` lists `docs/DECISIONS.md`, `contract-beside.ts`, `sending.ts` (and `autobuild/state.json`, the orchestrator's); `git status` adds only `packages/posts/test/stand-in/removed.test.ts`. `pnpm test packages/posts`: `Test Files 20 passed (20)`, `Tests 3411 passed (3411)`. No `add(...)` of a case changed, so names and number are the same.
- `test/stand-in/removed.test.ts` (16 tests, in the run above): fails without the member; with it every case passes under the same names; a wire that still says `unclear` fails; one that also takes an empty body, HTML, a 204, a 201, half a body or a 503 as done fails; one that takes `{}` as done after a change or after hiding fails; a wire without `remove` given the member fails with a sentence; one that refuses `p` (at each of edit, remove, list and figures, alone) passes with `someId` and fails without.
- `docs/DECISIONS.md` ends with the `- TPO12S01b: ...` line.
- For chain E: `Stage` of the wire cases in `@erp/posts` has two optional members, `removedIsEmpty?: true` and `someId?: string`, both off by default, in `packages/posts/src/stand-in/sending.ts` and `packages/posts/src/stand-in/contract-beside.ts`; chain E need do nothing.
- Gate: `pnpm test packages/posts` green (above); `node autobuild/steps/tpo12-checks.mjs contract`: `ok`; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (`check` run again after the DECISIONS line). `pnpm exec biome check` on the changed files: no diagnostics. No full verify, as the brief says.

Deviations:
- With `removedIsEmpty`, `remove` is also asked a 204, a 201 `{}` and half a body (`NEARLY_EMPTY`, a new list in `sending.ts`; `EMPTY` and `STRANGE` are unchanged). The brief's "exactly this has to be read as done" and its review ask that these fail, and the two old lists hold none of them. It only makes the member stricter; it allows nothing.
- `node autobuild/steps/tpo12-checks.mjs verified TPO12S01` exits 1: `autobuild/reports/TPO12S01.verify.md is missing: no full verify of TPO12S01 yet`. The brief and section 4 of the common file give that run and that file to the session; a builder writes neither. The session has to run it before the gate passes.

Skipped: none.
