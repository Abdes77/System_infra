# T09C merge repairs: independent review (9 December 2026)

Reviewed: `babc8cd3` (repairs after the first merge of main), `git diff 0fc08266 b89168df` without
`docs` and `autobuild` (resolution of the T01A merge), `92e2d16b` (browser specs on the workspace
domain), the merge lines at the end of `docs/DECISIONS.md`, and `CLAUDE.md` (unchanged against
main).

## Problems found and fixed

1. **A workspace could add a sending domain under `TENANT_DOMAIN`** (medium, isolation-adjacent).
   The row of `email_domain_add` in design part 9 reserves `APP_DOMAIN`, `TENANT_DOMAIN`,
   `FALLBACK_EMAIL_DOMAIN` (and `FILES_DOMAIN`). `reservedEmailDomains()` in
   `packages/server/src/email/domains.ts` read only `APP_DOMAIN` and `FALLBACK_EMAIL_DOMAIN`.
   Before T01A the workspaces lived under `APP_DOMAIN`, so this was covered. After the T01A merge
   they live under `TENANT_DOMAIN`, which in production is neither `APP_DOMAIN` nor under it. So a
   workspace could register `globex.<TENANT_DOMAIN>` or `<TENANT_DOMAIN>` itself as a sending
   domain: it held the name (DOMAIN_TAKEN for everyone else) and had the provider create it.
   Fixed: `tenantDomain()` is now reserved too. Test:
   `packages/server/test/email/domains.test.ts`, "the domains T01A added to the platform", checks
   `TENANT_DOMAIN` with capitals and a port, a name under it, and a neighbour that is not under
   it. `FILES_DOMAIN` is left out because it is no product setting yet (it is not in
   `.env.example` and the env-example check refuses it).
2. **Platform mail sent again with the same key was counted twice** (low; latent).
   On main, a second send with a key the fake inbox already held "sent nothing and counts
   nothing". In the merged platform path, `sendEmail` counted `emails_sent` after every
   `deliver`, repeats included. No platform caller passes a key today, so nothing is wrong in
   use yet. Fixed: the fake provider's `send` answers `repeated: true` for a key it already
   holds, and the platform path then skips the meter. Resend answers a repeat like the first
   call, so it is counted as it was on main. Tenant mail is unchanged: a repeat answers its row
   and is not counted. Test: `packages/server/test/adapters/email-usage.test.ts`, "a repeat of
   an idempotency key the fake inbox already sent counts nothing". In
   `tools/db/global-setup.test.ts` one assertion compared the whole result of `send` with the
   first one. It now expects `{ ...first, repeated: true }`: the same provider id plus the new
   flag, which is no weaker.
3. **The CF-8 row of `docs/THREAT_MODEL.md` was not exact** (low, documentation).
   It said every listed function is "keyed by tenant", but `email_send_find(text)` takes no
   tenant id. It is keyed by the provider's message id, and the events route uses it only after
   checking the signature; the isolation input already marks it `trusted`. The row also did not
   say that `email_tenant_info` reads any tenant's name, subdomain and mail pause. T09C's part of
   the row now says both.

A record line for all three is in `docs/DECISIONS.md`.

## Checked, no change needed

- **Isolation.** Comparing the merge with main, no isolation case, input or check was removed or
  loosened. The only additions are T09C's nine `platform_api.email_*` inputs, two planted rows in
  `world.ts`, and three fingerprinted platform tables.
- **CF-8 functions.** I read each body in 0914/0915:
  - `email_domain_set`, `email_domain_remove`, `email_domains_of` and `email_domains_due` filter
    on `tenant_id = p_tenant_id`.
  - `email_domain_add` inserts only for the tenant it is given, with a global name check by
    design.
  - `email_send_note` ignores a provider id that is already noted (`on conflict do nothing`); its
    prune removes only rows older than 30 days.
  - `email_tenant_pause` writes only the tenant it is given.
  - `email_send_find`: see item 3.
  - `client-functions.test.ts` pins all nine under CF-8, and its "CF-8 admitted" case calls
    `email_domains_of` with B's id.
- **0915.** Its body matches 0914's except that `[.]` replaces `\.`. That is the same pattern,
  and it no longer depends on `standard_conforming_strings`. The search path is still
  `pg_catalog, platform, pg_temp`, the types are qualified, and the grant is restated.
- **`email-definer.test.ts`.** Its assertions are unchanged. It now runs through
  `withTempObjects`, with each call in a savepoint; the hits counter is a sequence, which a
  savepoint rollback does not undo.
- **Who sends what.**
  - Staff-access and custom-domain notices are platform mail (the platform's own work), and keep
    `tenantId` for the meter.
  - The invitation job is tenant mail to a member, with its log row. Its key goes to the provider
    as `<tenant>:<key>` and the meter is counted once per sent row.
  - Sign-in codes, the daily and reputation alerts and the settings test mail are unchanged.
  - `union.test.ts` lists every caller.
- **Resend idempotency.**
  - A platform message without a key gets `newId()`, so no two messages share a key.
  - Tenant keys contain `<tenant uuid>:` and cannot equal a bare UUID. No platform caller passes
    a key of its own.
  - A retry of a keyless platform message can still send twice, as on main (decided for the
    outbox notices).
- **`effect`.** The five read procedures (`emailDomains.list`, `emailSenders.list`,
  `emailSettings.get`, `emailLog.list`, `emailSuppressions.check`) only read. The other nine
  write or send.
- **Browser specs.** `92e2d16b` uses `tenantHost()` and `globex.ws.localhost`, as main's specs
  do.
- **Other.** `CLAUDE.md` is unchanged. No file was copied, so `THIRD_PARTY.md` is not affected.
  No frozen contract file was changed by this review.

## Commands

- `pnpm verify`: passed on the final run (`verify: ok`, exit 0). Two earlier full runs failed:
  - The first failed on the old whole-object assertion in `tools/db/global-setup.test.ts`,
    corrected above.
  - The second failed once in `packages/db/test/queue-tables.test.ts` (`stats`: a global
    due-pointer count, 31556 against at least 31557, while other files ran at the same time).
    This review did not touch that file, and it passed alone three times.
- `npx vitest run` passed on `packages/server/test/email/domains.test.ts`,
  `packages/server/test/adapters`, `packages/server/test/email/{provider-fake,guards,provider-resend,union}.test.ts`,
  `packages/server/test/background/invitation-email.test.ts` and `tools/db/global-setup.test.ts`.
