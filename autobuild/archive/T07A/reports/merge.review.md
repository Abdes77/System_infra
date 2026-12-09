# Independent review of the T07A merge of main

Reviewer: an agent that did not see the merge work (CLAUDE.md; docs/REQUIREMENTS.md section 12).
Branch `claude/final-build-t07a`. Reviewed: merge commit `573ab057` and its follow-up `93322ee7`,
each changed file compared with both parents (`573ab057^1`, the track side; `573ab057^2`, main).

Verdict: **ship**, after the one fix below.

## What I checked

1. **`accessFor` (`packages/server/src/context.ts`).**
   - `withAccess` against main's `withAccess`: the body moved into `accessFor` unchanged. It
     reads both preview headers. It reads `grants` once, from the published configuration,
     before a preview can replace the access. It computes `configVersion` from the preview stack
     only when there is a preview. It falls back to `emptyAccess` and `noGrants()` for a tenant
     without a configuration. It builds the store from the policy that answers the request.
     `withAccess` returns `{ ...ctx, ...access }` with the same six fields main set, so a request
     gets exactly what main gave.
   - Jobs: `recipientAccess` (`notifications/recipient.ts`) passes neither header. So
     `previewOptions(null, …)` returns null on its first line and `previewRoles` returns null: a
     job never previews. It cannot pass roles either (`AccessForInput` has no roles; `loadAccess`
     reads the roles the member holds). The user is `member.userId` from `tenantMember` (read
     now; the exact spelling of the id is required). The actor is
     `{ userId: member.userId, staffId: null }`. So the store is built as the recipient, with no
     other user's grants. The database must be the tenant's (`db.tenantId !== tenantId` throws).
2. **`buildMe` (`procedures/me.ts`).**
   - It is async and adds `inbox` only when the feature is on. Its one other caller,
     `device.open`, awaits it.
   - `device.open`'s output schema reuses `meSchema`, which has the optional `inbox`.
   - The equality test of `device.open` and `me.get` ran only on tenants without
     `notifications.inbox`. I added a case with the feature on and an unread notification; it
     passes.
3. **Push adapter (`adapters/push.ts`).**
   - The send goes through `egress()` with `PUSH_POLICY`: hosts `PUSH_HOSTS`, `maxRedirects: 0`,
     `timeoutMs: 10000`, 64 KiB response.
   - I ran the real gate's `check` with that policy: the four push hosts pass;
     `push.apple.com` (the bare suffix), another host, port 8443 and `http:` are refused.
   - `pushAllowed` still runs at subscribe time and before every send.
   - `isPublicAddress` maps `::ffff:a.b.c.d` (any spelling) to the IPv4 inside, then asks the
     gate's `isPublicAddress`, whose ranges are a superset of the old block lists. The existing
     cases still pass: mapped loopback, mapped private in hex form, mapped link-local in long
     form, zone ids, documentation ranges.
   - The `options.fetch` branch (tests) keeps `redirect: 'manual'` and the timeout. No server
     caller passes `fetch`.
   - **Defect found**, see Fixes.
4. **Notification and digest emails (`jobs/notifications-deliver.ts`, `notifications-digest.ts`).**
   - Both send tenant mail: `tenant: { id: ctx.tenantId, audience: 'member', kind }`.
     `sendTenantMail` opens `getTenantDb(tenant.id)` itself, and the address is the recipient's
     from the sign-in store.
   - The key is the job's (deliver: one notification per job event) or
     `notifications.digest:<user>:<local date>`. The digest claim moves `last_digest_on`
     forward only, so a user and date is claimed once and the key never stands for two
     different summaries.
   - Result mapping: `suppressed` → `skipped`; `invalid` → `failed`. `held`, `limited` and
     `paused` apply to external mail only. A thrown `EmailSendError` → `failed`.
   - Usage: the tenant path counts `emails_sent` only for the row it wrote as `sent`. The
     `tenantId` field is not used on that path, so nothing is counted twice.
   - No test showed the tenant mail row or the suppression. I added cases to `deliver.test.ts`
     and `digest.test.ts`:
     - the `email_messages` row: kind `notification` or `notification.digest`, audience
       `member`, `ref` the notification, the recipient, status `sent`;
     - the tenant tag on the message;
     - a suppressed recipient: state `skipped`, no mail, no usage, row `suppressed`.
     They pass.
