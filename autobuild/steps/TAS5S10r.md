# TAS5S10r · Procedure screens.share

## Outcome

`screens.share` takes a screen, checks it as the person who shares may see it, and keeps it as a link or sends it by mail. So
nothing the sender may not see is ever stored, and nothing that is not in the workspace's published configuration.

## Precondition: TAS10 is merged into this branch

This is the first step that needs track TAS10. It came with the merge of main d156b873f, and the table was compared with that code. **Check first, in this
order, and write `TAS10:` with the result into the report. Something missing: `STATUS: BLOCKED`, "TAS10 is not merged into this branch", and nothing else.**

| File | Must hold (as merged) |
| --- | --- |
| `packages/api-contract/src/schemas/screen.ts` (`@erp/api-contract/screen`) | `interface ScreenDoc { format: 1; title: string; root: BlockNode }`; `SCREEN_BLOCKS`; `SCREEN_LIMITS = { blocks: 12, depth: 4, bytes: 32_768, title: 120 }`; `screenSchema: z.ZodType<ScreenDoc>`, `screenDraftSchema: z.ZodType<ScreenDraft>`, whose issues are only `{ path, message }`. An empty `title` passes both |
| `packages/server/src/assistant/screens.ts` | `type ScreenContext = Pick<TenantContext, 'config' \| 'policy' \| 'schema' \| 'features' \| 'store'>`; `checkScreen(ctx: Omit<ScreenContext, 'store'>, input: unknown): { screen: ScreenDoc } \| { issues: ScreenIssue[] }`; `interface ScreenIssue { path: string; code: ScreenIssueCode }`; `trimScreen(ctx: ScreenContext, screen: ScreenDoc, options?: { dropText?: boolean }): Promise<{ screen: ScreenDoc \| null; removed: number }>`. What `checkScreen` gives back has new ids each time, also of the tabs |
| `packages/server/src/assistant/screen-refs.ts` | `SCREEN_REFS: Record<ScreenBlockType, Readonly<Record<string, ScreenRef>>>`, `ScreenRef` with `{ is: 'type' }`, `{ is: 'record' }`, `{ is: 'filter' }` and others |
| `packages/api-contract/src/contract/screens.ts`, `packages/server/src/procedures/screens.ts`, `packages/server/test/isolation-inputs/screens.ts` | the group `screens` with `check({ screen }) -> { screen: ScreenDoc \| null, removed: number }`, feature `assistant.screens` in `packages/config/src/features.ts` |
| `autobuild/archive/TAS10/reports/TAS10S08.review.md` | the independent review of `trimScreen`, on which this track stands, with the line `Verdict: ships` |

A name that differs: its code wins; use it, write it under `Deviations:` and under `Plan changes needed:` for S11 to S14. The merge joined the shared lists:
`screens: { ...screens, ...sharedScreens }` in both index files, `assistant.screens` before `assistant.share` in every list of keys (`webhooks.core` between them).

## Read

- the files of the table; `packages/server/src/share/store.ts`, `addresses.ts`, `reports/may-export.ts` (`mayExport`, and `mayExportTypes` of TAS5S07r)
- `packages/server/src/procedures/screens-shared.ts`, `packages/api-contract/src/contract/screens-shared.ts` (TAS5S05), `packages/server/src/procedures/print.ts` lines 90 to 115 (`catalogLang`, `zoneOf`) and 369 to 390 (`print.render` asks `exportAccess`), `packages/server/src/procedures/reports.ts` lines 59 to 72 (a list of refusals) and `packages/server/test/reports/codes.test.ts`
- `packages/server/src/print/outputs.ts` (`isPreviewRequest`), `packages/server/src/procedures/me.ts` line 75 (`permissionsVersion` with the attributes)
- who calls: `docs/HOWTO.md` "Make a procedure public" (line 1612), `docs/contracts/tenancy.md` 6.8 and 6.9, `packages/server/test/api-keys/support.ts` (`keyFor`, `v1`), `packages/server/test/sso/session.test.ts` lines 121 to 160 (`createSsoSession`)

