# TAS5S17r · Documents and the live checks

## Outcome

Somebody who puts the share form beside a screen, builds the assistant's "share" or another way to share (chat, telephone) finds what a
share is, who sees what, and what to do, without reading the code. What this build could not do (a mail to a real address, the hosted
renderer, a link on a real telephone) stands where the owner and the next session look, so that nobody switches the feature on before that is
tried. Added text only, in plain English, each sentence true of the code as it is.

## Read

- `apps/client/src/shared-link.ts`, `apps/client/src/views/shared-screen.tsx`, `apps/client/src/views/settings/shared.tsx`, `packages/runtime/src/share/*`, `e2e/a11y/shared-screens.spec.ts`
- `packages/server/src/share/*.ts`, `packages/server/src/procedures/screens-shared.ts`, `packages/server/src/jobs/screens-share-expire.ts`, `packages/server/src/reports/may-export.ts`, `packages/server/src/emails/screen-share.tsx`
- `autobuild/reports/TAS5S01.md` to `TAS5S14r.md` and `TAS5S18.md` to `TAS5S25.md`: "Deviations", `Skipped:`, `For TAS7:`, `For TUI01:`, `For the chain session:`; what the older ones say under `UI deferred:` is built since; `TAS5S14r.review.md` and `TAS5S16r.md` whole; `docs/DECISIONS.md` from `## Final build, track TAS5` on
- for the style: `docs/ARCHITECTURE.md` lines 10034 to 10070 ("## Screens made of blocks (track TAS10)", which yours stands on: do not say it again); `docs/HOWTO.md` "Add a job" (line 753) and "Let a block be used in a screen" (line 18); `docs/THREAT_MODEL.md` lines 872 to 892
- `docs/HUMAN_TODO.md` lines 549 to 568 and its last section ("Advertising: the door to the platforms (track TADH)"); `docs/REQUIREMENTS.md` section 23 (screens are built with their feature since 23 December 2026)

## Owns

- `docs/ARCHITECTURE.md`: a new last section `## Sharing a screen (track TAS5)`; `docs/HOWTO.md`: `## Add another way to share` after "Add a schedule"; `docs/THREAT_MODEL.md`: a section `## Sharing a screen (track TAS5)` with a table as T14E's; `docs/DECISIONS.md`: lines under the track's heading
- `docs/HUMAN_TODO.md`: a new last section `## Sharing a screen (track TAS5)` with four items. **No table of screens there and nothing in `autobuild/UI_DEFERRED.md`**: the screens are built (rule 16)

## Do not change

- What others wrote, any code, `docs/plan/**`, `docs/design/**`, `docs/contracts/**`.

## Interfaces

