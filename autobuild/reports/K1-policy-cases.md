# K1 self-test, leak `policy`: the 67 cases that no longer fail

Compared case by case on 23 December 2026: a whole run of the old self-test (tree c05883320, 1,605
failed cases, 15 files that did not run) with a whole run of the new one (tree 5041e20e7, 1,667
failed cases, every file ran). The decision is in `docs/DECISIONS.md`, "K1 self-test".

## Failed on the harness's own mistake, not on the leak (25)

`permission denied for database erp_k1_scratch`: the scratch copy did not belong to `erp_migrator`.

- `data-sources.test.ts`: F9-03 B names A's schedule or connection: nothing of A is found, changed, called or fired
- `data-sources.test.ts`: F9-04 an administrator who may not write the type cannot make a colleague's schedule write it otherwise
- `data-sources.test.ts`: F9-04 the address of its connection changed before a firing: nothing is written, paused
- `data-sources.test.ts`: F9-04 the secret of its connection changed before a firing: nothing is written, paused
- `data-sources.test.ts`: F9-04 the address of its connection changed during a firing: nothing is written, paused
- `data-sources.test.ts`: F9-04 the secret of its connection changed during a firing: nothing is written, paused
- `data-sources.test.ts`: F9-04 a role that lost create writes nothing, before the firing and before the import
- `data-sources.test.ts`: F9-04 an owner who was removed from the workspace pauses it
- `dispatch-role.test.ts`: T02A attack 8: the cron route of the admin API answers 401 without the secret and never takes a session
- `inbox.test.ts`: TINB attack 3: B can neither claim nor release A's route (ROUTE_TAKEN), not by the platform functions, its procedures or its reconcile run
- `inbox.test.ts`: TINB attack 6: a mail server host that resolves to a private address, a platform host or an IP literal is refused before any connection
- `inbox.test.ts`: TINB2 attack 3: Meta's handshake with a wrong verify token answers 403 and never the challenge
- `inbox.test.ts`: TINB2 attack 4: one body naming A's Page and B's number stages each entry only in its own tenant
- `inbox.test.ts`: TINB2 attack 5: an entry for a suspended tenant's account is dropped and its tenant's rows stay as they were
- `inbox.test.ts`: TINB2 attack 6: tenant B cannot create a channel on A's connection
- `inbox.test.ts`: TINB2 attack 7: B cannot take A's WhatsApp number with B's own valid token (unproven, or inbox_route_taken)
- `inbox.test.ts`: TINB2 attack 8: a widget token of tenant A is no token with B's key, nor against B's channel
- `inbox.test.ts`: TINB2 attack 9: a widget token sent from another origin is refused
- `inbox.test.ts`: TINB2 attack 10: an expired widget session is refused, by its token and by its row
- `inbox.test.ts`: TINB2 attack 11: a revoked widget session, and every session of a rotated key, is refused
- `inbox.test.ts`: TINB2 attack 12: GET /api/inbox/widget/messages never returns a message of another conversation or tenant
- `inbox.test.ts`: TINB2 attack 13: an unverified mailbox claims no route and stages nothing
- `inbox.test.ts`: TINB2 attack 14: refusals of the test hook and the widget are identical for known and unknown accounts and wait for the real floor
- `inbox.test.ts`: TINB2 attack 16: no procedure answer, audit row, outbox event or log line of the new channel kinds holds a token, page token or widget signing secret
- `inbox.test.ts`: TINB2 attack 17: a widget visitor's lead joined with other channels' conversations still lists only the session's own conversation

## Compare a tenant's rows before and after (31)

With the leak planted the comparison reads the records of every tenant, so a write of any other test
file at that moment counts as a change. Which of them fail differs from run to run.

