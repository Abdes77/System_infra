# TAS5S04 · The store of shares: create, read, take back, note an opening

## Outcome

The functions that write and read `tenant.shared_screens`: one share for one command however often and however parallel it is
sent, at most 50 a person and UTC day, audit rows that hold ids, counts, domains and fingerprints and never a word the sender
wrote, taking back at once, and "opened" noted once a day and person. No procedure and no job is made here.

## Read

- `packages/db/migrations/tenant/4640_shared_screens.sql` (TAS5S01)
- `packages/server/src/procedures/reports.ts` lines 162 to 233 and `packages/server/src/procedures/print.ts` lines 226 to 266 (lock, claim, count, replay in one `commitChange`)
- `packages/db/src/command-log.ts` lines 60 to 155 (`claimCommand`, `completeCommand`)
- `packages/server/src/email/sender.ts` lines 64 to 78 (`plausibleAddress`), `packages/server/src/email/hash.ts` (`addressHash`), `packages/server/src/email/log.ts` lines 58 to 100 (a cursor to the microsecond)
- `packages/server/src/procedures/base.ts`, `packages/server/src/notifications/people.ts` last function (`isMember`, never cached)
- `packages/server/test/procedures/support.ts` lines 85 to 147 (`crmWorkspace`), `packages/server/test/print/support.ts` lines 203 to 222 (`inTenant` reads the audit log and the outbox as the migrator)

## Owns

- `packages/server/src/share/store.ts`, `packages/server/src/share/addresses.ts` (new), `packages/server/test/share/store.test.ts`, `packages/server/test/share/addresses.test.ts` (new), `packages/server/test/share/support.ts`

## Do not change

- `packages/db/**`, `packages/server/src/email/**`, `packages/server/src/procedures/**`, `packages/server/src/jobs/**`.

## Interfaces

```ts
export const SHARE_LIMITS = { perDay: 50, emails: 5, title: 120, note: 500, linkDays: 90, copyDays: 30, addressDays: 30 } as const;
export const SCREENS_SHARE_SEND_JOB = 'screens.share.send';        // the job itself: TAS5S07r
export type ShareKind = 'link' | 'copy';
export type ShareState = 'ready' | 'queued' | 'done' | 'rights_changed' | 'failed';
export type RecipientState = 'queued' | 'sending' | 'sent' | 'held' | 'limited' | 'suppressed' | 'paused' | 'invalid'
  | 'failed' | 'cancelled' | 'unconfirmed';
export interface ShareRecipient { n: number; address: string; state: RecipientState; audience?: 'member' | 'external';
  messageId?: string; claimedAt?: string /* first claim, never moved */; leaseId?: string; leaseUntil?: string; tries?: number; at?: string } // n: 1 to 5, never changes
export interface ShareRow { id; ownerId; kind; title: string | null; note: string | null; screen: Json; permissionsVersion: number | null;
  lang; timeZone; state; code: string | null; recipients: ShareRecipient[]; createdAt; sentAt; expiresAt; revokedAt }  // times: ISO, UTC
export interface NewShare { kind: ShareKind; title: string | null; note: string | null; screen: Json; typeIds: string[];
  permissionsVersion: number | null; lang: string; timeZone: string; addresses: string[]; commandId: string }
export function createShare(db: TenantDb, actor: Actor, share: NewShare, o?: { now?: Date }): Promise<{ id: string; kind: ShareKind; state: ShareState }>;
export function readShare(db: TenantDb, id: string): Promise<ShareRow | null>;
export function openableShare(db: TenantDb, id: string, o?: { now?: Date }): Promise<ShareRow | null>;
export function listShares(db: TenantDb, ownerId: string, q: { cursor?: string; limit?: number }): Promise<{ items: ShareRow[]; nextCursor: string | null }>;
export function revokeShare(db: TenantDb, actor: Actor, ownerId: string, id: string, o?): Promise<{ id: string; revokedAt: string; alreadySent: number } | null>;
export function noteOpen(db: TenantDb, actor: Actor, shareId: string, viewerId: string, o?): Promise<boolean>;
// addresses.ts
export function shareAddresses(emails: readonly string[]): { addresses: string[] } | { issues: { path: string; code: string }[] };
export function addressFacts(tenantId: string, addresses: readonly string[]): { addresses: number; domains: string[]; hashes: string[] };
```

