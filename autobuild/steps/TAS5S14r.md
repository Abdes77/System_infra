# TAS5S14r · Independent review: what of one person's screen reaches another?

## Outcome

Two agents that built none of this look at the code that brings one person's screen to another: first you (the builder of this
step) answer all eleven questions, repair and prove; then the independent reviewer answers the eight about who sees what. If you built or reviewed another step of
this track, say so in the first line under `STATUS`.

## Read

- `docs/design/part-46.md`: D14, D15, D16; cases 4, 12, 13, 18 of section 5.2; clause 5.7 in section 6
- `packages/server/src/share/*.ts`, `packages/server/src/procedures/screens-shared.ts`, `packages/server/src/jobs/screens-share-expire.ts`, `packages/server/src/reports/may-export.ts`, `packages/server/src/emails/screen-share.tsx`, `tenantMemberByEmail` in `packages/server/src/auth/members.ts`, `keyTaken` in `packages/server/src/email/tenant-mail.ts`, `packages/api-contract/src/contract/screens-shared.ts`, `packages/db/migrations/tenant/4640_shared_screens.sql`
- the screens (TAS5S18 to TAS5S20): `apps/client/src/shared-link.ts`, `views/shared-screen.tsx`, `views/settings/shared.tsx`, the parts about `shared` in `router.tsx`, `views/login.tsx` and `views/root.tsx`, `packages/runtime/src/share/*`
- what it stands on: `trimScreen` and `checkScreen` in `packages/server/src/assistant/screens.ts`, `SCREEN_REFS` in `screen-refs.ts`; `buildPrint` with `page` in `packages/server/src/print/build.ts`; `exportAccess` in `print/access.ts` with clauses 2.13 and 3.11 of `docs/contracts/permissions.md` (the right to export)
- then, not before you have your own answers: `packages/server/test/share/**`, `packages/runtime/test/share/**`, `apps/client/test/shared-*.test.tsx`, `e2e/a11y/shared-screens.spec.ts` and the section "Deviations" of `autobuild/reports/TAS5S01.md` to `TAS5S13r.md` and `TAS5S18.md` to `TAS5S20.md`

## Owns

