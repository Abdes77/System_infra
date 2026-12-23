# TAS5S14r · Independent review: what of one person's screen reaches another?

## Outcome

Two agents that built none of this look at the code that brings one person's screen to another: first you (the builder of this
step) answer all ten questions, repair and prove; then the independent reviewer answers the seven about who sees what. If you built or reviewed another step of
this track, say so in the first line under `STATUS`.

## Read

- `docs/design/part-46.md`: D14, D15, D16; cases 4, 12, 13, 18 of section 5.2; clause 5.7 in section 6
- `packages/server/src/share/*.ts`, `packages/server/src/procedures/screens-shared.ts`, `packages/server/src/jobs/screens-share-expire.ts`, `packages/server/src/reports/may-export.ts`, `packages/server/src/emails/screen-share.tsx`, `tenantMemberByEmail` in `packages/server/src/auth/members.ts`, `keyTaken` in `packages/server/src/email/tenant-mail.ts`, `packages/api-contract/src/contract/screens-shared.ts`, `packages/db/migrations/tenant/4640_shared_screens.sql`
- what it stands on: `trimScreen` and `checkScreen` in `packages/server/src/assistant/screens.ts`, `SCREEN_REFS` in `screen-refs.ts`; `buildPrint` with `page` in `packages/server/src/print/build.ts`; `exportAccess` in `print/access.ts` with clauses 2.13 and 3.11 of `docs/contracts/permissions.md` (the right to export)
- then, not before you have your own answers: `packages/server/test/share/**` and the section "Deviations" of `autobuild/reports/TAS5S01.md` to `TAS5S13r.md`

## Owns

- Repairs in this track's files, each with its case in `packages/server/test/share/`
- For each real fault: an entry in `docs/security/findings.json` and `docs/security/findings.lock.json` (next free `F-<nn>`, `step` `TAS5S14r`, `closedBy` the test file, which names the id), then `node tools/checks/findings.mjs --report --write` (`docs/HOWTO.md` lines 360 to 373). Nothing found: no entry.

## Do not change

- The counts and targets of the generated proof and of KAS15, frozen files, TAS10's files (a fault in `trimScreen` goes under `For the chain session:` with its proof, and is closed on this side when that is possible), `packages/records/**`, `packages/permissions/**`.

## Interfaces

Your report answers each question on one line that starts `Q<n>: holds` or `Q<n>: repaired (F-<nn>)`, with the lines of code and the test that prove it, and has a line `Findings:` with their number.

- Q1. Can anything of `screens.sharedGet`'s answer tell a viewer a type, field, record, value or word they may not see: the screen, `removed`, the title, the owner, an error, the time taken?
- Q2. Is every way to "no" the same `NOT_FOUND`: unknown, another tenant's, a copy, expired, taken back, the owner gone? Does any other procedure answer for a share?
- Q3. Is what `screens.share` stores always the screen checked with the sender's own published rights, also in a preview, in a support session, with a replayed command?
- Q4. What does the PDF hold: only what the sender may see at the moment of sending, also for one record, a condition on the user, a sum over a hidden field, an order by it? Can a person mail out by a copy what they may not export: a type, a record, a figure that counts one, a related record's name, or by taking the right away between asking and sending? Does the copy say truly what is left out?
- Q5. `rights_changed`: is there a change of rights that `permissionsVersion` with the attributes does not notice and the cut does not catch?
- Q6. Can an address get a mail twice, or get none while the row says `sent`, at any kill, with two runs at once, with 409, after 24 hours?
- Q7. Can one person send more than 50 shares or 5 addresses a day, or make mail to outsiders count as mail to members?
- Q8. Can the sender's text become a header, HTML, a link of ours or a sentence of ours in the mail, or anything but text in the PDF?
- Q9. Does an address, title, note or a piece of a screen stand in an audit row, event, job payload, log line, error, or in the row after 30 days? What can the sender learn about an address? One thing is accepted and written down: where mail to outsiders is held or limited, `sent` beside `not_sent` shows who is a member (TAS5S05). Rate how much that tells, and say whether anything tells more.
- Q10. Is anything kept or running that the tenant cannot switch off or take back: a link after the feature is off, a job after a revocation, a row after its end, after a tenant restore? Name what the erasure of one person (T12I, not built) will have to empty: `shared_screens` (owner, addresses, note), `shared_screen_opens` (`user_id`).

