# Brief: a portal user cannot be locked out by a stranger's starts

Written 24 December 2026 by track T20C, made exact on 25 December. **Chain F builds it** (order 576 of the
board), as a step of its sign-in repairs and only on a tree that holds pull request 138: the count it
changes is T20C's. Not built, not planned in detail. It repairs T20C-F10 (chain F's C-3). A change to
sign-in: an independent review that did not see the work, on Fable at high (`docs/REQUIREMENTS.md`
section 12, `autobuild/COORDINATION.md` section 13), before the merge.

## Where the code is

- `packages/server/src/portal/signin.ts`: `startSignIn`; `findCandidate` and `issue` (they judge both
  limits), `COUNTS` (the code rows of the last 60 minutes), `ISSUED` (the `portal.signin.code_issued`
  events of the same time), `underLimits`, `commitCode` (every refusal becomes null, so the answer is the
  made-up challenge).
- `packages/server/src/procedures/portal-users.ts`: `endAccess` deletes a user's sessions and code rows when
  the user is disabled or gets another address; `portalUsers.update` and its lock order (role assignments,
  then the user's row; the lock of the tenant's portal users is `portalUsers.invite`'s alone). The reset belongs here.

## What T20CS03 closed on purpose, and must stay closed

Before it a member could disable and enable a portal user, give them another address and back, or switch
the portal off and on, and each time the code rows went and with them the count: five more mails to an
address, without end. That is why `ISSUED` counts the events, which nothing deletes. A repair must not go
back to counting rows only. The reset is the one deliberate exception, audited and itself limited.

## The fault

`startSignIn` counts five codes an hour per portal user, whoever asks. Five starts by a stranger use them
up: the mailed codes fit only the stranger's challenges, and the person's own start answers
`200 { challengeId }` with no code and no mail. Since T20CS03 the count also reads the
`portal.signin.code_issued` events, so disabling and enabling the user no longer frees the person.

## What it stops, and what it does not

The limit per network stops **one** network, not many: a stranger with several addresses still uses up the
five. That is why (a) exists. Neither part may weaken what T20CS03 closed: a member must not be able to
make the platform mail an address without limit.

## (a) A deliberate way to free one portal user

- A procedure beside the others of `portalUsers` (proposed name `portalUsers.resetSignIn`): feature key and
  permission `manageMembers` as `portalUsers.update` has, input the id, one `commitChange` with its own
  audit action. Planner: check how staff reach it today; default, a staff member uses it in a support
  session like the other member procedures, with no second procedure in `server-admin`.
- It deletes the user's code rows (the stranger's challenges end with them) and writes an event of its own;
  the count per user (`COUNTS`, `ISSUED` in `signin.ts`) then starts at the latest such event of the last
  60 minutes. Read under the user's row lock the start already takes, so a start and a reset cannot pass
  each other. This needs no migration; if the planner finds the event unreliable for it, an additive column
  on `tenant.portal_users` with a number of part 20.
- Itself limited: at most 3 an hour per portal user, counted from the same events, so one address gets at
  most 20 codes an hour. The tenant's 200 an hour are **not** reset. Sessions are not ended.
- The answer of the start does not change for anybody.

## (b) A limit per network, before the count per user

- The address comes from `clientIp()` (`packages/server/src/middleware/client-ip.ts`), which reads the
  entry the trusted proxies wrote. Never the leftmost entry, never the header itself (C-1). An IPv6
  address counts by its /64. Only a keyed hash is stored, no address in a row or a log.
- Two counts of 60 minutes: per network and normalised address, 3; per network and tenant, 30. (Defaults
  of this brief: an office behind one address keeps working, and one network leaves a person two codes.)
- The count runs for **every** address in the same way, known or not, before the user is looked up, and
  above it the answer is the made-up `{ challengeId }` after the floor: status, body, headers and time say
  nothing (tenancy 7.4). The new write must not make a known address slower than an unknown one.
- The store is shared by all processes (not `limits/rate.ts`, which is per process). First candidate: the
  counter behind `packages/server/src/auth/rate-limit.ts`, `platform_api.auth_counter_hit(key, seconds)`:
  one upsert per hit in `auth.verification`, atomic across processes. Read in the migrations on 25 December:
  it may be called by `erp_client` and `erp_admin` (0100). To check first: that the hosted portal project
  runs as `erp_client`; how the portal reaches the helper, because the rule `portal-no-member-path`
  of `.dependency-cruiser.cjs` forbids `packages/server/src/portal/` to import `auth/` (move `countRequest` to
  a neutral place, or call the function directly; the rule stays); a key
  prefix of its own (for example `portal-start|`), so that it never meets the library's
  `<client address>|<path>`; and that the sweep of ended rows (`packages/server/src/auth/adapter-functions.ts`,
  `auth_verification_delete_expired(null)`) takes these rows too. If it does not fit, an additive table of part 20.
- Without a usable client address in production: count under one shared key per tenant with the limit of
  the network count and report it once; do not leave it uncounted. In tests and local runs: uncounted.
- The verify is not limited by network here; a code has five tries already.

## Tests that must stay green, unchanged

- `packages/server/test/portal/signin.test.ts`: "start: known, unknown, disabled and throttled answer
  alike...", "start: the sixth code of a user in an hour is refused, with the same answer", "start: the
  tenant's 201st code in an hour is refused", "with every database place taken...", and `T20C attack` 7, 8, 9,
  10, 11 and 23.
- `packages/server/test/portal/quota.test.ts`: `T20C attack 22` (disabling and enabling, or a new address and
  back, gives no sixth code). It must hold after a reset too: the reset gives five, and no way around it more.
- `packages/server/test/portal/tenant-moving.test.ts`, `service-unavailable.test.ts`, `rate.test.ts`, and the
  portal cases of `packages/server/test/isolation/portal.test.ts`.

## Tests it must bring

- The run of T20C-F10 as a test: five starts of one network, then the person from another network gets a
  mail. Red on today's code.
- Many networks still use up the five (said in the test's name), and the reset frees the person at once.
- The reset: refused without the permission, for another tenant's user (NOT_FOUND) and at the fourth time
  in an hour; audited; the stranger's code no longer works; a disable and enable after it gives nothing more.
- Known, unknown, disabled and NUL addresses get equal answers under and over both network limits, also at
  the tenant's database cap and in a move (`TENANT_MOVING`).
- One and two entries in `x-forwarded-for`, a forged leftmost entry, IPv6 of one /64, no header.
- Two processes share the count; concurrent starts never pass it.
- Isolation: a case for the new procedure in K1, its permission in K2.

## Documents and what waits

`docs/THREAT_MODEL.md` (the open row of T20C-F10 gets its control), `docs/ARCHITECTURE.md`,
`docs/RUNBOOK.md` (how to free a person), the finding closed. No screen: the button for the reset goes to
`autobuild/UI_DEFERRED.md`. C-1 itself (the member sign-in) is not part of this step.
