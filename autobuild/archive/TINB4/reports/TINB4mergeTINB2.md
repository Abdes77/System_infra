STATUS: DONE

# TINB4mergeTINB2: TINB2 (b9abb275c) merged into claude/final-build-tinb4

The merge is staged with `MERGE_HEAD` in place; nothing was committed. Both sides hold main at 6befe96f.

Verify: exit 0 in 1409 s

One full run to its end after the last change to code, tests and documents (only the baseline seconds in the S09
brief and this report were written after it), nothing beside it: 1530 test files
and 58241 tests passed, 27 files and 50 tests skipped (the same skips as TINB2's closing run). An earlier start of it was
cut off after about 4 minutes by a restart of the container, with no test red until then; it does not count.

## The two security files, joined by meaning

`packages/server/src/inbox/leads-resolve.ts`, one query (`leadsHolding`) for both tracks:

- **TINB2 decides who joins.** A key is proven when a channel gave it (`source = 'channel'`) and its
  identity is of a proving channel (`provenIdentitySql`, by the stored `channel_kind`). An identity of a
  proving channel joins only leads named by such a key; a visitor joins any, a lead that proved the key
  before one where it was typed. Which lead is the most recently active is judged by the conversations of
  proving identities. TINB2's `leadsOfKeys` is gone; there is one look-up.
- **TINB4 stays:** `ResolvedLead.others`, the suggestions with their reasons, conversation keys, verified
  keys, `lockAll`. A conversation key never joins and only gives a suggestion.
- **One list.** `VERIFIED_KEY_KINDS` is built from `PROVEN_KEY_KINDS` and `UNPROVEN_KEY_CHANNELS`.
- `leadsHolding` leaves out the lead the identity has (`except`): for a person's further messages it
  finds nothing and does no ordering work.

`packages/server/src/inbox/ingest.ts`: both sides' steps kept: media event and standby guard (TINB2), then the
ids of verified suggestions (TINB4), all in the one last commit; `leadPeople` before `updateLead`.

**Who writes by email, on WhatsApp or on the test channel with a key only a visitor typed** gets a lead of
their own and one `unverified_channel_key` suggestion, never merged by itself. Tested through the ingest.

## The other conflicts

- `THIRD_PARTY.md`, `docs/DECISIONS.md`, `docs/KPI_LOG.md`: both sides kept, ours first.
- `autobuild/kpi.json`: TINB2's readings (the newer ones); K1, K2 and K4 measured again.
- `packages/db/test/tenant-tables.test.ts`: counted from `TENANT_TABLES`: 55 restore, 40 keep (38 without the
  two feed tables), 2 counters, 2 transient, 1 guard; 100 tables.
- `packages/api-contract/test/contract.test.ts`: the title names the keys of both sides; the list itself had merged.

## Merged without a conflict, changed in meaning

- **Conversation keys are no proof for TINB2's readers.** `lead-scope.ts` read `inbox_identity_keys`
  without a source. Now `SCOPE_IDENTITIES_SQL` asks `source = 'channel'` on both sides, and so do the keys
  of `leadScope` (the guard lets the AI repeat those). Taking out any one of the three makes the new test fail.
  All other readers: `leadsHolding` and `ensureLead` say it already; `detachGone` clears both kinds on purpose.
- **A removed channel.** TINB4S03 counted its keys as not verified because the kind was unknown; TINB2 keeps
  the kind on the identity, so a proven key stays proven and a typed one typed.
- Read and found right as merged: `leads.ts`, `sweep.ts`, `outbound.ts`, the reply files, isolation jobs and
  inputs, matrix part 36, client-role extras, row factories, restore manifest.
- `inbox.thread.human_replied` can come twice for one reply. Nothing in TINB4 subscribes to it; the rule is in
  the common file.

## Tests changed

- `inbox/leads/match.test.ts`: "a key of a removed channel still names its lead, and is not verified" wanted the
  opposite of TINB2's `channel_kind`. It is now "keeps what it is after its channel was removed" and proves the
  proven and the typed case, for joining and for `verified`. The helper `resolve` writes `channel_kind` as the
  ingest does; `write` stages a message as its channel's kind.
- Added there: the three channels against a visitor's typed key, through the ingest; proven before typed for a
  visitor; `VERIFIED_KEY_KINDS` against `UNPROVEN_KEY_CHANNELS`.
- Added in `inbox/ai/lead-scope.test.ts`: a conversation key is no step of the scope on either side.
- For S09's comparison: `isolation/inbox.test.ts` 30.3 s (40 tests), `matrix/part-36.test.ts` 4.2 s (254 tests).
- In the full run `match.test.ts` took 5.7 s and `lead-scope.test.ts` 6.9 s.
- No test deleted, skipped or loosened. No frozen contract file touched beyond TINB2's `docs/contracts/records.md`,
  which only TINB2 changed; the manifest check is green and asked for no line.

## Results

- `pnpm install`: lockfile up to date. `db:setup` ok; `db:migrate`: 9 applied, then 0; `--target test`: the same.
- `packages/server/test/inbox`: 932 passed. `packages/db/test`, `packages/api-contract/test`,
  `packages/permissions/test/matrix`, `packages/config/test/templates` and `/format`: 8518 passed. None skipped.
- `--only typecheck`, `--only lint`, `--only check`: ok.
- K1: 0 leaks, 2574 cases, tables 100 of 100, procedures 229 of 229, jobs 51 of 51. K2: 13105 of 13105.
  K4 (`TINB4-merge`): 0 failed of 5106, 11 migrations applied under load. All exit 0.
- KINB13, full form: 300 of 300 people one lead, 1200 of 1200 messages stored.
- KINB1, full form, in turn with TINB2's own tree: **missed twice, met once.** Stored p95 5,346, 5,304, then
  2,907 ms (limit 5,000) against TINB2's 5,382, then 2,791 ms. The machine became about twice as fast in between.
  In one more TINB2 run the target was met, its value not printed. `inbox.ingest` p50 58 against 56 ms: no cost of
  the merge that can be told from the spread.

## Plan corrected

- `TINB4-common.md`: "TINB2 lands first" is now section 5, "TINB2 is merged in" (which function answers what; the
  stand-in is gone; tests use a real widget visitor), and section 6, KINB1. Finding ids are `F-TINB4-<n>`: TINB2 made
  the check accept them.
- S04 finishes point 3 itself: migration 3632 `tenant.inbox_identity_confirmations`, one row per identity the
  member confirmed on either side, read by a second step of `SCOPE_IDENTITIES_SQL`. A visitor beside a proven person
  is not confirmed. What was only typed does not become or stay a proven person's contact. Counts in S10 follow.
- S06 reads the history through `leadScope`; what visitors cause counts against the website chats' AI share.
- S07a, S07b: a visitor's message, noted facts or `mark_not_a_fit` never touches the proven person's assessment. The reply
  hook now also passes the conversation id, without which it would have.
- S08: line numbers, TINB2's procedure test, what the suggestion screen must say. S09: attack cases 10 and 11 (check
  raised from 9 to 11). S10: three tables, KINB13 in its checks, KINB1 measured. S11: the `kpi:ai` row is there already.