**For the independent reviewer** (it did not see the work; Fable at high when the session switched it on, else Opus at high). The object of the review is the code as it stands, not only this step's diff.

- You answer **Q1 to Q5, Q9 and Q10**, yourself, before you read the builder's report. Q6 to Q8 (once each, limits, the mail) stay with the builder; look there only when something in your questions leads there.
- Read, in place of the list above: D15, D16, cases 4, 12, 18 and clause 5.7 in `docs/design/part-46.md`; `packages/server/src/share/open.ts`, `store.ts`, `cut.ts`, `page.ts`, `copy.ts` and the function `shareSendRun` in `send.ts` (steps 1 to 4); `procedures/screens-shared.ts`; `trimScreen` in `assistant/screens.ts`; `buildReport` in `print/build.ts`; `exportAccess` in `print/access.ts` and `reports/may-export.ts`; `packages/server/test/share/viewers.ts` (can that proof fail?).
- The track's own commits: `git log --oneline -E --grep='^TAS5S[0-9]+a?: '`. The merge of TAS10 (`git log --merges --oneline`, the one just before the commits of TAS5S10r) is not this track's work: TAS10 has a review of its own, in `autobuild/archive/TAS10/reports/TAS10S08.review.md`.
- Try to break `sharedGet`, the cut with `dropText` and the copy; repair what you find with a case and a finding entry as above.
- `autobuild/reports/TAS5S14r.review.md` has the seven answers (`Q<n>: ...`), one line `Reviewed on: fable` or `Reviewed on: opus` (what `review.model` of TAS5S14r in `autobuild/plan.json` says: `node -p 'JSON.parse(require("fs").readFileSync("autobuild/plan.json")).steps.find((s)=>s.id==="TAS5S14r").review.model'`), and one line `Verdict: ships` or `Verdict: does not ship, because ...`. The second only for a fault you could not repair: the gate runs after you, passes only with `Verdict: ships`, and hands the step to a fresh reviewer otherwise.
- **On Opus** you also add one row at the end of the table in `autobuild/FABLE_OWED.md` (this brief names that file; rule 11 does not cover it): `| TAS5 | TAS5S14r | independent review (permissions): who may open a shared screen and what the PDF holds, Q1 to Q5, Q9, Q10; done on Opus at high | <the commits of the command above> |`.

## Done when

- `node tools/checks/findings.mjs --closed TAS5S14r`, `--schema` and `--report` pass; the ten answers and `Findings:` are in the report; the reviewer's lines above are in the review.
- **If you changed anything under `packages/`**: `SHARE_KPI=1 pnpm test packages/server/test/share`, `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` pass and `pnpm verify` exits 0 (last section).
- **If you changed nothing there**, run none of them: the gates before ran them on this very code. Write the line `Verify: no code changed since TAS5S13r` in place of the other; the gate compares the tree with that step's last commit.

## Out of scope

- Matters of taste, new features, documents other than the findings.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new dependency.
- **TAS10's files are its own** (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`): used, never changed. Where a name differs from this brief, the code wins and the report says so.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S14r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Only if you changed something under `packages/`: after the step's own tests one full `pnpm verify` to its end (35 to 45 minutes, in the background with the output in a file; do not stop it before 60) and the line `Verify: exit 0 in <s> s` in your report. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone more than 5 minutes after the last run (it clears what earlier runs left), then all of it again; neither file nor limit changes. If you changed nothing there: `Verify: no code changed since TAS5S13r`.
- **Reviewer:** the same for your own changes, with your own `Verify:` line; the gate asks for it when the tree has changes of yours under `packages/`.
