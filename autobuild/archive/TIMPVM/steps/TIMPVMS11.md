# TIMPVMS11 · Texts for every notice, and one sign-in from start to finish

The run of this track is archived; the orchestrator runs this step by hand, without `ab.mjs`. Reports go to `autobuild/archive/TIMPVM/reports/`. Do not commit.

## Gate note

As TIMPVMS10, with the i18n tests added (`packages/i18n`, `packages/server/test/connectors`). **No full `pnpm verify`.**

**Reviewer.** You did not see the work. RUN the tests, plant faults (take a text out, let the token answer be stored in the wrong connection, skip the check of the state) and see red. Read each sentence as the person who runs an import and knows nothing of folders' tokens.

## Outcome

Everything the source can say to a person has a sentence in both locales, and the sign-in of the real definition was run once through the framework, against the fake.

## Read

- autobuild/archive/TIMPVM/reports/outside-reading.review.md, section 1 and L1
- packages/server/src/connectors/text.ts, packages/server/src/connectors/locales/en.json; `connectors` in packages/i18n/locales/en.json and ar-XB.json
- packages/server/src/connectors/oauth/{start,callback,flow,state}.ts; packages/server/test/isolation/oauth.test.ts and packages/server/test/connectors/*oauth* (how a flow is driven); packages/server/test/intake/sources/microsoft-connector.test.ts
- packages/server/src/intake/sources/microsoft_contacts.ts, define.ts (`SourceNotice`, `SourceObject`)

## Owns

- the keys below in both locales and in packages/server/src/connectors/locales/en.json; microsoft_contacts.ts only for the two labels
- packages/server/test/intake/sources/microsoft-notices.test.ts and microsoft-signin.test.ts (new)
- autobuild/handoff/TIMPVM/NOTICES.md (new); `- TIMPVMS11:` lines in the track's section of docs/DECISIONS.md

## Do not change

connectors/call.ts, connectors/oauth, packages/egress, TIMPV1's files.

## Interfaces

- **Notices.** `connectors.importNotices.<code>` for every notice code the source can give: one plain sentence for the person who runs the import, with `{{count}}` where it helps, in en and ar-XB (made the way the repository makes ar-XB). Track TIMPVG adds the same group for its codes: add only yours, in the same form, so that a merge keeps both.
- **Codes.** The error codes of the kit that this source ends in (`cursor_expired`, `signed_out`, ...) belong to every source: look for texts that exist; when there are none, list them in NOTICES.md with a proposed sentence each and add none.
- **Objects.** The built-in labels of the two objects come out of the server's catalog (`connectorText`), and stand under `connectors.microsoft_contacts.objects.contacts` and `.contact_groups` in both locales. A folder's name for the default folder, if the source writes one, likewise.
- A test takes the list of codes out of the source files and fails when a code has no text in a locale.
- **Sign-in (L1).** One test file: `startOAuthFlow`, `oauthForward`, `finishOAuthFlow` on a `microsoft_contacts` connection with its own definition (`clientAuth: 'body'`, `extraParams`), the token address served by the fake through the gate; then one `import_account` with the token that was stored. Look for the client secret, the code, the verifier and both tokens in audit rows, outbox, call records, log lines and the finish's answer. State used twice, the state of another tenant, another user of the same tenant, and an expired state are refused, and the token address is not asked.
- **autobuild/handoff/TIMPVM/NOTICES.md**, at most 80 lines, for TIMPVW, whose screens show them: each code, which question gives it, one plain sentence, what the person should do, its key; the object keys; the screens owed (rows of TIMPVMS09's report); what TIMPVW has to bound or know (the lines "For TIMPVW" of docs/ARCHITECTURE.md).

## Done when

- the list of codes in NOTICES.md, in the catalogs and in the source is one and the same, held by the test
- the sign-in test passes and is red for each fault planted (named in the report); the gate's commands exit 0

## Out of scope

A screen; the documents of TIMPVMS12.
