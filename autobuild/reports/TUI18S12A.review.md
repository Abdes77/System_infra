# TUI18S12A: review

Two faults found in the step's code, both fixed with a test that failed on the builder's code. Eight planted faults were caught by no test; the missing tests are written. One fault older than this step is left open (see "Left open"). No protected path and no frozen contract file was changed; no file was copied from elsewhere.

`IS` = `apps/client/src/views/settings/inbox-setup`.

## Problems found and fixed

1. **"Nothing changed" after a save whose answer was lost (medium).** Mailbox, website chat, test channel and Meta edit. A person renames a channel, the server stores it, the answer is lost. They put the old name back and press "Save": the form compared with the channel as first read, found no change, closed as after a save and sent nothing. The new name stayed stored. Now, after a lost answer (no answer, 408, 5xx), the form sends; the old version then conflicts, the channel is read again, and the next "Save" is judged by what is stored. After a plain refusal an untouched form still closes without sending.
   - `answerLost` moved from `IS/knowledge/use-source.ts` to `IS/parts/error-text.ts`, so that both use one function. It now answers false for "no error".
   - If the lost save was in fact not stored, the next "Save" is one unneeded write (a new version and an audit row).
2. **A password made of spaces was dropped without a word (low).** `isChanged` trimmed it away, while `secretsFrom` sends it: the mailbox form closed as if saved. A password now counts as typed exactly when it is sent, and the server answers it.

## Planted faults

18, one at a time, each taken out again; `IS` was compared with a copy afterwards and was the same.

- **Caught at first (9):** the lost answer ignored in each of the four forms; an error without a code not taken for lost; the typed ids sent instead of the locked ones; "no" to the AI question also discards; the AI question stays open after yes; "New secret" gives the wrong reason.
- **Missed at first, now caught (9):** the question names the first connection and not the chosen one; the order of the sites ignored; every error taken for a lost answer; "yes" takes the focus when a question opens; a refused AI mode not drawn as a failure; the switch without its "not allowed" cursor; the website's address and a fact's page without `dir="ltr"`; an unsaved change that does not stand out.

"Every error taken for a lost answer" is a fault in my own repair, so 8 of the missed ones are in the builder's code.

Before the repairs, the four tests of problem 1 and the one of problem 2 were run on the builder's code: all five failed.

## Forms (board order 330)

Read from `forms-as-stored.test.tsx` and its run. It uses the contract's input schemas and the server's own schemas with a faked API, not a database.

| Form | New, only what is required | Untouched save |
|---|---|---|
| Mailbox | the two servers, `fromName: null`; stored equals the server's own | sends nothing |
| Website chat | `allowedOrigins: []`; stored equals a call without settings | sends nothing; a rename sends `name` only |
| Test channel | `kind`, `name`, `externalId`, `secrets` | sends nothing |
| WhatsApp, Messenger, Instagram | the connection with the typed ids only, then the channel | sends nothing |
| AI settings | one switch equals `parseAiSettings({ enabled: true })` | "Save" is off; unreadable settings ask first |

Missing or empty sites, servers, ports and AI limits are not read as "no limit".

## Left open

- **AI settings after a lost answer (older than this step, from S08; not repaired here).** Switch AI replies on, "Save", the answer is lost although the server stored it, switch them off again. Confirmed with a temporary test: the server has them on, while the page shows them off, says "No unsaved changes" and keeps "Save" off, beside "The server did not answer". It lasts until the settings are read again. It is the same kind of fault as problem 1, but that form's rule for "nothing changed" is not among this step's repairs. It should get a step: keep "Save" on after a lost answer, or read the settings again.
- The server faults under `Defects:` in the builder's report were not checked again.

## Checked, no change needed

- The question before unreadable AI settings are replaced: after the page's own check, again after a refusal and after a conflict, gone when the settings can be read.
- The Instagram question: only for ids that are not locked, not for a new connection, Messenger or an id that cannot be one.
- "New secret" while a conflict is read or could not be read.
- `bindInbox` is still called by its path; the reserved-names test changed only the path it names.
- The changed classes, read in the diff. `**:scroll-mb-40` and `empty:absolute` are in the built CSS.

Not done: no full `pnpm verify` (the brief says so for the reviewer) and no browser run. My changes touch no class and no layout; the builder's browser check was not repeated.

## Ran

On the final code:

- `pnpm typecheck` 0, `pnpm lint` 0, `node tools/verify.mjs --only check` 0
- `pnpm test apps/client/test/inbox-setup packages/i18n apps/client/test/reserved-client-names.test.ts`: 23 files, 884 tests passed
- `pnpm i18n:test-language` and `cmp`: equal
- `pnpm bundle:report`: 0, shell gzip 320.29 kB (limit 320.62)

Before that:

- the five new tests on the builder's code: 5 failed, 95 passed in the two files
- `pnpm test apps/client/test/inbox-setup` once per planted fault: 18 runs, then 9 again with the new tests, all 9 caught
- a temporary test for "Left open", since removed

The two report-line checks of the plan were not run as commands; both lines stand in the builder's report.

## Read

- `autobuild/RULES.md`, the brief, the plan's entry of the step, the builder's report, `autobuild/specs/TUI18/FORMS_LOOKBACK.md`, `autobuild/reports/TUI18S12.review.md` (in part)
- The diff of `apps/client/src`, `docs/DECISIONS.md` and `en.json` in full, of `ar-XB.json` in part, and of the tests
- `IS/meta/{MetaForm.tsx,meta-flow.ts}`, `IS/ai/ai-page.tsx`, `IS/website/WebsiteForm.tsx`, `IS/mailbox/mailbox-form.ts`, `IS/parts/{action-button,form-drawer,conflict,question}.tsx`, `IS/parts/{use-send,queries,error-text,bind-inbox}.ts`, `IS/pages.ts`, `apps/client/src/page-chunk.tsx`
- In part: `IS/mailbox/MailboxForm.tsx`, `IS/test-channel/TestChannelForm.tsx`, `IS/ai/{HoursTab,OnOffTab}.tsx`, `IS/knowledge/{use-source.ts,WebsiteSource.tsx}`, `packages/ui/src/components/ui/sheet.tsx`, `apps/client/test/inbox-setup/harness.tsx`

## Changed

- `IS/parts/error-text.ts`, `IS/knowledge/{use-source.ts,WebsiteSource.tsx}`, `IS/mailbox/{MailboxForm.tsx,mailbox-form.ts}`, `IS/website/WebsiteForm.tsx`, `IS/test-channel/TestChannelForm.tsx`, `IS/meta/MetaForm.tsx`
- `apps/client/test/inbox-setup/`: `ai-page`, `forms-as-stored`, `knowledge-facts`, `knowledge-website`, `mailbox`, `meta-form` and `website` tests
- `docs/DECISIONS.md`: two lines
