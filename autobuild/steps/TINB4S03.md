# TINB4S03 · Matching: merge suggestions, verified keys and keys found in the conversation

## Outcome

When two leads may be one person, a merge suggestion records it; a key the customer only wrote in
a message, or typed into a form, is kept apart from a key a channel verified (`autobuild/SPEC.md`
QINB.65; `docs/design/part-36.md` 13 L2, L5):

- `packages/server/src/inbox/leads/match.ts` (new), every function in the caller's write
  transaction of one tenant (`TenantWriteTx`), every statement naming `tx.tenantId`:
  - `VERIFIED_KEY_KINDS`: per channel kind, the key kinds its provider verifies: `email` →
    `email` (the sender address), `whatsapp` → `phone`, `test` → `email` and `phone` (the build's
    stand-in for the provider channels: its sender fields are signed with the tenant's own channel
    secret), `widget`, `messenger`, `instagram` → none (a widget's start form is typed by the
    visitor). One `- TINB4S03:` line in `docs/DECISIONS.md` records this rule: only verified keys
    merge by themselves; a widget key gives a suggestion that waits for a member.
  - `suggestMerge(tx, { leadId, otherLeadId, reason, keyKind })`: one row of
    `tenant.inbox_merge_suggestions` (TINB4S01), the pair ordered, `type_id` the inbox's bound lead
    type, `on conflict do nothing` on pair and reason; a pair of one lead, a lead id this tenant's
    identities and lead state do not know, or a pair already `merged`, writes nothing. Returns the
    id or null. It queues nothing (TINB4S04 queues the automatic merge after the ingest's last
    commit, so a merge never races the ingest that found the pair).
  - `recordConversationKeys(tx, { leadId, identityId, keys })`: the email addresses and phone
    numbers the assessment found (TINB4S07b calls it), normalized with `normalizeEmailKey` /
    `normalizePhoneKey` (a value that does not normalize is dropped), stored in
    `tenant.inbox_identity_keys` with `source = 'conversation'` under `identityId`; a key the
    identity already holds stays as it is (a channel key is never turned into a conversation key).
    For each such key another lead holds: `suggestMerge` with reason `conversation_key`.
- `resolveLead` (`packages/server/src/inbox/leads-resolve.ts`) keeps its signature and every
  current answer, and:
  - finds leads only by keys with `source = 'channel'`; the key upsert sets `source = 'channel'`
    when the channel proves a key the identity held as a conversation key;
  - `ResolvedLead` gains `others: { leadId, keyKind, verified }[]`: the other leads holding one of
    the identity's normalized keys, also when the identity already had its lead (a visitor who
    later gives another lead's email); `verified` when both this identity's channel and the other
    side's channel (`inbox_identities.channel_id` → `inbox_channels.kind`) verify that key kind and
    the other side's key is `channel`-sourced.
