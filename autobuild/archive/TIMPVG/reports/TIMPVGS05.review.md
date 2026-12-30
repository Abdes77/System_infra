No changes needed.

# Review of TIMPVGS05: the connector `google_contacts`

Checked, by reading unless a command is named:

- **Requests.** Host, paths, query constants and their order, policy, scope and hosts are those of the brief. The method,
  host and header are constants; the only inputs that reach the address are the checked size and the two checked tokens,
  through `URLSearchParams`. No `{{secret:...}}` placeholder fits the token pattern. Unknown inputs are refused.
- **Answers.** Rows as they come, a missing list is no rows, other shapes and tokens outside the pattern are `bad_answer`.
  An empty 204 or 304 says `empty: true` for the two lists. The `rows` array of that constant is shared between calls, but
  `cleanJson` in `connectors/call.ts` copies every output, so nothing passes from one tenant to another.
- **`google_sheets`.** `reading` through `readingOr` gives the same as before; its test file is unchanged.
- **Test of a connection.** `check_access`, 2xx only, an operation of its own. `ConnectorOperation` has no `sources` yet,
  so leaving it out is right; `rows`, `raw` and `readError` are not set.
- **Head of the file.** Origin of the facts, class of the scope, open points and "nothing checked against Google" are there
  and agree with the table in the report of TIMPVGS01.
- **Tests.** Every describe and case of "Done when" is there, with addresses typed by hand and refusals shown to send
  nothing. Nothing is weakened; the runner, gate and database are real, and only the vendor is the fake.
- **Deviations.** All three are sound. The token pattern takes a plain address, but it is only ever sent as a parameter's
  value on the fixed host.
- **Labels, scope, licences.** Every label key used is in the catalogs. No path outside the step was changed, no frozen
  contract file, and nothing was copied.

Run here: the new test, `google-sheets-connector.test.ts` and `registry.test.ts`: 3 files, 114 tests passed.
Read, not rerun: `.tmp/google-verify-TIMPVGS05.json`, the builder's full run (73,192 tests, 73,141 passed, 0 failed,
51 pending, none of them in these three files). The three phases, the type check of the test and the full `pnpm verify` were
not run again, as the gate note says for a review without a change.
