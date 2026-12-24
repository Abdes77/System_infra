# TAS5S17r · Documents, the live checks, and the page that waits

## Outcome

Somebody who builds the page `/shared/<id>`, the assistant's "share" or another way to share (chat, telephone) finds what a
share is, who sees what, and what to do, without reading the code. What this build could not do (a mail to a real address, the hosted
renderer, the page) stands where the owner and the next session look, so that nobody switches the feature on before its page
exists. Added text only, in plain English, each sentence true of the code as it is.

## Read

- `packages/server/src/share/*.ts`, `packages/server/src/procedures/screens-shared.ts`, `packages/server/src/jobs/screens-share-expire.ts`, `packages/server/src/reports/may-export.ts`, `packages/server/src/emails/screen-share.tsx`
- `autobuild/reports/TAS5S01.md` to `TAS5S14r.md`: "Deviations", `UI deferred:`, `Skipped:`, `For the chain session:`; `TAS5S14r.review.md` and `TAS5S16r.md` whole; `docs/DECISIONS.md` from `## Final build, track TAS5` on
- for the style: `docs/ARCHITECTURE.md` lines 9807 to 9843 ("## Screens made of blocks (track TAS10)", which yours stands on: do not say it again); `docs/HOWTO.md` "Add a job" (line 707) and "Let a block be used in a screen" (line 18); `docs/THREAT_MODEL.md` lines 783 to 803
- `docs/HUMAN_TODO.md` lines 541 to 560 and its last section; `docs/REQUIREMENTS.md` section 23 (screens are built with their feature since 23 December 2026); `apps/client/src/router.tsx` lines 347 to 374 and `apps/client/src/views/not-found.tsx` (what an unknown path shows)

## Owns

- `docs/ARCHITECTURE.md`: a new last section `## Sharing a screen (track TAS5)`; `docs/HOWTO.md`: `## Add another way to share` after "Add a schedule"; `docs/THREAT_MODEL.md`: a section `## Sharing a screen (track TAS5)` with a table as T14E's; `docs/DECISIONS.md`: lines under the track's heading
- `docs/HUMAN_TODO.md`: a new last section `## Sharing a screen (track TAS5)` with four items and a table of three rows, `| Track | Step | What the screen must do | API procedures |`. **Nothing in `autobuild/UI_DEFERRED.md`**: since 23 December 2026 no new row goes there (rule 16)

## Do not change

- What others wrote, any code, `docs/plan/**`, `docs/design/**`, `docs/contracts/**`.

## Interfaces

- **Architecture** (at most 70 lines): the two tables and why `keep`; the four procedures and the feature, off, with `assistant.screens`; what is stored (the screen checked for the sender) and what a viewer gets (`openShared`, `dropText`); the copy (`screenPage`, `buildPrint` with a given `page`, `makeScreenCopy`, `mayExport`, `mayExportTypes`, `exportAccess`: what the sender may export, the line that says so, and what `missing` counts and does not); the job with its table of kills, claim and lease, the key, `messageId` and `keyTaken`, 409, the 23 hours; `rights_changed` and the fresh caches; the daily job; the states and what the sender is told; what the audit holds; the tests and the three KPI lines; that the page is not built and what an open link shows until then (`docs/HUMAN_TODO.md`, `TAS5-3`); that only a person signed in may call the four procedures, however they signed in, and no API key; what other tracks do (TAS8's rows, TAS4 and TAS7 the button).
- **How-to**, numbered: a new way to send is a new recipient channel behind the same row; a share is created only by `createShare` with a screen from `checkScreen`; a link goes out as it is, a copy only after `mayExport`, `mayExportTypes` and `permissionsVersion`, and only through `makeScreenCopy`; claim, send with a key that never changes, record under one's own lease; what a message may say of title and note; audit with counts and fingerprints only; states mapped to the four words; the class `always`; which tests to extend (crash points, KAS15, the markers). Also: a new block type of a screen needs its row in `screenPage`, beside what "Let a block be used in a screen" asks for.
- **Threat model**, a row each with what stops it (file and test): a colleague opening a link; an outsider with a forwarded mail; an API key asking for a share; somebody the company's directory took out; a sender who lost a right or left; a sender who mails out what they may see but not export; planted text that asks to share; the sender's text as a header, HTML, link or our own words; the mail limit through the audience; a killed worker; **who is a member shown by `sent` beside `not_sent` where mail to outsiders is held: accepted, with the reason**.
- **Decisions**, one line each, if no step has written it: a live link carries no text of the screen, so a list filtered by an amount or a typed text is missing for others; 90 days, taken back at once, dead when its owner leaves; a copy cannot be called back; "may export" is two questions in one file, the workspace's features (`mayExport`) and the person's `export` rule (`mayExportTypes`, `exportAccess`), which corrects the line of the part 46 design that no right to export per role exists; the second table and the added columns; queue `bulk`; a web address in a note is not refused; the reason is never told, and what `not_sent` still shows; clause 5.7. Write `- TAS5S17r: ...`.
- **HUMAN_TODO**, each with a line "Confirm:": `TAS5-1` (Claude, once the hosted PDF service and the mail account exist) on the test tenant switch on `assistant.screens`, `assistant.share`, `records.csv` and share 12 blocks as a copy and as a link to an address outside: both mails once, the figures of the app in the PDF, under a minute, kind `screen_share` in the e-mail log. `TAS5-2` (Claude) the same with the worker stopped during the send and started again: one mail, the row says `sent`, also for the copy (the provider's 409). `TAS5-3` (Claude, before `assistant.share` is switched on for anybody) the three screens of the table below it are built, the page `/shared/<id>` is in the app and `e2e` has a test with two people of different roles; until then a link in a mail leads to "Page not found", signed in or not, with nothing about the share, and the feature is in no plan. `TAS5-4` (when TAS8 is in `main`) the four rows in `packages/server/src/assistant/rules/screens.ts`, unless they are there: `node tools/checks/assistant-actions.mjs`.
- **The table of screens** under `TAS5-3`, each row starts `| TAS5 |`: (S11) the page `/shared/<id>`: signed in as everywhere, else the sign-in, then the page; draws `AnswerScreen`; the typed title and who shares; how many parts this person may not see; a plain text when the screen is null and one for every `NOT_FOUND`; the feature is not switched on before it exists. `screens.sharedGet`. (S10) the share form: copy or live link, up to five addresses, title, note; a live link carries no text of the screen and leaves out lists filtered by an amount or a typed text; the share form stands beside a made screen (the row "Keep" and "Share" of TAS10S06 in `autobuild/UI_DEFERRED.md`); a copy holds today's figures of what the sender may export and cannot be called back; `share_no_export` leaves the link. `screens.share`. (S05) own shares with their state and each address, take back. `screens.sharedList`, `screens.sharedRevoke`.
- Read the client files before you write what an unknown path shows, and correct the sentence when the code says otherwise.

## Done when

- The headings, the words the plan's checks look for, the four items and the three rows are there (print the checks of TAS5S17r in `autobuild/plan.json` and run them); every file, function and command named exists (`grep` each).
- `node tools/verify.mjs --only check` and `pnpm test packages/api-contract/test/contract.test.ts` (it reads `docs/ARCHITECTURE.md`) exit 0. A full `pnpm verify` is not needed: no code changes.

## Out of scope

- The documents of the assistant and of TAS10, building the page, running a live check.

## Rules for this step

- Each choice this brief leaves to you: one line `- TAS5S17r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started.
