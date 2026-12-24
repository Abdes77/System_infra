STATUS: DONE

TPO9S02: `rulesOf(network)` answers the rules of the seven networks, one JSON file each in `packages/posts/src/rules/`, every number with its page; a file with a number without a source is refused.

Verify: exit 0 in 1921 s
(`pnpm verify`, run once, last: 1,925 test files passed, 28 skipped; 79,059 tests passed, 51 skipped.)

Package tests: 0.5 s

## Done when

1. `test/rules.test.ts`, run by `pnpm exec vitest run packages/posts`: "Test Files 5 passed (5), Tests 286 passed (286)".
   - the seven files are read and taken by `readRules`;
   - per network a golden object written by hand from the brief's table, and a hand-written list of the sources (path, page, day, confirmed), so every (f) is `confirmed: false` and nothing else is;
   - notes: every unconfirmed source has one; the confirmed ones with a note are listed by name;
   - planted faults, each refused with its path: a number without source, a wrong path, unknown members, false days, a page that is not https, a missing note, `from` above `to`, and several problems in one error;
   - frozen at every depth; `rulesOf('__proto__')`, `constructor`, `''` and others throw a TypeError.
2. The gate's commands, all exit 0:
   - `node autobuild/steps/tpo9-checks.mjs step TPO9S02`: "tpo9 step TPO9S02: ok"
   - `node tools/verify.mjs --only typecheck`: "verify: ok"; `--only lint`: "verify: ok in 8.9 s"; `--only check`: "verify: ok in 61.1 s" (36 checks and the selftest)

## What was built

- `src/rules/<network>.json` (7), `src/rules/schema.ts` (`readRules`), `src/rules/index.ts` (`rulesOf`); `rulesOf` exported from `src/index.ts`.
- `zod` (catalog) as the package's one dependency; `pnpm-lock.yaml` updated.
- `test/rules.test.ts`; five lines at the end of `docs/DECISIONS.md`.

Existing code: `zod`, already in the catalog, as the brief says; nothing else searched.

Deviations:
- `test/surface.test.ts` refused any `dependencies` in `package.json`, but the step needs `zod` at run time. It now expects exactly `{ zod: 'catalog:' }`; the check for `@erp/` names is unchanged. `test/pure.test.ts` lists `zod` for `src/rules/schema.ts` alone.
- TikTok's `comments` source (T3, a page not fetched) is `confirmed: true` as the brief says, and carries a note that says so. The `text.count` source of X (XT) carries a note too.
- A source for a value that is `null` counts as a source for a path that is not there.

Skipped: none. No page was read again (out of scope).
