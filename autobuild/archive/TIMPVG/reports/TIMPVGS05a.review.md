# Review of TIMPVGS05a

One problem fixed, in a text that is to state the gap truly. No fault was found in the code of `google.ts`, and it was not changed.

## Found and changed

1. **Medium: the threat model said too little about who can reach a colleague's spreadsheet.** It said that a step gets the title and the tab names
   "if its id is known", as if the id were a protection. It is not: every call record keeps its path, `/v4/spreadsheets/<id>`, for 90 days, and
   `connections.calls` gives it to whoever holds `config.edit.workflows`, the same right that builds workflows. The paragraph "The workflow gap, until
   TIMPVH" now says so. A new test in `who can call` shows it: a second builder, who signed in nothing, reads the id after an import; a person without
   the right gets 403. One DECISIONS line tells TIMPVH. The list of calls itself is not this step's to change, and stays so after TIMPVH.

Files changed: `docs/THREAT_MODEL.md` (inside the one paragraph), `docs/DECISIONS.md` (one line at the end),
`packages/server/test/intake/sources/google-connectors.test.ts` (one test, one more person in its workspace). No frozen contract file.

## Seen, not changed

- When TIMPVH refuses `import_*`, eight tests of `who can call` turn red, not only the five marked "GAP until TIMPVH": also the test of whose run it is
  (it uses `import_count`) and the two about cells of a sheet (their detail is `invalid_input` today). TIMPVH has to turn those as well.
- What a revoke does at Google and the form of its tokens rest on memory, as the texts say. Google was not called.

## Run

- `google-connectors.test.ts` alone: 55 passed (54 before the new test).
- Once, after the last change: `test/connectors`, `test/intake/sources`, `test/procedures`, `test/workflows/connector-step.test.ts`: 99 files,
  2,305 tests passed, none failed, 280 s (`.tmp/google-review-TIMPVGS05a.log`). No full `pnpm verify`, as the brief says.
- `tsc` of the four test files as the gate does it: exit 0. `typecheck` with `lint`: exit 0 (after formatting the changed test). `check`: exit 0. The
  `check` ran before that formatting, which only broke one line of the test into several.

## Each repair undone for a moment (files restored from a copy)

| Undone | Tests that turned red |
| --- | --- |
| the old token pattern | 4 of `tokens` |
| a pattern that takes the braces | 2 of `tokens` |
| the revoke address back | both of `removal`, and 7 of `who can call`, whose sign-ins the made-up revoke ended |
| one shared empty list in `import_groups` | 2 of `fresh answers` |
| a refusal of `import_*` for a workflow, put into `call.ts` | 8 of `who can call`, all five "GAP" tests among them |

## Read, and tried without finding a fault

- Read: `google.ts`, `oauth/flow.ts`, `oauth/store.ts`, `oauth/revoke.ts`, `connectors/call.ts` to its end, `procedures/connections.ts`,
  `workflows/steps/callConnector.ts`, `readAnswer`, and how a run's variables become formula values (`workflows/plans.ts`).
- Every caller of `callConnector` in `packages`: the workflow step, `connectorRows` (data sources and scheduled imports, refused without `rows`), the test
  of a connection (the constant `check_access`), the source runner, and the inbox and Calendly, whose code names the operation. Only the step lets a
  person choose an `import_*` operation.
- A later step cannot read the list of people: a declared output is a text, number, date or boolean, and anything else is empty.
- Throwaway test through the real gate, deleted: 13 tokens, among them `%7B%7Bsecret:oauthAccessToken%7D%7D`, its doubly encoded form, `&fields=x&key=y`,
  `../../v1/people`, `//evil.example/#`, `@evil.example`, `+`, `%` and `%00`; 7 tab names, among them `{{secret:oauthAccessToken}}`, `'!A1:B2` and `&ranges=x`.
  Each arrived as one unchanged value on the fixed host and path, and no secret was filled in.
- The removal: no path to Google is left without the address; the audit row says `none`; the box and both tokens are searched for in every tenant table.
- The figures of the threat model: 16 KB for a step's answer, 90 and 400 days, match `advance.ts` and `workflows-cleanup.ts`.