- **Architecture** (at most 85 lines): the two tables and why `keep`; the four procedures and the feature, off, with `assistant.screens`; what is stored (the screen checked for the sender) and what a viewer gets (`openShared`, `dropText`); the copy (`screenPage`, `buildPrint` with a given `page`, `makeScreenCopy`, `mayExport`, `mayExportTypes`, `exportAccess`: what the sender may export, the line that says so, and what `missing` counts and does not); the job with its table of kills, claim and lease, the key, `messageId` and `keyTaken`, 409, the 23 hours; `rights_changed` and the fresh caches, asked again before each mail (TAS5S22), and that a list that cannot be read makes the job come again instead of mailing an empty one (`print/load.ts`, a given page only, TAS5S21); the daily job and its slices (TAS5S23); that an export of the tenant (track T11F, which takes its tables from the catalog) holds both tables, addresses and notes included for as long as the rows hold them, and a deletion of the tenant removes them; the states and what the sender is told; what the audit holds; the tests and the three KPI lines; the screens: `/shared/<id>` with its states and its one text for every no, the search member `shared` of `/login` and why no address is taken from there, `ShareScreen` of `@erp/runtime` with the line that mounts it, where it stands today and why only for the owner, `/settings/shared`; the browser test and its time; that a link is tried on a telephone before a customer gets the feature (`docs/HUMAN_TODO.md`, `TAS5-3`); that only a person signed in may call the four procedures, however they signed in, and no API key; what other tracks do (TAS8's rows, TAS7 the form beside a screen the assistant made, TUI01 the menu entry).
- **How-to**, numbered: a new way to send is a new recipient channel behind the same row; a share is created only by `createShare` with a screen from `checkScreen`; a link goes out as it is, a copy only after `mayExport`, `mayExportTypes` and `permissionsVersion`, and only through `makeScreenCopy`; claim, send with a key that never changes, record under one's own lease; what a message may say of title and note; audit with counts and fingerprints only; states mapped to the four words; the class `always`; which tests to extend (crash points, KAS15, the markers). Also: how to put the form beside a screen (`<ShareScreen screen={screen} />`, beside `AnswerScreen` and never inside it); a new block type of a screen needs its row in `screenPage`, beside what "Let a block be used in a screen" asks for.
- **Threat model**, a row each with what stops it (file and test): a colleague opening a link; an outsider with a forwarded mail; an API key asking for a share; somebody the company's directory took out; a sender who lost a right or left; a sender who mails out what they may see but not export; planted text that asks to share; the sender's text as a header, HTML, link or our own words; a sign-in link that wants to lead elsewhere; the next person at the same browser; the mail limit through the audience; many mails to strangers from one person (**accepted for now**: 50 shares of 5 addresses a day, no limit for one address, the question to the owner is C46-1 in `docs/OPEN_QUESTIONS.md`; the workspace's own `email.perDay` and the pause after bounces and complaints of `email/reputation.ts` stand behind it, and that pause stops all external mail of the workspace); a web address as the title or the name of the sender (TAS5S24); a database that fails while the copy is made (TAS5S21); a killed worker; an export of the tenant that holds the addresses and notes of its shares (accepted: it is the tenant's own data, made by staff on request, and the rows lose them after 30 days); a queued share of a workspace whose payment stage changed (accepted, TAS5S22); **who is a member shown by `sent` beside `not_sent` where mail to outsiders is held: accepted, with the reason**.
- **Decisions**, one line each, if no step has written it: a live link carries no text of the screen, so a list filtered by an amount or a typed text is missing for others; 90 days, taken back at once, dead when its owner leaves; a copy cannot be called back; "may export" is two questions in one file, the workspace's features (`mayExport`) and the person's `export` rule (`mayExportTypes`, `exportAccess`), which corrects the line of the part 46 design that no right to export per role exists; the second table and the added columns; queue `bulk`; a web address in a note is not refused; the reason is never told, and what `not_sent` still shows; clause 5.7; what TAS5S11r and TAS5S21 to S25 wrote is there already and is not said twice. Write `- TAS5S17r: ...`.
- **HUMAN_TODO**, each with a line "Confirm:": `TAS5-1` (Claude, once the hosted PDF service and the mail account exist) on the test tenant switch on `assistant.screens`, `assistant.share`, `records.csv` and share 12 blocks as a copy and as a link to an address outside: both mails once, the figures of the app in the PDF, under a minute, kind `screen_share` in the e-mail log. `TAS5-2` (Claude) the same with the worker stopped during the send and started again: one mail, the row says `sent`, also for the copy (the provider's 409). `TAS5-3` (Claude, before `assistant.share` is switched on for a customer) on the test tenant open the link of a real mail on an iPhone and an Android telephone, signed out, as a colleague with fewer rights: the sign-in, then the screen, without what they may not see; take it back, and it does not open; and look whether TAS7 has put the form beside the assistant's screens and TUI01 the entry in the menu: without the first nobody can begin a share in the app, and the feature stays in no plan. `TAS5-4` (when TAS8 is in `main`) the four rows in `packages/server/src/assistant/rules/screens.ts`, unless they are there: `node tools/checks/assistant-actions.mjs`.
- Read the client files before you write what a screen shows, and correct the sentence when the code says otherwise.

## Done when

- The headings, the words the plan's checks look for and the four items are there (print the checks of TAS5S17r in `autobuild/plan.json` and run them); every file, function and command named exists (`grep` each).
- `node tools/verify.mjs --only check` and `pnpm test packages/api-contract/test/contract.test.ts` (it reads `docs/ARCHITECTURE.md`) exit 0. A full `pnpm verify` is not needed: no code changes.

## Out of scope

- The documents of the assistant and of TAS10, changing a screen, running a live check.

## Rules for this step

- Each choice this brief leaves to you: one line `- TAS5S17r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started.
