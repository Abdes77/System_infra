STATUS: DONE

`packages/ads-signals` (`@erp/ads-signals`) exists with the types, `DEFAULTS`, the input checks,
`round6`, text order, whole sums and day numbers, guarded by an import test and a source test.

This is attempt 2. Attempt 1 built the package; its gate failed because of the track session's merge
`e6a5206f`, not because of the work. Attempt 2 checked everything against the brief and changed one
file of the package, `test/source.test.ts`: the guard had holes. After `x++`, `x!` or a member named
like a keyword (`a.of`), a `/` was read as the start of a regular expression, so for example
`a! / 2; Math.exp(1) / 3` gave no finding; and `new Date` with a template holding a value passed in
`src/day.ts`. All are closed, with 10 new tests. `src` and the shared files are as attempt 1 left them.

## Done when

- `node autobuild/steps/tadn-checks.mjs package`, `round6`, `exports DEFAULTS`: exit 0 each
  - `tadn-checks package: ok, package and shared lists`
  - `tadn-checks round6: ok, 16 values`
  - `tadn-checks exports: ok, 1 runtime exports`
- `node autobuild/steps/tadn-checks.mjs tests imports.test.ts:6 source.test.ts:12 basics.test.ts:40 basics.node.test.ts:40`:
  exit 0, `tadn-checks tests: ok, 300 tests of packages/ads-signals`
  (imports 9, source 55, basics 118 under happy-dom and the same 118 under node)
- `pnpm install --frozen-lockfile`: exit 0. `pnpm check:licences`: exit 0, `licences ok: 809 packages`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run after the full
  verify
- `docs/DECISIONS.md`: section `## Final build, track TADN` at the end of the file with `- TADNS01:` lines
  (simple-statistics 8.0.0 and why not 8.0.1; own `mulberry32` instead of `fast-check`; the choices made)
- The lines `Reuse:` and `Rule 14:` are below
- Full `pnpm verify`, run by attempt 2 on the present tree, with its proof in
  `autobuild/reports/TADNS01.verify.json` (written by `tadn-checks.mjs proof TADNS01`; it replaces the
  proof of attempt 1, which no longer covered the tree). After it only `docs/DECISIONS.md` and this report
  changed.

Verify: exit 0 in 968 s, 50,738 tests passed in 1,412 files (300 of this package), 0 failed, 46 skipped

Earlier runs, both of attempt 1 (figures as passed on by the coordinator): the first, before the merge
`e6a5206f`, was red only on `packages/server/test/limits/import-start.test.ts`, outside this package and
repaired by that merge; the second, after the merge, exited 0 in 982 s with 50,728 tests passed.

Reuse: the table of the brief is confirmed. Used here: the package shape and import test of
`packages/stock`, and its pattern of one test body in two environments (`numbers-run.ts`). Present for
later steps: `packages/purchasing/test/surface.test.ts` (S07), `packages/purchasing/test/fraction.ts` (S02),
`mulberry32` in `packages/tax/test/calc-generate.ts` (S02), `simple-statistics` 8.0.0 (npm, ISC,
development only, S02; its Poisson uses `Math.exp`). No better fitting piece was found.

Rule 14: no search needed. The only generic pieces are the calendar check and rounding, and `src` may
import nothing, so they are own code. No file was copied from outside the repository.

Deviations: none from the brief. `test/source.test.ts` refuses somewhat more than the list of Q41.210
(local-time members of a date, `Number` members outside the allowed ones, `toSorted()` without a comparison
function, refused members reached by their text); recorded in `docs/DECISIONS.md`.

Known limits of the guard, not reachable by the present code: a regular expression that directly follows
a `)` or `}` (`if (a) /x/.test(b)`) is read as a division, and `sort` passed on without being called
(`[].sort.call(x)`) is not found.

Skipped: none. No live check, screen or key belongs to this step.
