# TIMPVGS04 · Review

No changes needed.

## Checked, by reading

- **Requests.** `google.ts` has one place that builds a request: a GET to the constant host, the id in the path only after
  `^[A-Za-z0-9_-]{20,128}$`, ranges only from `rangeOf` through `URLSearchParams`. No input reaches the host, a parameter's name, a header
  or a placeholder. Unknown inputs and items with other members are refused.
- **Answers.** Missing members are 0, false or empty as the brief says; everything else of another kind throws inside `readAnswer`, so
  it is `bad_answer`. 0, false and `''` as a cell's value stay values; an error's type comes only from the known list; an empty 204
  or 304 is `{ empty: true }`. Masks, inputs, limits and outputs agree with the brief's table.
- **Entry.** Hosts, scope, sign-in addresses, `clientAuth`, `extraParams` and variables as in the brief, and allowed by `checkOAuth`.
  `connections.test` applies `test.ok` to the status also of a failed call, so the 404 of `check_access` does count as working.
- **Shared parts and next steps.** `signInFor`, `SIGN_IN_HOSTS` and `readsOf` are enough for TIMPVGS05; TIMPVGS07 already splits
  `import_heads` by the length of its encoded ranges, so a long address needs no limit here.
- **Tests.** They go through `callConnector` and the gate to the fake. Addresses and masks are typed by hand; refusals are proved
  to make no request and no call record. The changes to `registry.test.ts` and `contract.test.ts` are added lines and the title.
- **Labels, features, `.env.example`, decisions.** All operations and inputs of this step and TIMPVGS05 have a label; both features
  are described as off; the variables are empty.
- **The step's full run.** `.tmp/google-verify-TIMPVGS04.json`: 73148 tests, 73097 passed, 0 failed, 51 skipped; all 61 tests
  of `google-sheets-connector.test.ts` passed, and the numbers per describe are those of the report.
- No frozen contract file changed, no file copied from elsewhere, no secret, nothing outside the step.

## Not proved by anything here

Whether Google answers 404 to the made-up id of `check_access` is not confirmed. The file and the step's report say so; if it is
wrong, the connection test fails on a connection that works. It is for the live check (TIMPVGS10).

## Run

Nothing was run again: nothing was changed, and the brief's gate note asks for no run then.
