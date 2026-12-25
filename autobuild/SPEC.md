# Spec of track TAS5: sharing a screen

Part 46, the assistant (`docs/design/part-46.md`; read D15, D16, 3 (4640), 4.6, 5.2 (cases 4, 12, 13), 6 (the clause, 5.8 in `docs/contracts/permissions.md`)). A user sends a screen as a fixed copy, or as a link to the live screen that only a user of the workspace can open and that shows what that person may see. By e-mail first. Needs: TAS10 (screens). It needs
neither the assistant nor part 47. Migration `4640` (tenant); 4640 to 4649 are this track's.
Step ids `TAS5S01` and on. Branch `claude/final-build-tas5`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- TAS10: `ScreenDoc`, `checkScreen`, `trimScreen(ctx, screen, { dropText })`, `AnswerScreen`.
- A PDF of figures, tables and charts as a person may see them: `buildPrint` with root `report` (`packages/server/src/print/build.ts`), its page taken from the person's configuration by id, or given (`page`, TAS5S02r); blocks `report.list`, `report.table`, `report.chart`; `renderPdf`; `printAccess` (`print/access.ts`) builds the access of a member in a job; `permissionsVersion` (`context.ts`). Limits and a deadline of 15 seconds as `reports/export.ts`.
- E-mail: `sendEmail({ tenant: { id, audience: 'member' | 'external', kind, ref }, attachments, idempotencyKey })`: sender, suppression, daily limit and log are its own; an answer `held`, `limited`, `suppressed`, `paused` is no error. Mail texts: `packages/server/src/emails/`.
- Jobs: `docs/HOWTO.md` "Add a job". `mapped`, `claimCommand`, `completeCommand` for command ids: `procedures/reports.ts`.
- Two rights to export: the workspace's features `records.csv` and `reports.export`, and since the merge of main (4f3f199ba) the named action `export` of a role, per record type and with a condition (`docs/contracts/permissions.md` 1.3, 2.13, 3.11). Whatever leaves as a file is built with `exportAccess` (`print/access.ts`); a role without an `export` rule exports what it reads. `permissionsVersion` notices a change of it.

## Requirements

- **Q46.100 Table and key.** Tenant `4640`; `assistant.share`, off; group `screens` gains `share`, `sharedGet`, `sharedList`, `sharedRevoke` (design 4.6).
- **Q46.101 Sharing.** `screens.share` checks the screen for the sender (`checkScreen`), so nothing the sender may not see is stored; only ids of the tenant's published configuration pass, so personal fields fall out. `title` is what the sender types in the share form (at most 120 characters, default the catalog text "Shared screen"); the screen's own title is not taken over, and the assistant leaves `title` empty. A repeated `commandId` answers the first share. At most 50 a user a day (`share_day`), 5 addresses each.
- **Q46.102 The live link.** `sharedGet({ id })`: any member of the workspace signed in, by whatever way of signing in, a person and never an API key (tenancy.md 6.8, 6.9); not expired, not revoked, the owner still a member; else `NOT_FOUND`. For anybody but the owner the answer is `trimScreen(…, { dropText: true })` (no text of the screen, no block sorted or filtered by something hidden, and none whose filter holds a typed value other than a date, a time, a yes or no, an option they see or a record they can read, D15; of a calendar only that entry goes), the number of parts missing, the typed title and the owner's name. Nothing is read out of a record for it. Nothing left: `removed` and an empty screen.
- **Q46.103 The screens.** The path `/shared/<id>` in the client app: signed in as everywhere, draws `AnswerScreen`, says how many parts this person may not see. Not signed in: the normal sign-in, then the page. Outside the workspace nothing is shown (TAS5S18).
  The share form, a component of `@erp/runtime` that any place with a screen mounts (TAS5S19); one's own shares with their state and take back at `/settings/shared` (TAS5S28). One browser test with two people of different roles, with the accessibility scans (TAS5S20).