- `plan.json`: protect lists hold TINB2's inbox tests; `validate`: valid, no error.
- KINB1 is not in the gate of S04 and S07b: a slow hour of the machine turns it red for any tree. They measure it
  before and after, in turn; the limit is 10 % on the `inbox.ingest` p50.

## Findings

- FINDINGS: F-TINB4-merge-1: `packages/server/test/inbox/kpi.test.ts` with `INBOX_KPI=1`: KINB1 at 5.3 to 5.4 s of its 5 s
  at a slow hour, for TINB2's tree as well. The known cause is outside the track: the record store's statements on the
  partitioned tables name no `tenant_id` (`docs/DECISIONS.md`, "TINB2S17: KINB1 p95 cause").
- `node tools/checks/frozen.mjs --reviewed` is red on this shallow clone (merge records of other tracks and of
  TINB2 whose merge commits are not in the clone); S10's brief already asks for `git fetch --unshallow` first.

## Open points

- A visitor on A's lead who types B's phone causes an `unverified_channel_key` suggestion for A and B, who may be
  strangers. It waits for a member (S03's design); S08's note for the screen says so.
- The change to who joins a lead and what the scope reads is tenant-internal security: it needs the independent
  review of `CLAUDE.md` before it ships. I am its author, so this report is not that review.
