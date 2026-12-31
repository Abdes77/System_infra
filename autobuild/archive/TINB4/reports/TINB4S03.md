STATUS: DONE

# TINB4S03: merge suggestions, verified keys and conversation keys

Verify: exit 0 in 1733 s

That was the second full run. The first ended `exit 1 in 1660 s` on one test outside the track (the
`FINDINGS:` line below); no code changed between the two.

## Done when

- Full `pnpm verify`: 1503 test files and 57721 tests passed, 26 files and 48 tests skipped (the same
  skips as TINB4S02's run); typecheck, lint and check ok. In it
  `packages/server/test/inbox/leads/match.test.ts` passed 18 of 18:
  - a person on two leads (phone, email) who writes with both keys: one `shared_channel_key` row, also
    after a run cut off after step 2, a repeat of the same event and two more messages;
  - an identity with a lead that later proves another lead's key: one row, its id in the audit of the
    last commit;
  - a widget identity's key: `verified: false` from `resolveLead` whichever side typed it, and
    `unverified_channel_key` through the ingest (a test-channel message proving a number a widget
    visitor typed). There is no widget adapter on main, so the widget side goes through `resolveLead`;
  - a conversation key: a new identity that proves it gets a new lead and a `conversation_key` row; it
    is not copied into a new lead's email or phone (lead record made after the key was stored); a
    channel key stays a channel key, and a conversation key becomes one when the channel proves it;
  - a pair of one lead, an unknown id, a lead of tenant B, and a merged pair: nothing written;
  - tenant B's lead with the same key: never matched, no row in either tenant.
- Same run, files unchanged: `leads-resolve.test.ts` 8 of 8, `ingest.test.ts` 16 of 16,
  `leads-unread.test.ts` 2 of 2, `leads-kpi.test.ts` 2 of 2 (short form), `isolation/inbox.test.ts` 23
  of 23, `isolation/jobs.test.ts` 52 of 52.
- The new test file took 5.5 s in that run (limit 20 s).
- `pnpm check:no-crm-code`: "no-crm-code ok: 1425 files".

## Every reader and writer of `tenant.inbox_identity_keys` in `packages/server/src`

| Place | What it does | Decision |
| --- | --- | --- |
| `inbox/leads-resolve.ts` `leadsHolding` (was `leadsOfKeys`) | leads holding a key | reads both sources and returns `source`; `resolveLead` attaches only with `source = 'channel'`, conversation holders go to `others` only |
| `inbox/leads-resolve.ts` `resolveLead` upsert | writes the channel's keys | writes `source = 'channel'`, also over a conversation key |
| `inbox/ingest.ts` `ensureLead` | fills a new lead's email and phone | filters `source = 'channel'` |
| `inbox/ingest.ts` `detachGone` | clears the lead id of a deleted lead | no filter: both sources must let go of the lead |
| `inbox/leads/match.ts` `recordConversationKeys` | writes conversation keys | `on conflict do nothing`; looks up holders through `leadsHolding` with nothing verified |

## Deviations:

- **The brief contradicts itself on widget keys; please confirm at review.** The outcome says
  `resolveLead` keeps every current answer, and today a new widget visitor joins the lead whose key they
  typed. The reviewer note says no unverified key can attach an identity. I kept the join: it is the
  owner's rule (design 13 L2 and L6, QINB.35), and TINB2's branch has a KPI test that needs it (KINB13).
  So a typed key can still attach a *new* identity; it never makes a `shared_channel_key` row or joins
  two existing leads. No widget adapter is on main, so nothing reaches this today. Refusing it instead
  would be one filter in `resolveLead` and would break KINB13. Recorded in `docs/DECISIONS.md`.
- `ResolvedLead.others` entries also have `source`: without it the ingest cannot tell
  `unverified_channel_key` from `conversation_key`.
- Each other lead is answered once, with its strongest shared key, and at most 20 are answered (many
  visitors can type one address). A pair that shares a verified and a weaker key gets the stronger row.
- `VERIFIED_KEY_KINDS` is defined in `leads-resolve.ts` and exported from `leads/match.ts`, to avoid an
  import cycle. `lockAll` moved from `ingest.ts` to `leads-resolve.ts`, so both writers of keys share it.

## For TINB4S04 and TINB4S07b

- `finish` in `ingest.ts` receives `verifiedSuggestionIds` and writes them to its audit as
  `mergeSuggestionIds`; queue the merge there. A run cut off after step 2 loses these ids on its retry
  (the message is assigned already), so the planned sweep of open rows older than 5 minutes is what
  picks those up.
- `suggestMerge` returns null when the row exists already, also when a member dismissed it.
- Call `recordConversationKeys` first in its change: it takes the key locks the ingest takes. It returns
  `{ stored, suggestionIds }` and writes nothing when the identity is no longer of the given lead.

## Reuse

- `resolveLead`, its normalization and its locks are extended; there is no second resolver and nothing
  is ported. No package search: rule 14 does not apply.

FINDINGS: F-TINB4-S03-1: packages/server/test/ai-eval/builder.test.ts, "plays every step of every script, so no case passes on a part of what it shows", timed out at 5,000 ms in 1 of 2 full runs, passes alone (13 of 13)

Skipped: none.