- **Q46.104 The fixed copy.** `mayExport(ctx)` (tenant has `records.csv` or `reports.export`) and `mayExportTypes` (the sender may export records of at least one type on the screen), else `share_no_export`. The copy holds only what the sender may export at the moment of sending, built with `exportAccess` as report files are; it says so when that is less than they may read, and records left out are not counted as missing parts. Amounts stand in their own currencies; where the screen shows them converted, the copy says that it does not (TAS5S27). Nothing is mailed for a workspace whose account is not open: the share ends `failed` and the sender is told. Job `screens.share.send`: access of the sender as of now; `permissionsVersion` differs from the one at the request: nothing sent, state `rights_changed`, the sender is notified. The screen becomes a report page in memory (`figure` and `chart` and `list` to their report blocks, `board`, `calendar` and `detail` to a list, `text` as text; a block without a counterpart is named in the copy); the PDF is attached; no copy is kept.
- **Q46.105 The mail.** Catalog texts in the sender's language: who shares, the title, the note as plain text, the link or the PDF. A member's address goes as `member`, any other as `external`. A link to an outside address says that only users of the workspace can open it.
- **Q46.106 Once each.** One send per address with `idempotencyKey` `screen-share:<id>:<n>`; the job killed at any point and run twice sends each once; state per address in the row. Addresses in the row are emptied 30 days after sending by `screens.share.expire` (daily), which also removes expired shares.
- **Q46.107 Audit.** `screen.share`: id, kind, record types, number of addresses, their domains and hashes (as the e-mail log), never the title's or note's text; `screen.share_open` once a day per viewer; `screen.share_revoke`.
- **Q46.108 The assistant may offer it**, class `always`: the rows in `assistant/rules/screens.ts` are there since the merge of main c235e15c7 (`share` with a card and `sharedRevoke` `always`, `sharedList` `read`, `sharedGet` `never`, because it notes that somebody opened the link). The address on the card is written out in full.
- **Q46.109 Clause 5.8** of `docs/contracts/permissions.md` (5.7 until the merge of main c235e15c7; older reports and checks say 5.7 and mean it), wording in design section 6, made exact on what stays in a filter (D15) in the brief of TAS5S11r. Isolation inputs, attack cases 4, 12, 13, 18. Documents: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Add another way to share"), `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KTAS5A Shows only what the viewer may see | 0 hidden types, fields, texts or values in 5,000 generated pairs of screen and viewer | `SHARE_KPI=1 pnpm test packages/server/test/share/generated.test.ts`; `pnpm verify` runs the same pairs, or a short form of at least 500 when they take over 15 s there |
| KAS15 | 200 shares with 500 addresses, the worker killed 5 times: 0 twice, 0 lost | `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts` (without the variable no test is collected) |
| KTAS5B Time | `sharedGet` ≤ 100 ms at p95; a copy of 12 blocks made in ≤ 15 s | `SHARE_KPI=1 pnpm test packages/server/test/share/time.test.ts`; a short form in `pnpm verify` is not judged |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |

## What changes for people using the app

With `assistant.share` on: a shared link opens in the app and shows what the viewer may see, after the sign-in when that is needed; a fixed copy arrives as a PDF by e-mail; the sender sees what they shared and takes it back. Without it nothing changes.

## Independent review

Step TAS5S14r (the outline's S07): one person's screen reaches another person, a change to permissions, so its review before the merge belongs on Fable at high
(`autobuild/COORDINATION.md` section 13). The plan names Opus at high and `models` holds no `fable`, so a missed moment is safe and no build, retry or rescue ever lands on Fable.
**The track session** switches Fable on for this one review:

1. When the builder of TAS5S14r has finished: `node autobuild/ab.mjs pause "TAS5S14r: Fable usage"`, then `gate --wait 540` until it answers. On `fail`: `resume`, `next`, and do the same at the
   next build gate. On `pass` the build is committed and no review is issued.
2. Read `usageScopes.*.utilization` of the newest `rate_limit_event` of this session (`list_events`, kind `rate_limit_event`). **No figure, or one that cannot be read, means Opus.**
3. Under 0.70: in `autobuild/plan.json` add `"fable"` to `models` and set `review` of TAS5S14r to `{ "model": "fable", "effort": "high" }`. At 0.70 or more: change nothing. No `replan`: it refuses
   while a step is open.
4. `resume`, `next`: the review is issued on the model named.
5. **Fable refuses** (usage limit, overload, API error) and wrote nothing: `pause`; `gate --wait 540` until it answers `fail` (after `no_work` twice); set `models` and `review` back to Opus; `resume`;
   `next` issues the review on Opus. Do not edit the plan before that `fail`: the edit would be undone. The merge does not wait for Fable.
6. When the reviewer has finished: `pause` before its gate, then the gate. On `pass`: set `models` and `review` back to Opus, add a line to `autobuild/PLAN_REVIEW.md` which model reviewed, `resume`,
   `next`. So TAS5S16r and TAS5S17r cannot reach Fable. On `fail`: Opus again as in 5, unless the usage is still under 0.70.

The review report has the line `Reviewed on: fable` or `Reviewed on: opus`. After `opus` the gates of TAS5S14r and TAS5S16r demand the row `| TAS5 | TAS5S14r | ...` in `autobuild/FABLE_OWED.md`, which the
reviewer writes. "The strongest model" in `autobuild/ORCHESTRATOR.md` (rescue, replan, corrections) means Opus at high in this track.

## When TAS10 is merged

**Done on 24 December 2026**: TAS10 came with main d156b873f (`autobuild/reports/merge-main-d156b873f.md`), its run archived and its review with `Verdict: ships`; the briefs TAS5S10r to S17r were compared with the merged code
(`autobuild/PLAN_REVIEW.md`, "Corrections during the build"). Main b069e2035 was merged after that, then main b0f3c081f and main c235e15c7 (which brought TAS8, `/login?next=`, pages found by file, the menu entries of the modules, converted amounts and the rule "Blocks first"); the open briefs were compared with each (`autobuild/PLAN_REVIEW.md`). As it was planned: after TAS5S09r. That step is of kind `integrate`, so its gate issues nothing and the tree is clean: `pause`, merge TAS10's branch **with its run archived** (`autobuild/archive/TAS10/`, its review TAS10S08 with `Verdict: ships`), keep both sides in the shared lists (keys in the order
`assistant.screens`, `assistant.share`; `screens: { ...screens, ...sharedScreens }` in both index files), `pnpm install`, commit, push, `resume`. Correct the briefs TAS5S10r to S13r first where TAS5S09r
or the merged code says they no longer match, then `replan` when a step changed. The first check of TAS5S10r stops the step without the merge.