- Repairs in this track's files, each with its case in `packages/server/test/share/`, those of the screens in `packages/runtime/test/share/` or `apps/client/test/shared-*.test.tsx`. No new browser test: the suite has no time for a second one
- For the repair of two texts below: `packages/server/src/emails/locales/en.json` (the group `sharedScreen` only), `packages/server/src/emails/{screen-share,screen-share-title}.tsx`, `packages/server/src/share/plain-line.ts`, `packages/server/src/procedures/screens-shared.ts`, `packages/server/test/share/{mail,share}.test.ts` (none of them is protected in this step)
- For each real fault: an entry in `docs/security/findings.json` and `docs/security/findings.lock.json` (`F-TAS5-<n>`, the form with the track's id; from `F-TAS5-5` on, as 1 to 4 stand in `autobuild/FINDINGS.md`; `step` `TAS5S14r`, `closedBy` the test file, which names the id), then `node tools/checks/findings.mjs --report --write` (`docs/HOWTO.md` lines 386 to 398). Nothing found: no entry.

## Do not change

- The shell, the navigation and the tokens (TUI01), any browser test but `e2e/a11y/shared-screens.spec.ts`. The counts and targets of the generated proof and of KAS15, frozen files, TAS10's files (a fault in `trimScreen` goes under `For the chain session:` with its proof, and is closed on this side when that is possible), `packages/records/**`, `packages/permissions/**`.

## A repair of two texts, before the questions

Known since TAS5S06, no security finding (no entry), the builder's:

1. **One part missing.** The mail of a copy says "1 parts of the screen are not in it." The server's catalogs have no plural forms of their own; they hold two keys and the code picks by `count === 1`, as `filesOne` and `filesOther` in
   `packages/server/src/print/locales/en.json` do (the `_one` and `_other` of `packages/i18n/locales` belong to i18next and do nothing here). So `missing` becomes `missingOne` ("{{count}} part of the screen is not in it.") and `missingOther` (the words of today) in every file of
   `packages/server/src/emails/locales/` (only `en.json` exists), and `screen-share.tsx` picks. Two and more read as before.
2. **Nothing to see is nothing.** A title or a note of zero-width characters only (U+200B, U+200D, U+2060, U+FEFF, a soft hyphen, alone, together or between blanks) counts as empty: the title is the catalog's "Shared screen", the note is no note and gets no
   quote. One function decides it (blanks and `\p{Default_Ignorable_Code_Point}`), beside `plainLine`, and `shareTitle`, `noteLines` and what `screens.share` stores (null) use it. A text that has something to see keeps every character: an emoji held together by U+200D stays whole.

At least three new cases in `describe('the share mail')` (one part and two parts; such a title; such a note, and an emoji that stays) and one in `describe('screens.share')` (such a title and note are stored as null). No case of today is edited.

## Interfaces

Your report answers each question on one line that starts `Q<n>: holds` or `Q<n>: repaired (F-TAS5-<n>)`, with the lines of code and the test that prove it, and has a line `Findings:` with their number.

- Q1. Can anything of `screens.sharedGet`'s answer tell a viewer a type, field, record, value or word they may not see: the screen, `removed`, the title, the owner, an error, the time taken? A field only the policy hides, not the configuration (F-TAS10-1), included?
- Q2. Is every way to "no" the same `NOT_FOUND`: unknown, another tenant's, a copy, expired, taken back, the owner gone? Does any other procedure answer for a share? Is "a signed-in member" always a person who is a member now: no API key on any path (tenancy.md 6.8), the same after company sign-on (6.9), nobody the directory took out, and no address that decides who somebody is?
- Q3. Is what `screens.share` stores always the screen checked with the sender's own published rights, also in a preview, in a support session, with an API key, with a replayed command?
- Q4. What does the PDF hold: only what the sender may see at the moment of sending, also for one record, a condition on the user, a sum over a hidden field, an order by it? Can a person mail out by a copy what they may not export: a type, a record, a figure that counts one, a related record's name, or by taking the right away between asking and sending? Does the copy say truly what is left out?
- Q5. `rights_changed`: is there a change of rights that `permissionsVersion` with the attributes does not notice and the cut does not catch?
- Q6. Can an address get a mail twice, or get none while the row says `sent`, at any kill, with two runs at once, with 409, after 24 hours?
- Q7. Can one person send more than 50 shares or 5 addresses a day, or make mail to outsiders count as mail to members?
- Q8. Can the sender's text become a header, HTML, a link of ours or a sentence of ours in the mail, or anything but text in the PDF?
- Q9. Does an address, title, note or a piece of a screen stand in an audit row, event, job payload, log line, error, or in the row after 30 days? What can the sender learn about an address? One thing is accepted and written down: where mail to outsiders is held or limited, `sent` beside `not_sent` shows who is a member (TAS5S05). Rate how much that tells, and say whether anything tells more.
- Q10. Is anything kept or running that the tenant cannot switch off or take back: a link after the feature is off, a job after a revocation, a row after its end, after a tenant restore, the shares of somebody the directory took out (and made a member again)? Name what the erasure of one person (T12I, not built) will have to empty: `shared_screens` (owner, addresses, note), `shared_screen_opens` (`user_id`).
- Q11. The browser: can the sign-in page be made to lead anywhere but to `/shared/<uuid>` or the first page (another host, `//`, a script, an id with something behind it, a member twice)? Does the shared page or the list of own shares show, keep or log more than the answer of the server holds: after a sign-out, for the next person at the same browser, after a revocation, with the feature off, in the address or the title of the page? Does the form say truly, before the press, what a link and a copy give away, and does anything typed outlive it? Is "Share" offered to anybody but the owner on that page?

**For the independent reviewer** (it did not see the work; Fable at high when the session switched it on, else Opus at high). The object of the review is the code as it stands, not only this step's diff.

- You answer **Q1 to Q5 and Q9 to Q11**, yourself, before you read the builder's report. Q6 to Q8 (once each, limits, the mail) stay with the builder; look there only when something in your questions leads there.
- Read, in place of the list above: D15, D16, cases 4, 12, 18 and clause 5.7 in `docs/design/part-46.md`; `packages/server/src/share/open.ts`, `store.ts`, `cut.ts`, `page.ts`, `copy.ts` and the function `shareSendRun` in `send.ts` (steps 1 to 4); `procedures/screens-shared.ts`; `trimScreen` in `assistant/screens.ts`; `buildReport` in `print/build.ts`; `exportAccess` in `print/access.ts` and `reports/may-export.ts`; `packages/server/test/share/viewers.ts` (can that proof fail?); for Q11 `apps/client/src/shared-link.ts`, `views/shared-screen.tsx` and `packages/runtime/src/share/ShareScreen.tsx`.
- The track's own commits: `git log --oneline -E --grep='^TAS5S[0-9]+[ar]?: '`. The merge of main that brought TAS10 (`TAS5: merge origin/main d156b873f`) is not this track's work but for what `autobuild/reports/merge-main-d156b873f.md` names: TAS10 has a review of its own, in `autobuild/archive/TAS10/reports/TAS10S08.review.md`.
- Try to break `sharedGet`, the cut with `dropText` and the copy; repair what you find with a case and a finding entry as above.
- `autobuild/reports/TAS5S14r.review.md` has the eight answers (`Q<n>: ...`), one line `Reviewed on: fable` or `Reviewed on: opus` (what `review.model` of TAS5S14r in `autobuild/plan.json` says: `node -p 'JSON.parse(require("fs").readFileSync("autobuild/plan.json")).steps.find((s)=>s.id==="TAS5S14r").review.model'`), and one line `Verdict: ships` or `Verdict: does not ship, because ...`. The second only for a fault you could not repair: the gate runs after you, passes only with `Verdict: ships`, and hands the step to a fresh reviewer otherwise.
- **On Opus** you also add one row at the end of the table in `autobuild/FABLE_OWED.md` (this brief names that file; rule 11 does not cover it): `| TAS5 | TAS5S14r | independent review (permissions): who may open a shared screen, what the PDF holds and where the sign-in leads, Q1 to Q5, Q9 to Q11; done on Opus at high | <the commits of the command above> |`.

## Done when

- `node tools/checks/findings.mjs --closed TAS5S14r`, `--schema` and `--report` pass; the eleven answers and `Findings:` are in the report; the reviewer's lines above are in the review.
- **If you changed anything under `packages/` or `apps/`**: `pnpm test packages/runtime/test/share apps/client/test`, `pnpm test:e2e e2e/a11y/shared-screens.spec.ts`, `SHARE_KPI=1 pnpm test packages/server/test/share`, `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` pass and `pnpm verify` exits 0 (last section).
- The repair of the two texts changes code, so for the builder the line above holds. **The reviewer who changes nothing** runs none of them and writes no `Verify:` line: the gate looks at the tree.

## Out of scope

- Matters of taste, new features, documents other than the findings.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, screens with their feature). The three screens are built (TAS5S18 to TAS5S20) and part of what you review; add no screen and no browser test. Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:` and `Reuse:`.
- No change of a frozen file, no migration, no new dependency.
- **TAS10's files are its own** (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/src/render/**`): used, never changed. Where a name differs from this brief, the code wins and the report says so.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) is built at the same time and is not in this branch; TAS9 is (`packages/server/src/assistant/files/**`, all named `assistant-files`): touch none of it. New files lie in a folder `share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S14r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. After the step's own tests one full `pnpm verify` to its end (40 to 50 minutes, in the background with the output in a file; do not stop it before 60) and the line `Verify: exit 0 in <s> s` in your report. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone more than 5 minutes after the last run (it clears what earlier runs left), then all of it again; neither file nor limit changes.
- **Reviewer:** the same for your own changes, with your own `Verify:` line; the gate asks for it when the tree has changes of yours under `packages/`, `apps/` or `e2e/`.