- `access-explain.test.ts`: tenant procedure access.explain: a user of B is not found from A, like a user id of nobody
- `access-scopes.test.ts`: role variables: the policy built for the member of both tenants holds A's units and colleagues, in B only B's
- `comments.test.ts`: T07C attack 2: comments.edit and remove of another author's comment: FORBIDDEN; of a comment on a record the caller cannot read: NOT_FOUND
- `comments.test.ts`: T07C attack 3: a parentId of a comment of another record, or of tenant B: VALIDATION invalid_parent, nothing written
- `comments.test.ts`: T07C attack 5: a deleted comment with a reply is listed without body or mentions, and its row keeps neither
- `comments.test.ts`: T07C attack 7: comments.remove of another author's comment by a member with grant customize: allowed, audited with the remover and no body
- `cross-cutting.test.ts`: signin: 2. signin.policyGet, signin.policySet and signin.sessionsEnd with a session of B on A's host: 401
- `cross-cutting.test.ts`: signin: 11. a session without a second factor whose user has an authenticator: 401 on every tenant and app procedure and on /organization/accept-invitation
- `cross-cutting.test.ts`: signin: 12. an enrolment-only session: SIGNIN_REQUIRED on every tenant procedure; refused on /organization/accept-invitation
- `email.test.ts`: tenant email: B's administrator gets and changes nothing of A's domains, senders, settings, log or suppressions through every email procedure
- `email.test.ts`: tenant email: an event with a bad signature answers 401 and changes no row of A or B
- `email.test.ts`: tenant email: an event for an unknown provider id answers 204 and changes no row of A or B
- `email.test.ts`: tenant email: a message of A never goes from a sender on a domain of B (A's fallback sends it)
- `email.test.ts`: tenant email: a suppression in A (a bounce of its message) does not suppress the same address in B
- `email.test.ts`: tenant cron email-daily: the job run for A touches only A's rows and A's platform rows
- `inbox.test.ts`: TINB2 attack 1: a Meta POST without a signature answers 401 and stages nothing in any tenant
- `inbox.test.ts`: TINB2 attack 2: a Meta POST with a wrong signature (one valid for other bytes, or another secret) answers 401 and stages nothing in any tenant
- `notifications.test.ts`: T07A attack 3: people.list with ids of users of tenant A only, on B's host, returns nothing
- `notifications.test.ts`: T07A attack 6: a notification about a record the reader may not read has no label in the title and null typeId, recordId and link
- `portal.test.ts`: tenant portal: the challenge of user X never signs in user Y
- `schedule.test.ts`: TSCH attack 1: an unsigned Calendly delivery for A's route answers 401 and writes nothing in A or B
- `schedule.test.ts`: TSCH attack 2: a delivery for A's route signed with B's signing key answers 401 and writes nothing
- `schedule.test.ts`: TSCH attack 3: a delivery signed 181 s ago or 181 s ahead answers 401; one signed 170 s ago is accepted once
- `theme-public.test.ts`: theme-public: the manifest on A's host carries A's theme and nothing of B
- `theme-public.test.ts`: theme-public: branding.get on A's host carries A's theme and nothing of B
- `theme-public.test.ts`: theme-public: /api/branding/colors on A's host carries A's colours and nothing of B
- `theme-public.test.ts`: theme-public: /api/branding/colors on A's host carries A's design pack, never B's
- `theme-public.test.ts`: theme-public: the app host's /api/design/default answers the platform default
- `theme-public.test.ts`: theme-public: B's icons and logo through /api/files/:id on A's host are not found
- `theme-public.test.ts`: theme-public: an upload as A writes only A rows
- `theme-public.test.ts`: theme-public: what is no PNG, JPEG or WebP, and an icon of the wrong size, are refused

## Counted records of earlier runs (1)

The scratch copy no longer holds them. Tenant B now has an amount of its own in this case, so it
fails by construction (2,150 for 1,250), and it is pinned in `FAULT_CASES`.

- `changes.test.ts`: tenant procedure records.totals: two users of one tenant with the same read rule but different hidden fields never receive each other’s total
