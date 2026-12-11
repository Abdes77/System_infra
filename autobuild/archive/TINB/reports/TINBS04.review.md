# TINBS04 review: the checked mail socket

Independent review (I did not see the work). I formed these findings from the brief, the diff
21c15bc7..fe180d68, the gate (`check.ts`, `hosts.ts`, `request.ts`) and the installed client
sources (imapflow 2.12.2, nodemailer 10.6.1). I did not read the builder's report first.

## Problems found

1. **A hole in the `egress-only` ban outside server code (minor, security hardening; fixed).**
   In server scope, `node:module` and `getBuiltinModule(` are banned, so `createRequire` cannot
   load a mail client. In the files the network rules skip (browser packages, `apps/*/src`,
   `packages/<name>/scripts`, and the files on the allow list), the mail-client rule only read
   `import`/`export … from`/`import()`/`require(`. So `const load = createRequire(import.meta.url);
   load('nodemailer')` or `createRequire(import.meta.url)('imapflow')` in one of those files
   passed the check. The brief asks for a ban with no hole.
   Change: `tools/checks/egress-only.mjs` now refuses, in every non-test file except
   `mail-socket.ts`, any call whose argument is a mail-client name (`x('nodemailer')`,
   `f(a)('imapflow/…')`). The error reads `load of <spec> outside packages/server/src/adapters/mail-socket.ts`.
   `import(`/`require(` are skipped there because `importsOf` already reports them. No existing
   code file other than `mail-socket.ts` contains such a literal, so nothing new is flagged in the
   repository.
   Test: a new case in `tools/checks/test/egress-only/mail-clients.test.ts` covers both loader
   forms in a browser package, in `packages/server/scripts/`, and in an allow-listed file.

## Checked, no change needed

- **No lookup after the check.** Both clients get `checked.address` (an IP; `target()`
  re-checks `isIP`). imapflow 2.12.2 and nodemailer 10.6.1 skip their own DNS for an IP host
  (nodemailer `shared.resolveHostname` returns early on `net.isIP`). No proxy option is set, and
  neither library reads proxy variables. The pinned `lookup` is defence in depth only. An SMTP
  session reconnects per message to the same address. The tests count resolver calls and spy on
  `dns.lookup`.
- **TLS name check.** `servername` is the checked host name (imapflow `tlsServername()`, nodemailer
  `opts.servername`, also on STARTTLS upgrade). `rejectUnauthorized: true` is set explicitly and
  merged last. The seam can only replace `ca`; it has no switch for the name or the certificate
  check. The tests prove a wrong name, an untrusted CA and `NODE_TLS_REJECT_UNAUTHORIZED=0` all fail
  with `tls`. On 587 a server without STARTTLS fails with `tls` and gets no AUTH.
- **Seam.** `setMailSocketForTests` throws unless `APP_ENV=test`, and `activeSeam()` re-checks
  `APP_ENV` on every use, so a seam set earlier is ignored once `APP_ENV` changes. Resolver options
  (`resolve`, `allowAddresses`, `ports`) are reachable only through `createSocketResolver`, which
  `index.ts` does not export. They are exposed only by `@erp/egress/testing`, which is banned outside
  test folders. `allowAddresses` takes loopback addresses only. The port map never widens the
  policy, because the policy check runs on the requested port.
- **`resolveSocketTarget`.** I checked IP literals in every spelling (URL host parser plus `isIP`,
  including percent-encoded, full-width, short, octal and hex forms, zones, mapped and NAT64), the
  private-name suffixes of `check.ts` (a superset of the source's), the block list, own domains
  (same env list as `egressFromEnv`), every answer public, one lookup with a 10 s timeout, and
  `EgressError` codes. The `SocketPolicy` deviation (no host list required) is recorded in
  DECISIONS and is reasonable, because a tenant types the host.
- **mail-socket.ts.** IMAP is 993 only, with `secure: true`. SMTP is 465 with implicit TLS, or 587
  with `requireTLS` and `opportunisticTLS: false`. Timeouts are 10 s. Messages over 10 MiB are left
  out by size, and imapflow's `maxLiteralSize` limit protects against a server that lies about the
  size. Errors are code-only (`MailSocketError`, numeric `responseCode`). A test asserts that no
  password, user or server text appears in the error. `composeMime` has file and URL access
  turned off.
- **Brief items.** `egress-allow.json` entry with reason; fixture `imapflow-import` + `expect.txt`;
  catalog pins exact and 14 days or older (npm publish dates: imapflow 2.12.2 and nodemailer 10.6.1
  on 2026-11-20, imapkit 5.3.2 on 2026-11-15, smtp-server 3.21.7 on 2026-11-20); `pins.mjs`
  majors; `THIRD_PARTY.md` rows with commit and "owner's own code"; nothing copied from n8n or
  SPEC section 4. The test certificate and key under `packages/server/test/adapters/mail-tls/`
  are self-generated test material.
- **Wiring outside "Owns"**: `packages/egress/src/testing.ts` (`createTestSocketResolver`),
  `tools/checks/pins.mjs`, `tools/checks/test/egress-only/mail-clients.test.ts`. This is wiring the
  step needs. `attacks.test.ts`, `e2e/**` and frozen contract files are unchanged. This step
  changed no frozen contract file.
- No UI was built.

## Remaining note (not changed)

A lying server can make `fetchAfter` fail with `message_too_large` on every poll. That is for
the polling step (TINBS08) to handle, for example by skipping the UID.

## Commands run

- `pnpm test packages/egress packages/server/test/adapters/mail-socket.test.ts tools/checks/test/egress-only`: passed
- `pnpm check`: ok (egress-only, pins, licences included); `pnpm check:selftest`: 144 fixtures ok
- `node tools/checks/egress-only.mjs tools/checks/fixtures/egress-only/imapflow-import`: fails with
  `packages/server/src/inbox/mailbox.ts:1: import of imapflow`
- `pnpm verify`: `verify: ok`, exit 0, both before and after the fix

Also appended the TINBS04 row to `autobuild/FABLE_OWED.md`, as the brief's reviewer section
asks.
