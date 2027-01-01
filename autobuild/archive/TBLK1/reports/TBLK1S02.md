STATUS: DONE

TBLK1S02 "Only down, and the figure". The full `pnpm verify` was not run, as the brief says: it starts when the gate has committed the work.

Built: `tools/checks/main-version.mjs` (`mainVersionOf`, and `newestMainVersionOf` for the warning); in `blocks-first.mjs` the comparison with main, `--count` and `--blocks`; four fixtures; the `screens` figure in `view`, `progress` and `progressText` of `coord.mjs`; tests; four lines in docs/DECISIONS.md.

Done when
- Fixtures (a ceiling above main's; a new line naming another track; `TBLK12` without `added`; both after TBLK12 is archived): `tools/checks/fixtures/blocks-first/ceiling-above-main`, `new-line-of-other-track`, `new-line-without-added`, `exception-after-tblk12`. `pnpm check:selftest`: each "fails as expected".
- blocks-first.test.ts (`--count`, `--count --blocks` written out; the temporary repositories: no file on main, same file, lower ceiling, exception, new stays line, main moved on with warning and both figures, no origin/main, shallow clone without a common commit; also broken JSON on main) and coord.test.ts (the line; no line and no error without the file, also through a real repository): `pnpm test tools/checks/test/blocks-first.test.ts tools/autobuild/coord.test.ts` gave "Test Files 2 passed (2), Tests 99 passed (99)".
- `node tools/checks/blocks-first.mjs --count --blocks` exited 0 in 0.5 s; output:

Count:
```
route: 69 to convert (39 only expected, no such screen yet), 16 stay
block: 3 to convert (0 only expected, no such screen yet), 4 stay
panel: 0 to convert (0 only expected, no such screen yet), 0 stay
table: 17 to convert (4 only expected, no such screen yet), 0 stay
Hand-coded screens: 89 to convert, 20 stay
Pages per general block (28 pages):
  board: 1
  button: 0
  calendar: 1
  chart: 1
  chat: 0
  datasource.table: 0
  detail: 5
  figure: 2
  form: 10
  list: 10
  module_panels: 3
  tabs: 3
  text: 4
```

- `node autobuild/coord.mjs progress` exited 0 in 8 s. It prints no figure line yet, because main does not have the allow file.
- `pnpm check:selftest` exited 0 in 24.6 s: "selftest ok: 262 fixtures of 46 checks".
- Gate commands: `bash autobuild/steps/tblk1.sh lanes` with the two test files, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, exited 0 ("check ok: ..., blocks-first, selftest").

Deviations:
- The comparison is with main at the merge base, with a warning against the newest origin/main, as the brief says (Q60.2 says origin/main); in docs/DECISIONS.md.
- A file on main that is not JSON, or lacks "lines" or "ceiling", gives "not compared with main" and passes (DECISIONS).
- A line renamed to the name its screen was built under counts as new and needs the TBLK12 exception (DECISIONS). The older sentence "give it the name the screen was built under" is unchanged.
- `main-version.mjs` turns off git transports, so that a partial clone never fetches.
- Code search (rule 14): none; this is platform-specific glue.

Skipped: none.