## Owns

- `contract/screens-shared.ts`, `procedures/screens-shared.ts`, `packages/server/src/share/screen-types.ts` (new), the row in `docs/ARCHITECTURE.md` section 10, `packages/server/test/isolation-inputs/screens-shared.ts`
- `packages/i18n/locales/en.json` and `ar-XB.json` (run `pnpm i18n:test-language`): the texts of the refusals under `records` `share.error`
- `packages/server/test/share/share.test.ts`, `packages/server/test/share/codes.test.ts` (new)

## Do not change

- Every file of TAS10: `packages/api-contract/src/schemas/screen.ts`, `packages/server/src/assistant/**`, `packages/server/test/assistant/**`, `packages/runtime/**`, `packages/blocks/**`. A fault there goes under `For the chain session:`.

## Interfaces

```ts
share: effect 'change', feature 'assistant.share', input (not strict: an unknown member is dropped, its name never answered)
  { screen: screenSchema; title?: string (≤ 120); to: 'link' | 'email'; kind: 'link' | 'copy'; emails?: string[] (1 to 5, each ≤ 254);
    note?: string (≤ 500); lang?: string (≤ 100); timeZone?: string (≤ 100); commandId: string (≤ 100) }
  -> { id: string; path: string | null; state: 'ready' | 'queued' }
```

**Only a person signed in shares.** The procedure gets no `publicApi`: it acts for one member (owner of the share, their 50 a day, their name in the mail), and an API key
has a role and no person (tenancy.md 6.8). So `POST /api/v1/screens/share` with a good key is the 404 of an unknown path, and `/api/rpc` takes no key (401). The handler reads
`tenantContext(context)`, which throws for a key, never `accessContext`. A member who came in by company sign-on (6.9) is a member like every other: nothing asks how they signed in.

A document that is no screen at all (a wrong shape, over 32 kB, 13 blocks) is refused by `screenSchema` in the input, as for `screens.check`: `BAD_REQUEST` with its neutral issues. What passes is judged in
this order, each refusal a neutral `VALIDATION` (`SCREENS_SHARE_REFUSALS` lists all, each with a text):

1. A support session (`actor.staffId`): `FORBIDDEN`. Without `assistant.screens`: `NOT_FOUND`. An honoured preview: `{ path: 'screen', code: 'share_preview' }` (what is kept comes only from the published configuration and rights).
2. `kind: 'copy'` with `to: 'link'`: `{ kind, invalid }`; `emails` or `note` with `to: 'link'`: `{ emails | note, not_allowed }`; `to: 'email'` without `emails`: `{ emails, required }`; then `shareAddresses`. `timeZone` through `zoneOf`, `lang` through `catalogLang`.
3. A copy: `mayExport(ctx)` (the workspace), else `{ kind, share_no_export }`; `pdfRendererMode() === null`: `{ kind, share_unavailable }`.
4. `checkScreen(ctx, input.screen)` with the caller's own context: issues come back as `{ path: 'screen.' + path, code }` (`screen` for the path `''`). A date in the year 0000 in a filter is refused here too (`filter`), as PostgreSQL has no such day; no rule of yours. What is stored is the **checked** screen with `title` set to `''`: the screen's own title is not taken over and not used as the share's title. `ctx.config` never holds an unpublished field, so one's own fields (part 47) fall out here without a rule of their own: prove it with an id that is in no published type.
   **What `jsonb` cannot hold** passes `checkScreen`: a zero character (`\u0000`) or half of a surrogate pair in a text, a caption or a filter. Stored, it would be a database error and a 500. Refuse it before `createShare` with `{ path: 'screen', code: 'shape' }` (look at every string of the checked screen, member names included).
   Then, for a copy, the person: `mayExportTypes(exportAccess(ctx.db, ctx, ctx.actor), screenTypeIds(screen))`, else `{ kind, share_no_export }` too: nobody mails out a copy of which they may export nothing. Its text fits both: a copy may not be made here, or of this; a link still can. When they may export some of it, the share is taken: the copy leaves out the rest and says so (TAS5S07r). A link asks no right to export: it holds no record.