## When the acceptance is red

TAS5S16r repairs nothing and answers `BLOCKED`. The track session replans, it does not block the step (first: when verify's only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then the gate again; nothing is changed for it): TAS5S16a (repair; build and review Opus at high; owns the files of the red suite; checks: that suite
and the static phases) and TAS5S16b (the brief and checks of TAS5S16r with the new id), and TAS5S17r depends on TAS5S16b.

## Frozen clauses changed

`docs/contracts/permissions.md`, new clause 5.8 (design section 6, with the exact words on filters in the brief of TAS5S11r), with a `- CONTRACT` line. 5.6 and 5.7 are main's (the device copy without a connection; the assistant). When main takes 5.8 too, ours moves on.

## Out of scope

Links that open without the app; sharing by chat or telephone; sharing the assistant's conversation; editing together.

## Decisions taken by default

- A live link carries no text of the screen, captions and the typed texts, numbers, amounts and chosen persons of a filter included: they may repeat what only the sender may see (design D15). A list filtered by an amount or a typed text is therefore missing for others; the fixed copy has it. A typed date, a time and a yes or no stay (D15).
- 90 days, can be taken back at once; a link stops when its owner leaves the workspace.
- A copy cannot be called back once sent; the card and the share form say so.
- The way back after sign-in is main's `/login?next=` with its own rule for addresses (`safeNext`); this track gives it only for `/shared/<uuid>`, every other page ends as before. Company sign-on and passkeys have no screen in the app yet; whoever builds one carries `next` along (`/api/sso/start?next=`).
- "Share" stands on `/shared/<id>` for the owner only: a colleague's new share would go on after the owner took the first one back.
- One text for every shared screen that cannot be opened: it does not say whether it was taken back, has expired or never existed.
- A copy that cannot be read whole is not sent: the job comes again, and after its last attempt the share ends `copy_failed` and the sender is told.
- 50 shares of 5 addresses a day stay the only limit of this track on mails to outsiders unless the owner answers otherwise (C46-1 in `docs/OPEN_QUESTIONS.md`).
- Own shares are at `/settings/shared`, for every member with the feature; the page registers its own entry in Settings, as every module does since main c235e15c7 (TAS5S28).

## Screens for later

Planned on 24 December 2026, after the rule of 9 December (no new screen before the mock-ups) had ended (`docs/REQUIREMENTS.md` section 23, order 79): four steps between TAS5S13r and the independent review TAS5S14r, which covers them too. No other track names these screens.

| Screen | Procedures | Step |
| --- | --- | --- |
| The shared page `/shared/<id>`, and the way back to it after sign-in | `screens.sharedGet` | TAS5S18 |
| "Share": copy or live link, addresses, a note; what a copy means | `screens.share` | TAS5S19 |
| Own shares, take back: `/settings/shared` | `screens.sharedList`, `screens.sharedRevoke` | TAS5S28 |
| One browser test and the scans of all three | all four | TAS5S20 |

**What other tracks add.** No page of the app shows a screen the assistant made before TAS7 (Q46.143), which waits for TAS1 and TAS3. So the form is mounted on `/shared/<id>` for the owner today, and TAS7 adds `<ShareScreen screen={screen} />` beside `AnswerScreen`: until then
a first share can only be made through the API, and there is no use in switching `assistant.share` on for a customer. The track session writes that on the board when TAS5S28 is done.

**Blocks first** (`CLAUDE.md`, `docs/HOWTO.md`, order 935; `autobuild/PLANNING.md` section 12). The pieces of part 60 that these screens would need are not in `main` c235e15c7, so they are built as planned, each with its line `NOT FROM BLOCKS` in the report, and converted later where that is possible. Nothing waits for part 60.

