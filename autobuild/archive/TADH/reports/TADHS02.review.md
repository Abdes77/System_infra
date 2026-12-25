No changes needed.

Verify: not run, nothing changed

(`.tmp/verify-TADHS02.log` ends with `exit 0`; the step's test files, `docs/DECISIONS.md` and `.env.example` are
older than that log.)

## What was checked

- **Scope.** The step's own commit (4cf7f6fe8) holds only tests, the JSON, five lines at the end of `docs/DECISIONS.md`,
  `WRITE_GOLDEN` in `.env.example` (needed by the check `env-example`), the report and `state.json`. The other files of
  the named diff (`records.csv` grants in five existing test files, plan and spec texts) came in through earlier
  commits and merges. `git status --porcelain -- packages/server/src packages/egress/src` prints nothing.
- **The golden values against the code.** `oauth-golden.json` read whole beside `flow.ts` and `callback.ts`: the values
  are what the code does. Every case of the brief has its entry (queries, both hops, repeated finish, `auth_code`
  beside, twice and alone, token answers, `code: 0` with `data`).
- **Later steps.** The JSON agrees with Q41.402 to Q41.404: `auth_code` ignored for these connectors however often it
  occurs, alone `oauth_bad_code`. A new optional member that stays unset makes no difference; one that is set does.
- **The test can fail.** Tried on a temporary copy of the test reading a changed copy of the JSON (`S256` to `S255` in
  one authorize URL): `1 failed | 158 passed`. The copy is removed; the JSON was not touched (sha256
  `11e1178da9895c90f1cc625fd56c137e391a3dd40d39903da5698f0fba7c1600`, as in the step's report).
- **The body limit.** Both sides, text and bytes, a two-byte character at the border, for the gate and the stand-in;
  `callConnector`, the workflow step and the token request take text bodies only. The gate and the stand-in are the
  real code; refused requests open no connection, or leave no call file for the stand-in.
- **Beside the whole suite.** State rows have fixed states of this file only, are deleted by hash before and after, and
  belong to the file's own workspace; environment stubs and the gate are put back.
- **Secrets and licences.** All credentials are constants of the test; nothing was copied, so no `THIRD_PARTY.md` row.

## Commands run

- `pnpm test packages/server/test/connectors packages/server/test/adapters packages/egress`:
  `37 passed | 1 skipped (38)` files, `1020 passed | 3 skipped (1023)` tests; the skips are the live gate test.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.

Frozen contract files changed by the step: none.
