# Review of TIMPVMS03 · The connector `microsoft_contacts`, its feature key and labels

No changes needed.

## What was checked

By reading the diff, the brief, `registry.ts`, `call.ts`, `answer.ts`, `oauth/flow.ts`, `connections.test` and `pipedrive.ts`:

- **Operations.** Paths, query, headers, policy, inputs and outputs of all nine follow the table of the brief; one function builds every request, always a GET on the constant address. No `rows`, `readError` or `raw`; `ConnectorOperation` has no member `sources` today, so none is set.
- **Inputs.** The id and token patterns are anchored and allow exactly the signs of the brief; no slash, dot or percent sign fits into an id, no brace into a token. Unknown inputs and two places at once are refused before anything is sent.
- **Links.** The host is compared as written and as parsed, the path as parsed; name and value are decoded once, `+` stays `+`. Exactly one place, of the kind the answer allows. Nothing the vendor sends becomes an address.
- **Empty and odd answers.** Only an empty 204 or 304 gives `empty`; an empty 200, the word `null` and rows that are no objects are `bad_answer`. Errors inside `read` stay inside `readAnswer`.
- **Sign-in.** Addresses, scopes, `body` proof and variables as the brief says; empty variables count as no client. The scopes in Microsoft's token answer are not compared with those asked for, so an answer without `offline_access` does no harm.
- **Tests.** They run the real gate against the fake and compare whole addresses, headers and outputs. The whole token address is asserted before the path is changed for the fake; rotation is proved by a second refresh. Nothing is weakened or skipped.
- **Shared lists.** Own lines only; the feature is off; `.env.example` holds no value and leaves the app's own `MICROSOFT_*` variables alone. No frozen contract file changed. Nothing was copied from outside, so no `THIRD_PARTY.md` row is needed.

## Remarks, not repaired (low)

- An id `delta` fits the pattern the brief sets, so `import_person` with it reads the list of changes as if it were a person. It is still a GET, and only the vendor can send such an id. The brief of TIMPVMS06 makes the source check the id of a person it looked up; TIMPVMS07 should check that the same holds for `import_folder` and `import_group`.
- The test of a connection counts a 200 as success whatever its body holds: `connections.test` hands only the status to the connector. Every connector has this; it is not a matter of this step.
- `only`, `whole`, `textLike`, `given` and `refuse` stand in `pipedrive.ts` and `microsoft.ts` alike. `pipedrive.ts` is frozen for this step and exports none of them; the DECISIONS line says so.

## What was run

- The step's three test files: 153 passed, none failed or skipped.
- `tsc` on the step's test file: exit 0.
- The gate's two line counts, and its command that reads the full run: exit 0. The seven shared files still have the hashes noted before that run; the copy holds 73,134 passed, 51 skipped, none failed.
- Not run again, as the gate note says for a review without a change: the three phases and the full `pnpm verify`. For these this review rests on the step's report and on the copy of the test results.
