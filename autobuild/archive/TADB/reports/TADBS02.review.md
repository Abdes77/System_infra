# TADBS02 review

One file changed: `packages/ads-wire-microsoft/test/imports.test.ts`. Nothing in `src` changed, no frozen contract file
changed.

## Found and repaired

The file is frozen after this step, so each gap was closed now, with a case for it.

1. **Medium.** `Date` and `Math` got past the test when the global object was cast or reached in two steps:
   `(self as any).Date.now()`, `self!.Date.now()`, `self.window.Date.now()`, `const { Date: D } = self as any`,
   `({ Date: D } = self)` and the same as a parameter's default. All are refused now.
2. **Medium.** A refused name in brackets passed when it was cast or joined from strings:
   `self['fetch' as const]`, `self['fe' + 'tch']`. Refused now.
3. **Low.** `performance.now` passed as `self.performance.now()`, `(performance as any).now()` and
   `const { now } = performance`. Refused now.
4. **Low, wrong refusals.** `préfetch` was refused as `fetch` (the reader `tokens` knows ASCII letters only), and a class
   member `accessor Date = 1` was refused as the clock. Both are accepted now.

## Left as it is

- Not caught: a name computed at run time (`self[name]`), another name for `self`, `new Date(1).constructor()`, and
  `Intl.DateTimeFormat().format()` without a value. The builder's report names most of these; the brief names none.
- `docs/DECISIONS.md`, `autobuild/SPEC.md`, later briefs and the research document also changed in this range, under the
  heading "TADB replan". That is the replanning between the steps, not the builder's work; it was not reviewed.

## Checked

- About 100 sources tried against `imports.test.ts`, refused and accepted ones; the rest behaved as the brief says.
- Constants, `WireNote`, `index.ts`, `package.json`, `tsconfig.json` and the shared lines match the brief.
- `pnpm test packages/ads-wire-microsoft`: 3 files, 28 tests passed.
- `tadb-checks.mjs` `tests`, `wire`, `scope`: ok. `pnpm install --frozen-lockfile`: ok. `pnpm check:licences`: ok, 809 packages.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: each exit 0. `tsc --noEmit` in the package: exit 0.
- The full `pnpm verify` was not run again after the repair: the brief leaves it to the builder and TADBS14, and only this
  test file changed.