| Screen | Made of | Why |
| --- | --- | --- |
| `/shared/<id>` | the shared screen itself is blocks (`AnswerScreen`), the frame is coded | it comes out of `sharedGet`, cut for each viewer, and is no page of the configuration; stays coded |
| the share form | parts of `@erp/ui` | an operation with asked values: `runOperation` (TBLK3) |
| `/settings/shared` | the shared parts of the settings pages | a list over a module's data with row actions: TBLK2, TBLK3, TBLK5; TBLK12 converts it |

**The browser suite's limit** (`autobuild/CHAIN.md`; board, orders 124, 132, 139): one test, in `e2e/a11y/`, run by both suites, aimed at 60 s, at most 90 s. What `test:a11y` has left of its limit is read from the newest entry in `docs/acceptance/suites.json`, which the chain session takes anew before TAS5S18 (that of 25 December, 13:08, has 33 tests; the suite has more today). `test:e2e` ran into its 2,400 s with 209 tests passed and none failed, before this track had a test. So its features come from `tools/e2e/reset.mjs` and cost no wait, `test:a11y` runs whole in TAS5S20, and `test:e2e` runs in the three parts of GitHub in TAS5S16r, whose counts are added up against `minPassed`, and on GitHub at the closing merge; the report says "not run whole locally". No limit is raised, no test is left out and no suite is added.

## Hardening before the independent review

Four early readings of the code of 24 December 2026 (requirements, security; then races and what paper leaves out, and the wall between tenants) found what no planned step owned. Seven small steps repair it, in `packages/server` and, for the chart, `packages/print`, all before TAS5S14r, which depends on them and reads them. They change no requirement: each makes the code keep what a requirement above already says.

| Step | What | Requirement |
| --- | --- | --- |
| TAS5S21 | A list, record, label or formula that could not be read stops the copy, and the job comes again; before, a copy could go out with an empty list and no word. Pages printed by id and templates stay as they are. No list shows a record twice | Q46.104 |
| TAS5S22 | The job asks for the features (less what a trial's offer or a read-only policy takes away), the membership and, for a copy, the rights again before each mail; no platform call under the lock of the row; the line on exporting looks at the types of the screen only; a run that never gets to a mail uses up an attempt, so it ends and the sender is told. Since main c235e15c7 it also asks whether the account is open and mails nothing when it is not | Q46.104, Q46.106 |
| TAS5S26 | A mail nobody answered for ends as `sent` or `unconfirmed`, never as "not sent", whatever a later attempt is told | Q46.109 (each address once), Q46.106 |
| TAS5S23 | The daily job removes openings in slices; the rule on old addresses uses its index; lists and locks no longer read the screen | Q46.101, Q46.106 |
| TAS5S24 | The words of the mail: the headline is ours, the title stands quoted under the sender's name, a web address is in no subject, also not one written with invisible or look-alike characters; one part missing; a title of nothing to see; one rule for what the database can hold (main's `unstorableText`) | Q46.105 |
| TAS5S27 | A chart in a copy shows every currency and says when groups are missing (`screen.chart`; `report.chart` stays as it is); a calendar holds the period the screen opens with; the paper says that it converts no amounts where the screen does | Q46.104 |
| TAS5S25 | The two notifications lead to `/settings/shared` and say what is true when some mails were out, or when only the set-up of the workspace changed | Q46.103, Q46.104 |

TAS5S11m is no hardening but a repair the merge of main asked for: the register of files that name `owner_id` (`packages/records/test/owner/callers.test.ts`) gets this track's two, the only change of the track under `packages/records`.

TAS5S11r frees taking back from the payment stage (`lockExempt`, feature `core`). Left as it is, with a line each: the number of mails to strangers (a question to the owner, `docs/OPEN_QUESTIONS.md`), the screen that stays in an ended row until the row goes, two small duplications, the chart of report pages, the columns of a board on paper, a row that slips between two pages of a list, what a press can tell about who is a member, the write rights of the client login, and a page that stays open after a take back (`autobuild/FINDINGS.md`, F-TAS5-5 to F-TAS5-12). F-TAS5-13 is closed by main b0f3c081f.

## Steps

`autobuild/plan.json` is the plan; the first outline of this spec is replaced by it (`autobuild/PLAN_REVIEW.md` says which step became which). TAS5S01 to S09 need no file of TAS10, TAS5S10r to S14 do. The path
`/shared/<id>` (Q46.103) is built on the server by TAS5S11r and in the app by TAS5S18; TAS5S18 to TAS5S20 and TAS5S28 stand before TAS5S14r in the plan, whatever their numbers say ("Screens for later"). Order from here: S11m, S11r, S12r, S21, S22, S23, S26, S24, S27, S13r, S18, S19, S28, S20, S25, S14r, S16r, S17r. TAS5S21 to S24, S26 and S27 stand before the measurements of S13r (S27 changes what a copy draws); TAS5S25 needs the page of S28 and stands after S20, whose checks compare the tree with the commit of S28.
