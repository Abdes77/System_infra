# TINB4S03: review

Verify: exit 0 in 1684 s

Two problems found and fixed. The full `pnpm verify` ran to its end after the last change to code,
tests and documents: 57724 tests passed, 48 skipped (as before the review), typecheck, lint and check
ok. In it `inbox/leads/match.test.ts` passed 21 of 21 in 7.7 s (limit 20 s); unchanged and passing:
`leads-resolve` 8, `ingest` 16, `leads-unread` 2, `leads-kpi` 2 (short form), `isolation/inbox` 23,
`isolation/jobs` 52. `pnpm check:no-crm-code` ok.

## Found and fixed

1. **High, security: a key a website visitor only typed attached the person who proves it later**
   (`packages/server/src/inbox/leads-resolve.ts`, `resolveLead`). Every key with `source = 'channel'`
   named a lead, a typed one too. A visitor who typed someone's number first would have received that
   person's WhatsApp messages on a lead of the visitor's choice, also one that belongs to a third
   person. No widget adapter is on main, so nothing reached this yet.
   Now, for a key its own channel verifies, an identity joins only a lead that has the key verified
   too (`LeadHolder.joins`). Otherwise the person gets a new lead and the pair an
   `unverified_channel_key` suggestion.
   - This is TINB2's decision F-1, which `TINB4-common.md` ("TINB2 lands first", 4) says wins, and
     the brief's reviewer note asks for it.
   - Kept as it was: a new visitor joins the lead whose key they typed (the same section, 1). That
     answers the builder's open question on widget keys.
   - Kept as it was: a key of a removed channel still names its lead. Its kind is unknown, so it
     counts as not verified and never merges by itself.
   - Tests: "never names the lead of who proves it later" and "a key of a removed channel still names
     its lead, and is not verified".
2. **Low, correctness: a conversation key lost its lead for good** (`leads/match.ts`,
   `recordConversationKeys`). When a member deletes a lead, the ingest clears `lead_id` on its keys.
   Found again for the identity's new lead, the key stayed without a lead (`do nothing`), so nobody
   who proved it later got a suggestion. It now gets the new lead; its `source` is never changed.
   Test: "gets the new lead of its identity when it is found again after the lead was deleted".

With both fixes taken out, the first test of 1 and the test of 2 fail. Two lines in
`docs/DECISIONS.md`.

## Checked, no change needed

- `shared_channel_key` needs a key kind verified by this channel and by the other side's, and a
  channel key there; conversation, widget and removed-channel keys cannot give it.
- Every reader and writer of `inbox_identity_keys` in `packages/server/src`: the list in the step's
  report is complete, and `ensureLead` reads channel keys only.
- Locks: the ingest locks the same normalized keys that `resolveLead` reads and writes;
  `recordConversationKeys` takes the same locks before it reads, then holds the identity's row.
- Tenants: every statement names `tx.tenantId`, the joins included.
- No key value in a suggestion, an audit row or an event.
- Replay: one row per pair and reason (unique index, ordered pair). An id lost by a run cut off after
  step 2 is left to TINB4S04's sweeper, as its brief plans.
- No duplicate of main's code, nothing copied, no frozen contract file changed.

## For later steps

- Closing merge with TINB2: both branches change `resolveLead`. Keep TINB2's `channel_kind` in place
  of the "removed channel" case here, and its order for a visitor (a proven lead before a typed one),
  which this branch does not have.
- TINB4S04: a pair a member dismissed for a weaker reason can still get a `shared_channel_key` row
  later, which merges by itself. The brief asks for one row per pair and reason, so it was left;
  S04 should decide whether an earlier dismissal stops the automatic merge.
