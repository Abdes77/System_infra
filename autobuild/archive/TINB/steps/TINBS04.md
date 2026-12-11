# TINBS04 · The checked mail socket

## Outcome

IMAP and SMTP leave the platform only through the gate's rules, applied to sockets (design D6).

- `packages/egress/src/socket.ts`, exported from `packages/egress/src/index.ts`:
  `resolveSocketTarget(host, port, policy)` → `{ host, address, port }`: the gate's own checks
  (`check.ts`, `ranges.ts`, `hosts.ts`: no IP literal in any spelling, no private name, the
  platform's own hosts refused, the blocked hosts, every resolved address public, the port in the
  policy's ports), resolving once and returning the one address to connect to; every refusal is an
  `EgressError` with its code. Port what the gate lacks from the source's
  `packages/channels/email/src/net/address.ts` and `net/resolve.ts`, onto the gate's functions (no
  second address table). Resolution goes through the gate's resolver so `@erp/egress/testing` can
  answer for tests, as for HTTPS.
- `packages/server/src/adapters/mail-socket.ts`: the only file that imports `imapflow` and
  `nodemailer`. `openImap(server, credentials)`, `openSmtp(server, credentials)`, `checkImap`,
  `checkSmtp` (ported from the source's `providers/imap.ts`): IMAP 993 with TLS only; SMTP 465
  with TLS or 587 with STARTTLS required; connects to the checked address with the host name as
  TLS server name and the certificate checked against it; connect, greeting and command timeouts
  of 10 seconds; a message over 10 MiB is not downloaded; errors carry a code, never a password or
  server text with customer data. It also exports `composeMime(options)` → raw message bytes, a thin
  wrapper over `nodemailer/lib/mail-composer` (the source's `mime/build.ts` imports that module,
  which the ban below covers with its subpaths): TINBS05's `mime/build.ts` imports the wrapper. Under `APP_ENV=test` only, `setMailSocketForTests({ resolve,
  allowAddresses, ca })` lets tests reach the local fake servers (refused otherwise).
- `tools/checks/egress-only.mjs`: `imapflow` and `nodemailer` (and their subpaths) join the banned packages; a new
  self-test fixture folder `tools/checks/fixtures/egress-only/imapflow-import/` (with
  `expect.txt`) proves it; `tools/checks/egress-allow.json` gets the entry for `mail-socket.ts`
  with its reason (tenant-typed mail host, checked by `resolveSocketTarget`, connection pinned to
  the checked address).
- `pnpm-workspace.yaml` catalog: `imapflow`, `nodemailer` (runtime, `packages/server`), `imapkit`,
  `smtp-server` (development, `packages/server`), each at an exact version at least 14 days old
  (the source pins `imapflow ^2.11.0`, `nodemailer ^10.5.0`, `imapkit ^5.3.1`, `smtp-server
  ^3.21.4`; `nodemailer` 10.6.6 is too new: take an older 10.x), with `@types/*` only if the
  package has no types. `pnpm install` updates `pnpm-lock.yaml`.

Builder rule 15 applies to the ported parts (see TINBS03's paragraph: clone at
`/home/user/abdes77/customer-support`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`,
`THIRD_PARTY.md` row per copied file, licence "owner's own code"). Builder rule 14 applies to the
protocol clients: use the installed packages named above (licences MIT / MIT-0), nothing copied
from n8n or the projects of `docs/SPEC.md` section 4; `pnpm check:licences` must pass.

## Read

- `docs/design/part-36.md` D6; `autobuild/SPEC.md` QINB.7; `autobuild/designs/tinb.md` "Dependencies and licences"
- `packages/egress/src/index.ts`, `check.ts`, `ranges.ts` (exports), `testing.ts` (first 60 lines), `request.ts` (how it resolves and pins)
- Source: `packages/channels/email/src/net/address.ts`, `net/resolve.ts`, `providers/imap.ts`, and the `net` cases of `core.test.ts`
- `tools/checks/egress-only.mjs` (lines 1–40, 230–320), `tools/checks/fixtures/egress-only/undici-import/`

## Owns

- `packages/egress/src/socket.ts`, `packages/egress/src/index.ts` (export), `packages/egress/test/socket.test.ts`
- `packages/server/src/adapters/mail-socket.ts`, `packages/server/test/adapters/mail-socket.test.ts`
- `tools/checks/egress-only.mjs`, `tools/checks/egress-allow.json`, `tools/checks/fixtures/egress-only/imapflow-import/**`
- `pnpm-workspace.yaml`, `packages/server/package.json`, `pnpm-lock.yaml`, `THIRD_PARTY.md` (rows)

## Do not change

- Every frozen file; `packages/egress/test/attacks.test.ts` (the gate's attack suite must keep
  passing unchanged); `e2e/**`.

## Interfaces

- Provides `resolveSocketTarget` and the four mail-socket functions to TINBS06 (mailbox ports)
  and TINBS11 (`inbox.channels.test`); `composeMime` to TINBS05.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/egress packages/server/test/adapters/mail-socket.test.ts` passes: IP
  literals in every spelling, private names, own hosts, a name with one private address among
  public ones, a disallowed port are refused before any connection; the socket test proves the
  connection goes to the checked address even when a second lookup would answer otherwise; the
  seam is refused outside `APP_ENV=test`
- `pnpm check` passes, including `egress-only`, `pins`, `licences`; `pnpm check:selftest` passes
- `node tools/checks/egress-only.mjs tools/checks/fixtures/egress-only/imapflow-import` fails with the text of its `expect.txt`

## Out of scope

- The mailbox ports and fake servers (TINBS06); polling (TINBS08).

## For the reviewer (independent: you did not see the work)

This is the outgoing-call gate for sockets (a forged mail host could reach the database or a
metadata service). Check: no lookup after the check (the client libraries get an address, not
the name), TLS name checking cannot be switched off outside the test seam, the seam is
unreachable in production, the ban in `egress-only` has no hole (dynamic import, re-export,
`require`). Do not read `autobuild/reports/TINBS04.md` before you have formed your own findings. Then
append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TINB | TINBS04 | independent review of resolveSocketTarget and mail-socket.ts (outgoing-call gate) done on Opus at high; Fable second look owed | autobuild/archive/TINB/FABLE_OWED.md |`.
