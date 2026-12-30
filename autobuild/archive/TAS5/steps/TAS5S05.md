# TAS5S05 · Procedures screens.sharedList and screens.sharedRevoke

## Outcome

A member sees the screens they shared and whether each mail went out, and takes one back. The answers say
whether a mail went out, never why one did not.

## Read

- `packages/server/src/share/store.ts` (TAS5S04)
- `packages/api-contract/src/contract/reports.ts`, `packages/api-contract/src/contract/index.ts` lines 40 to 92, `packages/api-contract/src/meta.ts` lines 28 to 60
- `packages/server/src/procedures/base.ts`, `packages/server/src/procedures/index.ts` lines 44 to 94 (`records: { ...records, ...csvProcedures }`: a group made of two files), `packages/server/src/procedures/records.ts` lines 14 to 50 (`mapped`), `packages/server/src/procedures/push.ts` lines 15 to 25 (a support session is refused)
- the lists a new procedure is written into: `docs/ARCHITECTURE.md` near line 2286 (rows `print` and `reports` of the table of section 10; `packages/api-contract/test/contract.test.ts` lines 31 to 53 reads it), `packages/server/test/billing-stage/matrix.test.ts` lines 118 to 148 (the list `reads`)
- K1: `packages/server/test/isolation-inputs/reports.ts`, `packages/server/test/isolation-inputs/types.ts` lines 13 to 30 and 170 to 230, `packages/server/test/isolation/world.ts` lines 1066 to 1095 and 1235 to 1340 (how an output of each tenant is seeded and listed in `ids` and `ownIds`)

## Owns

- `packages/api-contract/src/contract/screens-shared.ts` (new), a line in `contract/index.ts`; `packages/server/src/procedures/screens-shared.ts` (new), a line in `procedures/index.ts`
- `docs/ARCHITECTURE.md`: one new row in the table of section 10; `packages/server/test/billing-stage/matrix.test.ts`: `screens.sharedList` in `reads`
- `packages/server/test/isolation-inputs/screens-shared.ts` (new), additions to `isolation-inputs/types.ts` and `isolation/world.ts`
- `packages/server/test/share/procedures.test.ts` (new), `packages/server/src/share/store.ts` (`publicState`)
- `packages/server/src/emails/screen-share-title.tsx` (new, one line) and the key `sharedScreen.defaultTitle` in `packages/server/src/emails/locales/en.json`

## Do not change

- The public API (`publicApi` stays unset), other procedures, `packages/permissions/**`.

## Interfaces

**Another track (TAS10) adds the group `screens` with its own files `contract/screens.ts`, `procedures/screens.ts` and `isolation-inputs/screens.ts`.** They are not here yet. So make no file of those names: this track's files are called `screens-shared.ts`, export `sharedScreens`, and the two index files get `screens: sharedScreens` (later `{ ...screens, ...sharedScreens }`), as `records` is put together.

```ts
const sharing = { feature: 'assistant.share', scope: 'tenant' } as const;
sharedList:   effect 'read',   input { cursor?: string (≤ 500), limit?: 1..50, default 20 } | undefined
  -> { items: { id; kind: 'link' | 'copy'; title: string; path: string | null; createdAt; expiresAt; revokedAt: string | null;
        state: 'open' | 'sending' | 'sent' | 'partly_sent' | 'not_sent' | 'rights_changed' | 'taken_back' | 'expired';
        recipients: { address: string; state: 'waiting' | 'sent' | 'not_sent' | 'unconfirmed' }[] }[]; nextCursor: string | null }
sharedRevoke: effect 'change', input { id: string (≤ 100) } -> { id; revokedAt; alreadySent: number }
```

- `path` is `/shared/<id>` for a link, null for a copy. `title` is never null: without a typed one it is the catalog text ("Shared screen"), from `shareTitle(title: string | null, lang?: string): string` in `emails/screen-share-title.tsx`, which reads `emailText('sharedScreen.defaultTitle', lang)` (a file of its own as `fallback-name.tsx`, because the check `literal-text` looks for the keys a template uses). The mail of TAS5S06 and `sharedGet` use it too.
- **What the sender is told.** Of a recipient: `queued` and `sending` are `waiting`; `sent`; `unconfirmed` (the provider never answered and we do not send again); every other one is `not_sent`. No reason (`suppressed` would tell that the person complained or that the address is dead), no audience, no message id, no domain. **Accepted, and to be written down as a DECISIONS line:** in a workspace whose mail to outsiders is held or limited, `sent` for one address and `not_sent` for another lets the sender conclude which one is a member's. Sharing among colleagues is not refused for that; a member may see the list of members' names anyway. `code` of the row is not answered either, but for `rights_changed`, which is about the sender. Addresses are the sender's own input; after 30 days the list is empty.
- `sharedList` reads the caller's own rows only (`owner_id`), newest first, `(tenant_id, owner_id, created_at desc, id)`; a cursor from anywhere else is `VALIDATION` `{ path: 'cursor', code: 'invalid_cursor' }`.
- `sharedRevoke`: another person's, another tenant's and an unknown id are all `NOT_FOUND`; the owner may take back an expired one (nothing happens). A support session (`actor.staffId`) and a preview (`isPreviewRequest`) are `FORBIDDEN` for `sharedRevoke`; for the list a support session is `FORBIDDEN` too: it holds addresses.
- Without `assistant.share`: `NOT_FOUND`, as everywhere. Both work without any other feature, so that a share can always be taken back.
- K1: seed for each tenant through `createShare` a link of the owner (`sharedScreenId`) and a second link (`spareSharedScreenId`, the one the valid `sharedRevoke` takes back), both without addresses (a queued one would wait for a job that does not exist before TAS5S12r); the sentinel stands in the title, the note and a text of the screen. Both ids go into `ownIds`. Entries: `screens.sharedList` (no swap), `screens.sharedRevoke` (swap `spareSharedScreenId`).

## Done when

- `pnpm test packages/server/test/share/procedures.test.ts` passes through `testApp()` as signed-in members of `crmWorkspace()`: `describe('screens.sharedList')`, at least 8 tests (own rows only; pages of 2 over 5 rows with equal times; each state; the eleven recipient states give only the four words; no key of an answer beyond the ones above; the default title), `describe('screens.sharedRevoke')`, at least 7 (twice; a colleague's; feature off; preview; support session; `alreadySent`).
- `pnpm kpi:k1 --gate` passes, `tenant procedures covered` two more than before; `pnpm test packages/api-contract/test packages/server/test/billing-stage` passes.
- The report has the line `Rows for TAS8:` `screens.sharedList` class `read`, `screens.sharedRevoke` class `always`, and the line `UI deferred:` own shares, take back.
- `pnpm verify` exits 0 (last section).

## Out of scope

- `screens.share` (S10), `screens.sharedGet` (S11), any screen.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). Everything here is specific to this product or small glue, so no package search is needed. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new dependency.
- **Track TAS10 (the shape of a screen, checking and cutting it) is not on this branch**: `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and the feature `assistant.screens` do not exist here; do not import, imitate or create them. A screen is a JSON value `{ format: 1, title, root }` whose `root` is a `BlockNode` of `@erp/config`.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S05: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes about 30 minutes: in the background, output in a file, and do not stop it before 60. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