- Every other reader of `tenant.inbox_identity_keys` where a key acts as proof filters `source =
  'channel'`: today `ingest.ts` near line 772 (`ensureLead` fills a new lead's email and phone from
  the seed identity's keys) and `leads-resolve.ts` near line 211 (`leadsOfKeys`); `ingest.ts` near
  line 697 (`detachGone`, clears lead ids) needs none. List each reader with its decision in your
  report (`grep -n inbox_identity_keys -r packages/server/src`).
- The ingest (`ingest.ts`, right after `resolveLead`, same transaction) calls `suggestMerge` for
  each of `others`: reason `shared_channel_key` when `verified`, `unverified_channel_key` when the
  other side's key is a channel key but not verified on both sides, else `conversation_key`;
  `keyKind` email before phone. Its audit gains the count of suggestions written (ids only), and
  the ids of `shared_channel_key` rows are carried to its last step (TINB4S04 queues them there).

## Read

- `autobuild/steps/TINB4-common.md` (all of it: the gate, the full verify, ids)
- `autobuild/SPEC.md` QINB.65; `docs/design/part-36.md` 13 L2, L5, L7; `autobuild/designs/tinb.md` "Wrong joins are worse than missed ones"
- `packages/server/src/inbox/leads-resolve.ts`; `packages/server/src/inbox/ingest.ts` lines 360-560 and 680-800
- `packages/server/test/inbox/leads-resolve.test.ts`, `packages/server/test/inbox/support.ts`
- `packages/db/migrations/tenant/3606_inbox_leads.sql`, `3630_inbox_leads_ai.sql`, `3631_inbox_identity_keys_source.sql`

## Owns

- `packages/server/src/inbox/leads/match.ts` (new); `packages/server/test/inbox/leads/match.test.ts` (new)
- `packages/server/src/inbox/leads-resolve.ts`, `packages/server/src/inbox/ingest.ts` (the key filters, the hook and its audit only); `docs/DECISIONS.md` (lines at the end)

## Do not change

- The tests of TINB4S01 and TINB4S02; TINB's `leads-resolve.test.ts`, `leads-kpi.test.ts`,
  `leads-unread.test.ts` and `ingest.test.ts` keep passing as they are. Every frozen file; `e2e/**`.

## Interfaces

- Provides `VERIFIED_KEY_KINDS`, `suggestMerge`, `recordConversationKeys`, `ResolvedLead.others`
  to TINB4S04 and TINB4S07b.

## Reuse and port (builder rules 14 and 15)

- Reuse before port: extend `resolveLead` and its normalization (`libphonenumber-js`, installed);
  never a second resolver; nothing is ported. Line at the end of `docs/DECISIONS.md`: `- TINB4 (18
  December 2026), TINB4S03: reuse existing resolveLead and its key normalization
  (inbox/leads-resolve.ts) instead of port of the source's contact identity matching
  (upsertContact, contact_identities): ...`. Rule 14 does not apply.
- The reviewer treats any duplicate of main's code as a MUST.

## Done when

- a full `pnpm verify` exited 0 (common file section 1; the report's `Verify:` line); in it
  `packages/server/test/inbox/leads/match.test.ts` passes, through the ingest on test channels: a person on two leads (one by phone, one by email) then writing with
  both keys gives one `shared_channel_key` suggestion, also when the message is ingested again; an
  identity with a lead that later proves another lead's key gives one; a widget identity's key (a
  `widget` channel row written by the test, through `resolveLead`: TINB2's adapter is not on main)
  gives `unverified_channel_key`, never `shared_channel_key`; a conversation key never attaches a
  new identity that proves it (a new lead is made, a `conversation_key` suggestion written) and is
  never copied into a new lead's email or phone; a channel key is never downgraded; a pair of one
  lead or an unknown id writes nothing; tenant B's lead with the same key is never matched
- in the same run TINB's resolve, ingest, unread and lead KPI tests still pass unchanged
- the new test file takes at most 20 s in that run
- `pnpm check:no-crm-code` passes; the report lists every reader of `inbox_identity_keys`

## Out of scope

- Merging and queueing it (TINB4S04); finding conversation keys (TINB4S07b); procedures; screens (rule 16).

## For the reviewer (independent: you did not see the work)

This decides which identities join a lead. Check: no key of `source = 'conversation'` and no
unverified key can attach an identity or make a `shared_channel_key` row; every reader of the key
table is filtered where a key is proof; the ingest's locks still cover every key it reads; no
statement reads or writes another tenant; no key value in a suggestion or audit row; one row per
pair and reason under replay. Do not read `autobuild/reports/TINB4S03.md` before you have formed
your own findings.

## For the orchestrator

After this review, add to the track's `autobuild/FABLE_OWED.TINB4.md`: `| TINB4S03 | independent review of
lead matching and verified keys (tenant isolation, identity joins) done on Opus at high; Fable
second look owed | git log --oneline --grep '^TINB4S03' |`.
