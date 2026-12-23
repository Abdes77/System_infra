# Spec of track TAS5: sharing a screen

Part 46, the assistant (`docs/design/part-46.md`; read D15, D16, 3 (4640), 4.6, 5.2 (cases 4, 12, 13), 6 (clause 5.7)). A user sends a screen as a fixed copy, or as a link to the live screen that only a user of the workspace can open and that shows what that person may see. By e-mail first. Needs: TAS10 (screens). It needs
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
- A PDF of figures, tables and charts as a person may see them: `buildPrint` with root `report` (`packages/server/src/print/build.ts`), its page taken from the person's configuration by id (line 463); blocks `report.list`, `report.table`, `report.chart`; `renderPdf`; `printAccess` (`print/access.ts`) builds the access of a member in a job; `permissionsVersion` (`context.ts`). Limits and a deadline of 15 seconds as `reports/export.ts`.
- E-mail: `sendEmail({ tenant: { id, audience: 'member' | 'external', kind, ref }, attachments, idempotencyKey })`: sender, suppression, daily limit and log are its own; an answer `held`, `limited`, `suppressed`, `paused` is no error. Mail texts: `packages/server/src/emails/`.
- Jobs: `docs/HOWTO.md` "Add a job". `mapped`, `claimCommand`, `completeCommand` for command ids: `procedures/reports.ts`.
- There is no right to export per role today, only the features `records.csv` and `reports.export`.

## Requirements

- **Q46.100 Table and key.** Tenant `4640`; `assistant.share`, off; group `screens` gains `share`, `sharedGet`, `sharedList`, `sharedRevoke` (design 4.6).
- **Q46.101 Sharing.** `screens.share` checks the screen for the sender (`checkScreen`), so nothing the sender may not see is stored; only ids of the tenant's published configuration pass, so personal fields fall out. `title` is what the sender types in the share form (at most 120 characters, default the catalog text "Shared screen"); the screen's own title is not taken over, and the assistant leaves `title` empty. A repeated `commandId` answers the first share. At most 50 a user a day (`share_day`), 5 addresses each.
- **Q46.102 The live link.** `sharedGet({ id })`: any member of the workspace signed in; not expired, not revoked, the owner still a member; else `NOT_FOUND`. For anybody but the owner the answer is `trimScreen(…, { dropText: true })` (no text of the screen, no block sorted or filtered by something hidden, no typed filter value), the number of parts missing, the typed title and the owner's name. No value of a record, ever. Nothing left: `removed` and an empty screen.
- **Q46.103 The path** `/shared/<id>` in the client app: signed in as everywhere, draws `AnswerScreen`, says how many parts this person may not see. Not signed in: the normal sign-in, then the page. Outside the workspace nothing is shown.
- **Q46.104 The fixed copy.** `mayExport(ctx)` (tenant has `records.csv` or `reports.export`), else `share_no_export`. Job `screens.share.send`: access of the sender as of now; `permissionsVersion` differs from the one at the request: nothing sent, state `rights_changed`, the sender is notified. The screen becomes a report page in memory (`figure` and `chart` and `list` to their report blocks, `board`, `calendar` and `detail` to a list, `text` as text; a block without a counterpart is named in the copy); the PDF is attached; no copy is kept.
- **Q46.105 The mail.** Catalog texts in the sender's language: who shares, the title, the note as plain text, the link or the PDF. A member's address goes as `member`, any other as `external`. A link to an outside address says that only users of the workspace can open it.
- **Q46.106 Once each.** One send per address with `idempotencyKey` `screen-share:<id>:<n>`; the job killed at any point and run twice sends each once; state per address in the row. Addresses in the row are emptied 30 days after sending by `screens.share.expire` (daily), which also removes expired shares.
- **Q46.107 Audit.** `screen.share`: id, kind, record types, number of addresses, their domains and hashes (as the e-mail log), never the title's or note's text; `screen.share_open` once a day per viewer; `screen.share_revoke`.
- **Q46.108 The assistant may offer it**, class `always`: rows in `assistant/rules/screens.ts` when TAS8 is in `main` (its check asks for them; if it comes later, TAS8 adds them). The address on the card is written out in full.
- **Q46.109 Clause 5.7** of `docs/contracts/permissions.md`, wording in design section 6. Isolation inputs, attack cases 4, 12, 13, 18. Documents: `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Add another way to share"), `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Shows only what the viewer may see | 0 hidden types, fields, texts or values in 5,000 generated pairs of screen and viewer | `pnpm test packages/server/test/share` |
| KAS15 | 200 shares with 500 addresses, the worker killed 5 times: 0 twice, 0 lost | `pnpm test packages/server/test/share/kill.slow.test.ts` |
| Time | `sharedGet` ≤ 100 ms at p95; a copy of 12 blocks made in ≤ 15 s | the suite, printed |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |

## What changes for people using the app

With `assistant.share` on: a shared link opens in the app and shows what the viewer may see; a fixed copy arrives as a PDF by e-mail.

## Independent review

Step S07, on Fable at high effort: one person's screen reaches another person.

## Frozen clauses changed

`docs/contracts/permissions.md`, new clause 5.7 (design section 6), with a `- CONTRACT` line.

## Out of scope

Links that open without the app; sharing by chat or telephone; sharing the assistant's conversation; editing together.

## Decisions taken by default

- A live link carries no text of the screen, captions and typed filter values included: they may repeat what only the sender may see (design D15). A list filtered by an amount or a typed text is therefore missing for others; the fixed copy has it.
- 90 days, can be taken back at once; a link stops when its owner leaves the workspace.
- A copy cannot be called back once sent; the card says so.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| "Share": copy or live link, addresses, a note; what a copy means | `screens.share` |
| Own shares, take back | `screens.sharedList`, `screens.sharedRevoke` |
| The shared page's look | `screens.sharedGet` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS5S01 | Table and key | build | `4640`, factory, grants. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q46.100 |
| TAS5S02 | Sharing and taking back | build | `share`, `sharedList`, `sharedRevoke`, audit, limits. `pnpm test packages/server/test/share` | opus, high | opus, high | Q46.101, Q46.107 |
| TAS5S03 | Opening | build | `sharedGet` with generated viewers; clause 5.7. The same suite, `node tools/checks/frozen.mjs` | opus, high | opus, high | Q46.102, Q46.109 |
| TAS5S04 | The PDF | build | Screen to report page; `buildPrint` takes a given page, its callers unchanged. `pnpm test packages/server/test/print packages/server/test/reports packages/server/test/share` | opus, high | opus, high | Q46.104 |
| TAS5S05 | The mail and its job | build | Texts, once each, kill test, expiry. The suite, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q46.105, Q46.106 |
| TAS5S06 | The path | build | `/shared/<id>`, plain; one browser test with two people of different roles. `pnpm test:e2e`, `pnpm test:a11y` | sonnet, medium | opus, high | Q46.103, Q46.108 |
| TAS5S07 | Independent review | review | What design 5.4 lists for TAS5; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TAS5S07` | opus, high | **fable, high** | all |
| TAS5S08 | Live checks listed | build | `docs/HUMAN_TODO.md`: a share to a real address with the hosted PDF service. `pnpm check` | sonnet, medium | none | Q46.104 |
| TAS5S09 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict` | sonnet, medium | none | all |
| TAS5S10 | Documents | docs | The lines of Q46.109 | sonnet, medium | sonnet, medium | Q46.109 |

Order: S01, S02, S03; S04 beside S03; S05 after S02 and S04; S06 after S03; S07 to S10.
