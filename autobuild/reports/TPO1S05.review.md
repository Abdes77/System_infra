# Review of TPO1S05 · Three connectors and their dialects

No changes needed.

Verify: not run, `pnpm test packages/server/test/connectors packages/server/test/advertising/transport` (44 files, 2,268 tests passed)

I changed no code. The builder's log `.tmp/verify-TPO1S05.log` is there and ends with the line `Verify: exit 0, in parts` of its report, then `exit 0`. The code of the step fits the brief. One thing outside it needs a decision before the merge: another track has built a connector with the same key (first open point).

Open points: **`google_business` exists twice.** `origin/claude/final-build-tadq` (part 41, TADQ, steps S01 to S04 done, paused) has its own `packages/server/src/connectors/types/google-business.ts`: the same key, file, variables and scope, but another feature (`advertising.business_profile`), three operations, no `revokeUrl`, and another order of hosts (first `mybusinessbusinessinformation.googleapis.com`, here `mybusiness.googleapis.com`). It is in neither this branch nor `origin/main`. Whoever merges second gets a conflict in that file, and taking one side whole breaks the other track. The first host is part of the owner of the secret box, so it must be settled before the first customer signs in. The brief fixes ours, so I left it. Either one of the two gets another key, or they become one connector with one feature rule. I found no document of TPO1 that names the clash.
Open points: a `scope` that is no text, or is longer than 4,096 characters, still makes a renewal fail for good, for the new connectors too (the builder names it). It is the old rule, and the brief frees only the end of the refresh token from it.
For Fable: the clash of `google_business` with track TADQ, above.
For Fable: `oauth/refresh.ts` passing the dialect: I confirm by reading that nothing changes for the connectors of before. `google_ads`, `microsoft_ads` and the calendars have no dialect; the members of `meta_ads` and `linkedin_ads` are read only when a request is built; TikTok has no refresh token, so no renewal reaches the reader.
For Fable: until TPO1S08b, `connections.remove` on `google_business` asks Google to revoke at once, which by Google's page ends the same person's advertising and calendar too. The features are off, and S08b has the rule.
For the live check: nothing beyond the builder's lines.
Plan changes needed: a decision on the key `google_business` between TPO1 and TADQ, before either is merged into `main`. No brief of TPO1 needs a correction for this step's names.

## What I checked

As an attacker, in `flow.ts`, `refresh.ts` and `store.ts`:

- **An existing connector whose answer holds `refresh_token_expires_in`**: the member is read only with `refreshEnd`. Without it `storeTokens` writes null at a sign-in and keeps the column at a renewal; it was always null there. Nothing is logged.
- **An existing connector with a `scope` nobody asked for**: the old branch is unchanged, word for word.
- **A broken end** never refuses an answer: null at a sign-in, also over a stored end; kept at a renewal. The log line names the connector's key alone, and comes after the commit.
- **An old renewal cannot put its end over a new sign-in**: a sign-in clears the lease, and a renewal without its lease writes nothing.
- **`onlyAsked`** keeps our own words, never the vendor's text, so row and audit entry cannot hold it. The callback and the renewal both pass the dialect.
- **Connectors**: hosts and their order, client variables, scopes, `revokeUrl` and comments against the brief, design 3.1 and `docs/research/posts-sign-in.md`; the corrected row "Refresh token" there. What the owner must still be told (`business_management`, the variables) is in the brief of TPO1S21.

Tests:

- I planted two faults and restored the files. The one the builder had not planted again (scopes compared with the row, not with the connector's list) now makes 2 cases fail. Storing an end that comes without a refresh token makes 1 fail.
- The two changed tests are not weaker. The lists grew by rows, the pattern of variables is the one the brief names, and "one use", "not configured" and the encoded `config_id` still check what they checked for the earlier connectors.
- Each item of "Done when" has its case, through the client API and the real gate against the local vendor. The leak test searches every tenant table and proves that its sinks hold something.

The builder's deviations are sound. An end without a refresh token stored as null is right: it is the end of nothing we hold.

## Frozen and forbidden files

- No frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`).
- None of the paths the builder was not allowed to change differs from the commit before the step.
- Nothing was copied; `THIRD_PARTY.md` needs no row.