5. **`effect` and support sessions.**
   - The 11 T07A procedures match design part 7's tables. Read: `people.list`,
     `notifications.list`, `prefsGet`, `defaultsGet`. Change: `markRead`, `archive`,
     `prefsSet`, `defaultsSet`, `test`, `push.subscribe`, `push.unsubscribe`.
   - The read-only stage (`rpc.ts`) refuses every non-`read` procedure that is not
     `lockExempt`. The matrix test lists the four reads.
   - `push.subscribe` refuses any actor with `staffId` (a support session) with FORBIDDEN before
     anything is stored. The test now opens the support session from a redeemed support hand-off
     (main's migration 0122 rule) and its assertions are unchanged. The isolation attack 5 case
     works the same way.
6. **`listTenantMembers` (`auth/members.ts`).**
   - Every page has the condition `organizationId = tenantId`. That is the key condition the
     function-backed adapter needs, so every page reads only that organization's rows.
   - The walk is keyed on the member id, which is unique. It uses strict `gt` and sorts by the
     same comparison the `gt` filter uses (`compare` in `adapter-functions.ts`). So it is
     complete and has no duplicates, also when the member count is an exact multiple of 100.
   - Users are read in chunks of 100. The result is sorted by joining time.
   - The existing case with more than 100 members (cleanup) passes.
   - Observation, not a defect: the adapter reads all of the organization's rows for each page
     and filters in JavaScript. For n members that is about n/100 full reads, where main's
     count-then-read needed one. That matters only for very large tenants.

## Fixes

- **`FAKE_PUSH_DIR` worked in production, and the lookup seam's production test read `APP_ENV`
  only** (`packages/server/src/adapters/push.ts`).
  - `fakeDir()` ignored `APP_ENV`. With `FAKE_PUSH_DIR` set in production, every push was
    written to a file: an endpoint and a signed 12-hour VAPID token on disk. It was recorded
    `sent` but was never delivered.
  - `activeLookup()` treated only `APP_ENV=production` as production. A hosted production
    deployment with a missing or mistyped `APP_ENV` (`VERCEL_ENV=production`) would honour
    `setPushLookup` while `FAKE_PUSH_DIR` was set. `domain.ts` (F-15) refuses on either
    variable.
  - Fix: one `production()` (`APP_ENV` or `VERCEL_ENV` is `production`). `fakeDir()` returns
    `''` in production, so the fake folder, `readFakePushes` and the lookup seam are all off
    there, and a push goes through the gate.
  - Tests (`packages/server/test/notifications/push-adapter.test.ts`), each failing before the
    fix:
    - "is ignored with VERCEL_ENV=production whatever APP_ENV says";
    - "FAKE_PUSH_DIR in production: is not used with APP_ENV=production" and the same with
      `VERCEL_ENV=production`: the push reaches the stubbed gate, and no file is written.
    Before the fix: `true` instead of `false`, and no gate call with a file written.
- Documents:
  - `docs/HUMAN_TODO.md` 12.15: text added that corrects the statement. Notification and digest
    emails are tenant mail (the workspace's sender or the fallback; log row; suppression;
    usage).
  - `docs/THREAT_MODEL.md`, the push row: text added on the outgoing-call gate and the
    production-off seams.
  - `docs/DECISIONS.md`: one `- T07A merge (independent review):` line at the end.

Tests added without a defect behind them (coverage of the merge's changes):
`packages/server/test/device/open.test.ts` (inbox equality),
`packages/server/test/notifications/deliver.test.ts` and `digest.test.ts` (tenant mail,
suppression).

## Command results

| Command | Result |
| --- | --- |
| `pnpm verify` | exit 0: 572 files passed, 13 skipped; 22,097 tests passed, 22 skipped |
| `pnpm kpi:k1 --gate` | exit 0: 0 leaks, 1,012 cases; tenant tables 32 of 32, procedures 79 of 79, jobs 8 of 8 |
| `pnpm kpi:k2 --gate` | exit 0: 100%, 6,627 of 6,627 (frozen matrix 737, preview matrix 5,890) |
| `node tools/checks/frozen.mjs --reviewed` | exit 0: 52 frozen files match the manifest and are reviewed |

There were no flaky failures in these runs. No server was started.