5. `title`: control and bidi characters and halves of a surrogate pair out, trimmed, empty is null. `note` the same but line breaks stay. Neither is refused for holding a web address.
6. `createShare` with the actor, `permissionsVersion(heldRoleIds, configVersion, attributesHash)` for a copy, `typeIds` from `screenTypeIds(screen)` (walks the tree with `SCREEN_REFS`, kind `type`, each once, sorted). `share_day` and `key_reused` come from it.

A replayed command answers the first share, whatever the rest of the input says. But steps 1 to 4 run first, so a sender who lost a right, that to export included, gets a refusal, not a replay. The answer says nothing about the addresses.

The workspace's list of allowed networks (tenancy.md 6.2) is checked before the handler for every procedure of the contract; nothing is added here, and `packages/server/test/network/harden.test.ts` walks the new one by itself.

K1: valid call: `to: 'link'`, a `figure` of A's own type and field (`typeId`, `fieldId`), a new `commandId` each; swaps of both to B are refused and store nothing.

## Done when

- `pnpm test packages/server/test/share/share.test.ts` passes: `describe('screens.share')`, at least 26 tests through `testApp()`: link and mail and copy, the row, audit and event of each; `limited` shares a list with the amount column, sorted by it, or filtered by it: refused with the same issues as for an invented id, nothing stored; **the right to export** (three): a role that reads deals and exports none is refused a copy with `share_no_export`, nothing stored, and gets a link of the same screen; one that exports the won deals only may ask for a copy; a screen of two types, one of them exportable, too; an unpublished field; every refusal above; the list of refusals equals what the file met; the 51st of a day; ten equal commands at once; marker words of title, note, address and screen in no audit row, event, log line or error body; a screen of 40 kB (`BAD_REQUEST`); a filter with a date of the year 0000; a zero character and half a surrogate pair in a text, a caption, a filter, the title and the note: refused or taken out as above, never a 500; **who may call** (two): a good API key of a role that may do all, on `/api/v1/screens/share` 404 and on `/api/rpc/screens/share` 401, nothing stored and nothing queued; a member whose session came from company sign-on (`createSsoSession`) shares like any other; the feature off, `assistant.screens` off, another tenant's member, not signed in.
- `pnpm test packages/server/test/share/codes.test.ts packages/api-contract/test packages/server/test/billing-stage packages/server/test/api-keys packages/i18n/test packages/server/test/share` passes (`public.test.ts` names the ten public procedures and stays unedited; `api-keys/attacks.test.ts` walks the contract and meets the new one by itself): `describe('the texts of the share codes')`, at least 2.
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass.
- The report has `TAS10:`, `Plan changes needed:`, `Rows for TAS8:` (`screens.share` `always`; the card writes each address out in full and says that a copy cannot be called back and holds only what the user may export) and `UI deferred:` (the share form).
- `pnpm verify` exits 0 (last section).

## Out of scope

- Opening a share (S11), registering the job (S12). Until then no process knows it, so the tests here look at the event only and run no jobs.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences) but for this: rule 16 says since 23 December 2026 that a feature's screens are built with it. The three screens of this track are in none of these steps (`apps` and `e2e` are protected; `autobuild/SPEC.md`, "Screens for later"): build no screen and no browser test, and say under `UI deferred:` what the screen must do. Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new dependency.
- **TAS10's files are its own** (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`): used, never changed. Where a name differs from this brief, the code wins and the report says so.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) is built at the same time and is not in this branch; TAS9 is (`packages/server/src/assistant/files/**`, all named `assistant-files`): touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S10r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes 40 to 50 minutes (45 and 47 at the merge of main): in the background, output in a file, and do not stop it before 60. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone more than 5 minutes after the last run (it clears what earlier runs left), then all of it again; neither file nor limit changes. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
