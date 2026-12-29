STATUS: DONE

# TINB2S11 · Hardening: attack cases, permission matrix, leads across channels (KINB13)

## Done when

1. `pnpm verify` exits 0 within 900 s
   - `pnpm verify` (full run, in the background): `verify: pnpm test ok in 837.7 s`, `verify: ok in 837.8 s`, exit 0, 838 s wall clock (913 files passed, 18 skipped; 32905 tests passed).

2. `pnpm test packages/server/test/isolation/inbox.test.ts packages/permissions/test/matrix/part-36.test.ts packages/server/test/inbox/leads-channels.test.ts` passes, with at least 15 cases counted by the grep (17 written)
   - `Test Files  3 passed (3)`, `Tests  263 passed (263)`, `Duration  19.42s`.
   - `grep -cE "it\(['\"]TINB2 attack" packages/server/test/isolation/inbox.test.ts` → `17`.

3. `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads-channels.test.ts` passes and prints KINB13
   ```
   KINB13 people=30 messages=90/90 stored=90 one_lead=30/30 three_channels=30/30 distinct_leads=30 ingest_p95_ms=98.5 total_s=9.0
   KINB13 people=300 messages=900/900 stored=900 one_lead=300/300 three_channels=300/300 distinct_leads=300 ingest_p95_ms=100.5 total_s=82.1 (timed round)
   Tests  3 passed (3)   Duration  96.58s
   ```
   Default form (in `pnpm test`): `KINB13 people=5 messages=15/15 stored=15 one_lead=5/5 three_channels=5/5 distinct_leads=5 ingest_p95_ms=129.4 total_s=1.9`.

