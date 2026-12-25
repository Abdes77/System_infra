STATUS: DONE

# TIMPVJS05 · The connector `jobber`

A connection to Jobber can be signed in, tested and called for reading, against the made-up Jobber only. Nothing was checked against Jobber. The key `intake.jobber` is off.

New:
- `packages/server/src/connectors/types/jobber.ts` (`jobber`, `JOBBER_HOST`, `JOBBER_DOCUMENTS`: the 57 texts that can be sent)
- `packages/server/test/intake/sources/jobber-connector.test.ts` (169 tests)

Added lines: `connectors/types/index.ts`, `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` (list and title), `packages/server/test/connectors/registry.test.ts` (`KEYS`, `KEYS_WITH_OAUTH`), `packages/i18n/locales/en.json` and `ar-XB.json` (generated), `.env.example`, `docs/DECISIONS.md` (four `- TIMPVJS05:` lines).

Package run: 1034 files, 0 red (1,004 passed, 30 skipped as a whole; 20,882 tests passed, 52 skipped; 33 minutes). I did not look into the 30 skipped files; none is among the files the gate of this step runs.

Changes to earlier steps: `packages/server/test/intake/sources/fakes/jobber.ts`. A document may give its list another name in the answer (an alias); `hide` and `edit` did not find such a list. Two tests in `jobber-fake.test.ts`: "hides a list the document gives another name, under the name Jobber knows", "writes into a list the document gives another name". `fakes/jobber-schema.ts` and `jobber-fields.ts` are unchanged.

## Done when

- Describes `registered`, `fixed documents`, `import_account`, `import_page`, `import_rest`, `import_fields`, `current_account` (through `connections.test`: a good answer passes; a hidden, a throttled and a refused one in a 200 give `invalid_answer`), `refuses` (over 300 bad inputs, each called: no request, no call record), `errors in a good answer`, `limits`, `sign-in`, `secrets`, `who can call`: `node autobuild/steps/timpvj-checks.mjs tests TIMPVJS05` printed `timpvj-checks tests: ok`.
- `node autobuild/steps/timpvj-checks.mjs types TIMPVJS05`: `timpvj-checks types: ok`.
- `pnpm test packages/server/test/connectors packages/server/test/intake/sources packages/api-contract packages/config packages/i18n`: `Test Files 107 passed (107)`, `Tests 3530 passed (3530)`.
- `node tools/verify.mjs --only typecheck` with `--only lint`: exit 0. `--only check`: `check ok: ...`, `verify: ok in 55.7 s`. `node tools/db/ensure.mjs`: `db ok`.
- DECISIONS says that `intake.jobber` is granted to no workspace, a test workspace included, before TIMPVH and TIMPVGS10a are in main. (The automated tests switch it on in tenants they make in the test database.)
- `node autobuild/steps/timpvj-checks.mjs lists` reads this report, so it is run after it, as the brief says.
- No full `pnpm verify`: the run of TIMPVJS07b covers this step.

Also compared once with a throwaway script: every document of the report of TIMPVJS02 is in the set word for word, but for the two of `quote_lines` and `client_notes`, which this brief changes; the set holds nothing else but those two and the two for `ids_only`.

## Known gaps

- **Medium, owner TIMPVG (TIMPVGS10a, not in main):** a token the vendor writes in JSON `\u` escapes passes `connectors/call.ts`. No test expects it.
- **Until TIMPVH:** a workflow step can call `import_page` on a colleague's sign-in today. No test expects the call to succeed. `ConnectorOperation` has no `sources` yet, so none is set; whoever merges second adds `['import']` to every `import_*`.

## For later steps

- `import_page` with `quote_lines` stands under `data.quote_lines`, with `client_notes` under `data.client_notes`, with `ids_only` under `data.quote_ids` and `data.client_ids`; all other lists under their own names. A test that writes an answer by hand has to use these names; `fake.edit` does it.
- `import_rest` gives the lines or notes themselves as `rows`. A parent that is not there is `{ rows: [], gone: true }`.
- An empty 204 or 304 is `{ rows: [], empty: true }` for the three operations that give rows, without `total`; for the account it is `bad_answer`.
- An answer with an error is `{ error }` alone, without `waitMs` or `old`. The operations for the account give no `waitMs` and no `old`.
- `updated_since` takes parts of a second and `Z` or `+00:00`. `newest_first` and `ids_only` may be `false` where the list knows them, and are refused elsewhere, `false` too.

For TIMPVJS10 (protected files):
- `docs/HUMAN_TODO.md`: the app at Jobber needs `OAUTH_JOBBER_CLIENT_ID` and `OAUTH_JOBBER_CLIENT_SECRET`; the redirect address is `https://app.<APP_DOMAIN>/api/connections/oauth/callback`; scopes are ticked on the app, reading only.
- `docs/THREAT_MODEL.md`: the two gaps above; removing a connection leaves the grant at Jobber, since no revoke address is known.

Existing code (rules 14 and 15): nothing searched. The sign-in, refresh, gate and call are the platform's own; the requests are constant texts, so no GraphQL client is needed. The owner's repository cannot be reached from this build (TIMPVJS01). Nothing was copied, so `THIRD_PARTY.md` needs no row.

Deviations:
- Four documents name their list with an alias (`quote_lines: quotes(...)`), which neither the brief nor the report of TIMPVJS02 has. An operation's `read` is not told what was asked, and the brief wants a page whose lines are missing to be `bad_answer`; without a name of its own it looks like a page of bare parents. Whether Jobber takes an alias is as unconfirmed as the rest; it is part of GraphQL itself.
- Beyond the brief: error codes and the words of a hidden object are compared without regard to capitals; `errors` that is neither a list nor `null` is `bad_answer`; an `account` without an id as text is `bad_answer`; `import_fields` asks 50 definitions a page and does not hand on their sum.

Skipped: the live call (out of scope; TIMPVJS09, whose `docs/HUMAN_TODO.md` entries TIMPVJS10 writes).
