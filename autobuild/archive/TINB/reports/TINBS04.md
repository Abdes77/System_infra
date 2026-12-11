STATUS: DONE

# TINBS04 · The checked mail socket

## Done when

1. `pnpm verify` exits 0
   - Ran `pnpm verify` (full, in the background, about 8 minutes): `Test Files 666 passed | 14 skipped (680)`, `Tests 25438 passed | 23 skipped`, `verify: ok`, exit 0.

2. `pnpm test packages/egress packages/server/test/adapters/mail-socket.test.ts` passes
   - Ran `pnpm test packages/egress packages/server/test/adapters/mail-socket.test.ts tools/checks/test/egress-only`: `Test Files 11 passed | 1 skipped (12)`, `Tests 451 passed | 3 skipped` (the skipped file is the existing live egress check, LIVE_EGRESS not set).
   - `packages/egress/test/socket.test.ts` (17 tests): IP literals in every spelling (dotted, trailing dot, decimal, hex, octal, short, percent-encoded, full-width digits, invalid IPv4, IPv6 with and without brackets, with a zone, IPv4-mapped, NAT64) refused `ip_literal`; private names refused `host_blocked`; own hosts `self_host`, block list `host_blocked`; disallowed ports `port`; all of these before any lookup (the counted resolver is never asked) and with no socket opened; a name with one private address among public ones `address_not_public`; no answer `dns_failed`; one lookup, first address returned; environment version (APP_DOMAIN, TENANT_DOMAIN, EGRESS_BLOCKED_HOSTS).
   - `packages/server/test/adapters/mail-socket.test.ts` (17 tests, ImapKit and smtp-server on loopback, own certificate for `mail.example.test`/`smtp.example.test`): IMAP 993 check and fetch; a message over 10 MiB is not downloaded (`source: null`); **the connection goes to the checked address even when a second lookup would answer otherwise** (the resolver answers `127.0.0.1` once and `93.184.216.34` afterwards: one lookup per session, the server sees the connection, `dns.lookup` is never called for the name, which does not exist in real DNS); the same over two SMTP sends of one session; certificate for another name or from an untrusted CA refused `tls`, also with `NODE_TLS_REJECT_UNAUTHORIZED=0`; 587 without STARTTLS refused `tls` with no AUTH reaching the server; wrong password `auth_failed` (535) with no password, user or server text in the error; ports 143/465 (IMAP) and 25/2525/993 (SMTP), IP literals and private names refused before any connection; greeting timeout after 10 s (`timeout`); **the seam is refused outside `APP_ENV=test`** (production, development, empty, other values) and is ignored if APP_ENV changes after it was set (the production gate then refuses with `self_host`, no connection); `composeMime` output.
   - Mutation spot-check: making `rejectUnauthorized` follow `NODE_TLS_REJECT_UNAUTHORIZED` fails the TLS test.

3. `pnpm check` passes, including `egress-only`, `pins`, `licences`; `pnpm check:selftest` passes
   - Ran `pnpm check`: `check ok: layout, pins, licences, imports, db-access, auth-imports, migrations, markers, no-eval, staff-jobs, logical-css, literal-text, no-crm-code, claude-md, ci-workflow, deploy-config, runbook, env-example, feature-keys, contract, pending, frozen, e2e-gate, findings, notify-only, egress-only, selftest`. The selftest in it printed `selftest: egress-only/imapflow-import fails as expected` and `selftest ok: 144 fixtures of 26 checks`.
   - `node tools/checks/egress-only.mjs` on the repository: `egress-only ok: 1521 files read, 463 server files checked for outward calls, 9 allowed in tools/checks/egress-allow.json`.

4. `node tools/checks/egress-only.mjs tools/checks/fixtures/egress-only/imapflow-import` fails with the text of its `expect.txt`
   - Output: `egress-only check failed:` / `packages/server/src/inbox/mailbox.ts:1: import of imapflow (calls go through @erp/egress)`, exit 1; `expect.txt` is `packages/server/src/inbox/mailbox.ts:1: import of imapflow`.
   - `tools/checks/test/egress-only/mail-clients.test.ts` (15 tests) covers import, subpath, re-export, `export *`, `import()`, template `import()`, `require`, `createRequire`, `getBuiltinModule`, the seam outside test folders, another allow-listed file, a browser package and client app code, and a test-named file inside `src`.

## What was built