4. `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (run in the background, one after the other); `node tools/checks/findings.mjs --schema` exits 0
   - `K1: 0 leaks (1553 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 135 of 135; tenant jobs covered 34 of 34)`, exit 0.
   - `K2: 100% (12236 of 12236 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, matrix folder 4621))`, exit 0.
   - `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`, exit 0 (see Deviations: it failed before this step on two rows of other tracks).

5. The report names the guarded line of each case and lists the seam findings: below.

## The attack cases and the lines they guard

All in `packages/server/test/isolation/inbox.test.ts`, describe "the new channel kinds across tenants (TINB2 …)", on the existing world (`world.ts`: A's and B's WhatsApp and widget channels of TINB2S10, tenant C of the file) and the inbox test helpers (`support.ts` `metaChannel`, `addVerifiedEmailChannel`; `widget/http-support.ts`; the WhatsApp and Messenger fixtures; `email/mail-server.ts` fake IMAP). No second fixture system. The header comment lists them.

| Case | Guarded line(s) | Reverted and seen failing |
|---|---|---|
| 1 no signature → 401, nothing in A, B, C | `routes/inbox-hooks.ts:503` `if (!proven) return refuseAfterFloor(…)` (with `inbox/meta/signature.ts:58` `verifyMetaSignature`) | yes (M1) |
| 2 wrong signature (other bytes, other secret, a byte added) → one 401 body | same line 503 | yes (M1) |
| 3 handshake with wrong/empty/missing verify token → 403, no challenge | `inbox/meta/signature.ts:92`, `routes/inbox-hooks.ts:482` | yes (M2) |
| 4 a Page body and a WhatsApp body naming A's Page and B's number; one entry of A's business account with changes for A's and B's numbers | `routes/inbox-hooks.ts:315` (channel of that kind and account), `:354` (`own()` per unit), per-change units in `metaUnits` | — |
| 5 suspended tenant C's entry dropped, C unchanged; the rest of the body lands | `inbox_route_find` refusing a suspended tenant (migration 3610, TINB2S15a) and `routes/inbox-hooks.ts:317` (`takesHooks`, active tenant) | — |
| 6 B creates a channel on A's connection (spare and used) → `inbox_connection_invalid`, A unchanged, no route | `inbox/channels/store.ts:589` (`connection.tenantId !== db.tenantId`, behind the tenant read transaction) | — |
| 7 B's own valid token naming A's number (B's business account → unproven; A's business account → taken) | `inbox/channels/store.ts:656` (`if (!listed) return unproven()`), `:688`/`:857` (`inbox_route_taken`) | — |
| 8 A's token with B's key (A's site: refused; B's site: new B session, never A's); tokens signed with A's secret naming B's tenant/channel → 401, B unchanged | `inbox/widget/service.ts:309` (route of the key must name the token's tenant and channel), `:314` (claims vs channel), `:419` (resume only for the same channel) | — |
| 9 token from B's site, an evil site, http, another port, a subdomain, `null`, none → 401, no CORS | `inbox/widget/service.ts:316` (allowed origins), `:294` (session's own origin) | yes (M3) |
| 10 expired: by the token (clock past TTL) and by the row → 401; resume starts afresh | `inbox/widget/service.ts:293` (row expiry) and the token's `exp` (`token.ts` `verifyWidgetToken`) | yes (M10, row part) |
| 11 revoked: by the row, and by `inbox.widget.rotateKey` → 401; resume starts afresh with the new secret | `inbox/widget/service.ts:292` (`revoked_at === null`) | yes (M4) |
| 12 `GET` messages: two visitors of A and one of B, forged cursors → only the session's own message | `inbox/widget/service.ts:720` (conversation by the session's visitor identity on its channel), `:790` (record's conversation) | yes (M6) |
| 13 unverified mailbox (B's held address and a free one) claims no route, stages nothing; control: a verified mailbox on the same server stages the mail | `inbox/email/poll.ts:191` (proof only), `:567` (`ChannelUnverifiedError`), `:687` (no cursor for an unverified channel) | 191+567 reverted: still passes because of 687 (three guards in depth) |
| 14 refusals of the test hook (known/unknown account) and the widget (known key wrong origin / unknown key / forged token) identical and ≥ `INBOX_REFUSAL_FLOOR_MS`, `refusalHooks.floorMs = null` in this case only | `inbox/refusal.ts:171` (floor), `:161` (one refusal) | yes (M14) |
| 15 A's WhatsApp message naming B's files as stored items and a provider medium; A's event naming B's message and file → no B file attached, calls only through A's connection, B unchanged | `inbox/media.ts:241` (the message's channel's own connection, read in the run's tenant), `:316` `claimable`, `records/src/store/attachments.ts:97` (claim keyed by tenant and uploader) | — |
| 16 WhatsApp create/update/test/templates, Messenger create (fake `/me`)/test/refused create, widget create/test/rotate/session, list, settings, remove: no token, Page token or signing secret (old and rotated) in answers, audit, outbox, logs | `inbox/channels/store.ts:283` `channelSummary` (secret names only), `inbox/widget/service.ts:469` (audit names fields only) | — |
| 17 visitor's lead joined with a newer test-channel conversation (same email) → widget lists only its own conversation, any cursor | `inbox/widget/service.ts:720` (by identity and channel, not by lead) | yes (a lead-based `conversationOf`) |

Mutation spot-checks: eight reverts (M1 signature, M2 verify token, M3 origin, M4 revocation, M6 conversation filter, M10 expiry, M14 floor, and a lead-based conversation lookup for 17); each failed its case, and each source file was restored from its copy (`git status` shows no change under `packages/server/src`).

No case found a defect, so nothing was repaired and no finding was opened (`docs/security/findings.json` unchanged).

## Other parts

- `packages/server/test/isolation-jobs/inbox.ts`: `inbox.media.fetch` and `inbox.whatsapp.templates.sync` were present. They now do real work for A beside the events naming B's and C's ids. Media: `prepare` stages a message of A on its WhatsApp channel with a provider medium and B's two files as stored items. `produced` returns A's media calls and requires that the message is stored and that at least one call went through A's connection. Templates: `produced` returns A's `message_templates` call through A's world WhatsApp connection and requires that it exists. `pnpm test packages/server/test/isolation/jobs.test.ts -t "inbox\."`: 7 passed; K1 covers 34 of 34 jobs.
- `packages/permissions/test/matrix/part-36-oracle.ts` and `part-36.test.ts`: `part36FieldCases` covers `attachments`, `template_name`, `template_language` and `template_params` under admin, sales and viewer, on both storage settings. The cases are: read on another user's record; create with the field; set on an own record; set on another user's record; and, for attachments, a file the server wrote, which no user's write claims (`invalid`). That makes 51 cases per storage setting, 102 new in all; the file has 229 tests.
- `packages/server/test/inbox/leads-channels.test.ts` (KINB13):
  - One person writes by email, through a verified mailbox and the poll over the fake IMAP. They then write in the widget, through the HTTP routes, giving that email and a phone, and then on WhatsApp, through a signed Meta webhook, from that phone. They end with one lead: `channels` is `email`, `whatsapp`, `widget`, and `inbox.leads.timeline` as admin holds three conversations.
  - Three people who share no proven key, with one typing another's address and phone into the text, end with three leads.
  - The set runs as rounds: 5 people by default, and 30 then 300 people with `INBOX_KPI=1`.
- `docs/DECISIONS.md`: three lines. One says widget keys are proven by nobody but the visitor. One explains the one-product-per-body reading of case 4. One describes the KINB13 rounds.

Durations of the new test files and cases (local, default form):
- `isolation/inbox.test.ts`: 18.8 s for the whole file (13.7 s before this step). The 17 TINB2 cases take about 5 s.
- `permissions/test/matrix/part-36.test.ts`: 5.0 s.
- `inbox/leads-channels.test.ts`: 6.3 s (set round 1.6 to 1.9 s). The `INBOX_KPI=1` form takes 96.6 s.
- The two job entries take under 1 s each inside `jobs.test.ts`.

## Seam check: TINB2S02 to TINB2S18 against main

I compared the diff of `git merge-base HEAD origin/main` (3f8d8bec) to HEAD, and the current `origin/main` file list, looking for files of the same role. Findings:
- **Duplicates of main (rule 15): none found.**
  - `inbox/meta/signature.ts`, `widget/token.ts` and `channels/test/webhook.ts` each use `node:crypto`'s `timingSafeEqual` inline. That is the pattern of main's `workflows/hook-signature.ts`, `adapters/object-store.ts` and `routes/cron.ts`; main has no shared helper that they bypass, and Meta's `X-Hub-Signature-256` format differs from main's hook signature.
  - `widget/limits.ts` reuses `countRequest`.
  - `widget/origins.ts` normalises a channel's allow-list, which is not the app's own-host guard of `app.ts`.
  - The Graph client, transport, media, uploads and channel store reuse main's pieces, as the DECISIONS "reuse existing … instead of port" lines of TINB2S02 to TINB2S18 record.
- **`THIRD_PARTY.md` rows: none missing.** Every file in the diff whose header says it was ported or adapted has its row. The one hit without a row, `test/inbox/meta/kpi.test.ts`, only uses the ported fixtures, which have their own rows.
- **Catalog keys: none missing.**
  - All 31 literal `inboxText(...)` keys of `packages/server/src` exist in `inbox/locales/en.json`.
  - The dynamic keys resolve to existing ones: `whatsapp.failure.*` and `messenger.failure.*` (connection_revoked, window_closed, passing, lasting, missing_credentials, media_unavailable, unsupported_message, no_message_id), and `error.inbox_template_*`.
  - The input-shape issue codes (`invalid_format`, `required`, `inbox_text_with_template`, …) carry no message, as TINB's other shape issues do.

## Deviations

- **Case 4.** Meta sends one product per body, so "one body naming A's Page and B's number" is sent as a Page body and a WhatsApp body that each name both accounts. The case adds one entry of A's business account whose changes name A's and B's numbers (DECISIONS line).
- **`docs/THREAT_MODEL.md` (outside Owns).** `node tools/checks/findings.mjs --schema` already failed before this step, on two rows written by other tracks:
  - TPERF's "Scoped reads through the record index" named a folder as its proof.
  - Part 10's print row had a proof with a note after the path.

  I replaced these two rows with their text on `origin/main`, where they are already corrected, so the merge brings the same lines. This was needed for the Done-when item; nothing else of the file changed.
- **KINB13 printing.** KINB13 writes its line with `process.stdout.write`, because vitest hides `console.log` of passing tests by default and the brief asks that the line is printed. The test's timeout is 60 s by default and 1,200 s only with `INBOX_KPI=1`; no existing limit was changed.

## Skipped

None. No live check: all cases run against the world's fake Graph API, the fake IMAP and the local app.

## For the chain session

- Widget keys are proven by nobody but the visitor. The email and phone typed into the website chat's start form become lead keys after the first message (QINB.35; DECISIONS, TINB2S11), so a visitor can join a stranger's lead by typing their address. TINB3 and TINB4 should keep widget-only keys out of the model's context, or give them to it only as unconfirmed suggestions, never as a proven identity.
- `pnpm verify` took 838 s against the 900 s step limit; later steps have about 60 s to spare.

## Rule 14 / 15 and UI

- No search was made: this step is platform-specific test and isolation work (tenant isolation, permissions, the inbox's own routes), which rule 14 excludes. Nothing was copied or ported, so there is no `THIRD_PARTY.md` row.
- UI: none built; no line for `autobuild/UI_DEFERRED.md`.