- **`screen` is stored as given.** Whoever calls `createShare` has checked it for the sender (TAS5S10r). Say so in the comment; do not pretend to check here.
- **`createShare`**: one `commitChange`, action `screen.share`. In `validate`, in this order: `pg_advisory_xact_lock(hashtextextended('screens.share:<tenant>:<owner>', 0))`; `claimCommand` with the object `{ kind: 'shared_screen', id: '<kind>:<link|email>' }`; a replay ends the change with nothing written and answers the first share's id, kind and state; then, for a command the log does not know, read `shared_screens` by `(tenant_id, command_id)`: the log forgets after 14 days, the row lives up to 90. The row of the same owner, kind and way (state `ready` is a link without mail, any other state had mail) is answered as a replay, any other is `key_reused`, so the unique index is never what refuses; only then count the owner's rows with `created_at` since the start of the UTC day: 50 or more is `ValidationError` `{ path: 'screen', code: 'share_day' }`. So the 50th sent twice still answers, and two at once cannot both be the 50th. `completeCommand` stores the share's id (as `typeId` too, with a comment: a share has no record type). The same `commandId` by another person, kind or way is `key_reused`.
- With addresses: state `queued`, each recipient `queued`, and `jobEvent(SCREENS_SHARE_SEND_JOB, { shareId })`. Without: `ready`. `expires_at`: 90 days for a link, 30 for a copy. Events: topic `screen.share`, payload `{ shareId }`. **Outbox payloads carry ids only**: no address, title, note or screen.
- **Audit** of `screen.share`: `{ shareId, kind, typeIds, addresses, domains, hashes }` (`addressFacts`: domains lower case, sorted, once each; hashes by `addressHash`, as the e-mail log). Never an address, the title, the note, a length of them, or anything of the screen.
- **`shareAddresses`**: trims, refuses with `{ path: 'emails.<i>', code: 'invalid' }` what `plausibleAddress` refuses, takes one of equal addresses (case ignored), 1 to 5 left, else `{ path: 'emails', code: 'required' | 'too_many' }`. It never looks up who a person is.
- **`openableShare`**: null for no row, a copy, an expired or taken back one, and one whose owner is not a member now (`isMember`, asked last). All five are the same `null`.
- **`revokeShare`**: the owner's row only (else null); a second call answers the first time and writes nothing. It sets `revoked_at` under the row lock (`for update`), turns `queued` recipients into `cancelled`, leaves `sending` and `sent` as they are; `alreadySent` counts both of these. Audit `screen.share_revoke` `{ shareId, alreadySent }`.
- **`noteOpen`**: `insert ... on conflict do nothing` for the UTC day; only a new row writes the audit `screen.share_open` `{ shareId }` with the viewer as actor; answers whether it did. Read first without a write transaction, so an opening later that day writes nothing.
- Ids that are no UUID are `null`, never a thrown database error. Every statement names the tenant.

## Done when

- `pnpm test packages/server/test/share/store.test.ts` passes, each block with the state read back from the table: `creating a share` at least 8; `a repeated command` at least 7 (with the row of `command_log` removed: the same request answers the first share, another kind and another person are `key_reused`, no database error; twice in a row; 10 at once give one row, one event, one audit row and ten equal answers; another person's; another kind; after the first failed); `the daily limit` at least 4 (the 51st; 60 at once from 45 leave exactly 50; the 50th repeated; the next UTC day; another person is free); `reading a share` at least 7; `taking back` at least 5; `opens` at least 4 (20 at once write one row and one audit row); `what is written down` at least 3: with marker words in title, note, screen and address, no marker stands in the audit row, the events, the command log or anything the test's captured `console` got.
- `pnpm test packages/server/test/share/addresses.test.ts` passes: `describe('addresses')`, at least 9: line breaks, a second `@`, angle brackets, `a@b.test\r\nBcc: c@d.test`, six addresses, two spellings, a domain of another script.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Procedures (S05, S10, S11), sending (S07), removing old rows (S08).

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences, no screen and no browser test). The command log, the address check, the fingerprint and the advisory-lock pattern exist and are named above. The report has the lines `Rule 14:`, `Reuse:` and, when a person would see something, `UI deferred:`.
- No change of a frozen file, no migration, no new dependency.
- **Track TAS10 (the shape of a screen, checking and cutting it) is not on this branch**: `packages/server/src/assistant/`, `packages/api-contract/src/schemas/screen.ts` and the feature `assistant.screens` do not exist here; do not import, imitate or create them. A screen is a JSON value `{ format: 1, title, root }` whose `root` is a `BlockNode` of `@erp/config`.
- TAS8 (`packages/server/src/assistant/{rules/**,decide.ts,reactions.ts}`, `middleware/gate.ts`) and TAS9 (all named `assistant-files`) are built at the same time: touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S04: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes about 30 minutes: in the background, output in a file, and do not stop it before 60. The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