- `packages/egress/src/socket.ts`: `resolveSocketTarget(host, port, policy)` → `{ host, address, port }` (process settings from the environment, as `egressFromEnv`), `checkSocketHost` (no network), `validateSocketPolicy`, `socketResolverFromEnv`, and `createSocketResolver` (not exported from the index; only `@erp/egress/testing` reaches it). Built on `check.ts` (`isPrivateName`), `hosts.ts`, `ranges.ts` (`isPublicAddress`); no second address table. One lookup with a 10 s limit; every answer must be an IP and public.
- `packages/egress/src/testing.ts`: `createTestSocketResolver({ resolve, allowAddresses, ports, blocked, selfDomains })` (loopback only in `allowAddresses`; `ports` maps a checked port to the local server's port and keeps the checked address).
- `packages/server/src/adapters/mail-socket.ts`: `openImap`, `checkImap`, `openSmtp` (session with `send`, `close`), `checkSmtp`, `composeMime`, `setMailSocketForTests`, `MailSocketError` (codes `auth_failed`, `tls`, `timeout`, `connect_failed`, `server_error`, `message_too_large`; `retryable`; SMTP `responseCode` number only), `MAX_MESSAGE_BYTES` (10 MiB), `MAIL_TIMEOUT_MS` (10 s). The clients get the checked address as host, the name only as `servername`, a `lookup` that can only answer the checked address, `rejectUnauthorized: true` said outright, TLS 1.2 minimum, no proxy, no logger.
- `tools/checks/egress-only.mjs`: `imapflow` and `nodemailer` (with subpaths) join the banned packages; outside `mail-socket.ts` they are refused in every non-test file (allow-listed files and browser packages too); `node:module` and `getBuiltinModule(` refused in server code; `setMailSocketForTests` refused outside test folders. Fixture `imapflow-import/` with `expect.txt`. `egress-allow.json` entry for `mail-socket.ts` with its reason.
- Catalog (exact, published at least 14 days before 10 December 2026): `imapflow` 2.12.2 (20 Nov, MIT), `nodemailer` 10.6.1 (20 Nov, MIT-0), `imapkit` 5.3.2 (15 Nov, MIT, dev), `smtp-server` 3.21.7 (20 Nov, MIT-0, dev; it depends on nodemailer 10.6.1 exactly). All four ship their own types: no `@types/*` added. `pnpm install` updated `pnpm-lock.yaml`.

## Deviations

- `setMailSocketForTests({ resolve, ca })`: `resolve` is a socket resolver from `createTestSocketResolver({ resolve, allowAddresses, ports })` of `@erp/egress/testing`, not raw `{ resolve, allowAddresses }`. A production export of `@erp/egress` that took a resolver or allowed addresses could be called by any server code; the gate keeps those options in `@erp/egress/testing`, as `setEgressForTests` takes a gate from `createTestEgress`. A `ports` map was also needed because the policy only allows 993/465/587 and the local servers listen on free ports. The seam has no way to switch off the TLS name check: the tests use their own certificate (`packages/server/test/adapters/mail-tls/`) for the test host names. Recorded in docs/DECISIONS.md.
- `resolveSocketTarget` takes a `SocketPolicy` (`ports` required, `hosts` optional) instead of an `EgressPolicy`, because a tenant types the mail host and no host list exists before the check. Recorded in docs/DECISIONS.md.
- Every IP literal is refused, public ones too (the gate's rule); the source allowed public IP literals.
- `MailServerAddress` is `{ host, port }`; TLS or STARTTLS follows from the port (993 and 465 TLS, 587 STARTTLS required), so a separate `security` field cannot weaken it. Credentials are `{ username, password }`.
- `composeMime` takes its own `ComposeMimeOptions` type (the fields the source's `mime/build.ts` passes), so no nodemailer type reaches TINBS05. File and URL access are always off.
- `egress-only` was made stricter than the brief asked (`node:module`, `getBuiltinModule`, mail clients in allow-listed and browser files, the new seam), to close the `createRequire` and allow-list holes the reviewer is asked about. No existing file used them. Recorded in docs/DECISIONS.md.
- Files outside "Owns" changed only to wire the step in: `packages/egress/src/testing.ts` (the test resolver), `tools/checks/pins.mjs` (allowed majors for the four new packages, which the pins check requires), the new `tools/checks/test/egress-only/mail-clients.test.ts`, the certificate under `packages/server/test/adapters/mail-tls/`, and the lines in `docs/DECISIONS.md`.

## Skipped

- None. No live check: the step talks to no real mail server, and none is required.

## Builder rule 14 and 15

- Rule 15: ported from the clone at `/home/user/abdes77/customer-support` (commit 5e75fe36b576617e6b0c1c77781239d5c18196c1): `net/resolve.ts` and `net/address.ts` (re-written on the gate's functions), `providers/imap.ts` (into mail-socket.ts), the MailComposer call of `mime/build.ts`, the ImapKit set-up of `testing/mail-server.ts` (into the test), and the `net` cases of `core.test.ts` (into socket.test.ts). Two rows added to THIRD_PARTY.md, licence "owner's own code".
- Rule 14: no search needed beyond the packages the brief names: `imapflow`, `nodemailer`, `imapkit`, `smtp-server` installed from the npm registry (MIT / MIT-0). Their new dependencies are MIT or ISC; `@zone-eu/mailsplit` is `(MIT OR EUPL-1.1+)`; `pnpm check:licences` passes. Nothing copied from n8n or the SPEC section 4 projects.

## UI deferred

- None: this step has no screen.
