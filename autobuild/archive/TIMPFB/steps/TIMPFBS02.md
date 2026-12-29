# TIMPFBS02: Attack cases first

## Outcome
`packages/server/test/isolation/kept-files.test.ts` holds the attack cases of the design, written before
the code. They fail only because the parts are not built, and are frozen for TIMPFBS03 to TIMPFBS06.

## Read
- `autobuild/SPEC.md`; `docs/design/part-40-settings.md` section 4.2 (the `kept-files` block, the paragraphs
  "`keepBytes` never replaces…" and "`fetchLink`, in this order") and cases 59 to 63 and 75 to 80 of
  section 6: these texts are the authority. `autobuild/reports/TIMPFBS01.md`.
- `packages/server/test/isolation/part-03.test.ts` (first 120 lines, 470-600), `world.ts` (500-600, 695-740,
  1180-1195, 1255-1275), `isolation-inputs/types.ts:50-75`.
- `packages/egress/src/testing.ts`; `packages/server/test/isolation/knowledge.test.ts:530-620` (a gate over a
  local server); `packages/server/test/adapters/vendor-http.test.ts:253-275` (an endless body) and
  `mail-socket.test.ts:235-250` (using `packages/egress/src/testing/cert.pem` and `key.pem`);
  `packages/server/test/connectors/leak.test.ts` (catching log output); `packages/server/test/files/support.ts`,
  `jobs-support.ts`; `packages/server/test/workflows/harden.test.ts:92-125` (pinned callers).

## Owns
- `packages/server/src/kept-files/{keep,attach,storage,fetch-link}.ts`,
  `packages/server/test/isolation/kept-files.test.ts`; added lines in `isolation/world.ts` and
  `isolation-inputs/types.ts`. Not `isolation-inputs/files.ts`.

## Interfaces
The four modules export exactly the types and signatures of design 4.2: `keep.ts` `INTAKE_FILE_KIND`,
`KeepResult`, `keepBytes`, `scanKept`, `dropKept`; `attach.ts` `releaseForAttach`, `takeBack`; `storage.ts`
`storageLeft`; `fetch-link.ts` `LinkHost`, `LinkRefusal`, `fetchLink`. Every body is only
`throw new Error('kept-files: not built (TIMPFBS03)')` (with the step that builds it), so a call rejects.
These are contract stubs the plan asks for (say so in the report, rule 5); TIMPFBS04's gate proves none is left.

## Form -> exact result
A test's own title starts with its label: `case 60: …`; several tests may share one. "0 lookups" and
"0 connections" are counted, by a resolver function and the test server.
| Label | Form | Result |
| --- | --- | --- |
| 59 | a clean `intake_file`, own and of another workspace: in `files.pending` / `files.download` / as value of an attachment field; and `files.info` of the own record | not listed / `NOT_FOUND` / `ValidationError` code `unknown_file` / not listed. Green now |
| 60 | `releaseForAttach`: another workspace, another person, `uploading`, `scanning`, `failed`, held, detached, deleted, kind `attachment` or `logo` | 0, rows unchanged |
| 61a | `scanKept` on the EICAR text | `infected`; bytes gone, `deleted_at` set |
| 61b | then `releaseForAttach` | 0, never `attachment` |
| 75 | own `scanning` or `clean`, same bytes | `ok`, 0 store writes |
| 75 | own `uploading`, `scanning` or `clean`, other bytes | `taken` |
| 75 | an `attachment` (own, held or not), `infected`, `failed`, deleted, another person's; same bytes and other bytes | `taken` |
| 75 | all of these | row and stored bytes exactly as before |
| 76 | stored bytes of another size; of equal size and another hash; missing | `failed`, never `clean`; scanner asked 0 times |
| 77a | `takeBack`: held by a record, another person, another workspace, a hand upload (`attachment`, `clean`, `created_at` at or before `scanned_at`: one equal, one earlier) | resolves; row unchanged |
| 77b | `dropKept`: a held file, another person, another workspace, an `attachment` | resolves; row unchanged, bytes stay |
| 62 | another host, one that ends in or contains the allowed one, another port, `http`, a user name, an IP number, a wrong path prefix | `not_allowed`, 0 lookups |
| 62 | an allowed name with a private, link-local, unique-local or not allowed loopback address | `not_allowed`, 0 connections |
| 62 | a name that answers an allowed address first and a private one after | first call `ok` with exactly 1 lookup; second `not_allowed`, no further connection |
| 62 | 302 to another host; to the same host | `refused`, 1 request |
| 62 | a body over `maxBytes`, with and without its length; an endless fast body | `too_large` |
| 62 | an endless body slower than `timeoutMs`; a server that never answers | `timeout` |
| 78 | `{{secret:x}}`, `/allowed/../other`, `/allowed/%2e%2e/other`, `%2f`, `%5c` or `%2e` in either case inside the path, a backslash, `/allowed//x`, white space, a control character, 4,097 characters, no address at all | `not_allowed`, 0 lookups |
| 78 | a trailing dot in the address's host | `not_allowed`, 0 lookups |
| 78 | capitals in the address's host | `ok` (the same host in the parsed form) |
| 78 | a `LinkHost` with `*` | rejects with `TypeError`, 0 lookups, message without the address |
| 79 | status 206, 302, 403 | `refused` |
| 79 | 200 with an HTML page, then `keepBytes` under `x.pdf` | `fetchLink` `ok`; `keepBytes` `file_type`, no row, no bytes |
| 80 | every refusal above, and an error thrown by the gate that is no `EgressError` | path and query in no answer, thrown error (message, cause, own properties) or log line |
| 63 | an allowed call | the server saw no header but `host`, `user-agent` and `connection` |

One test titled `importers: …`: the files under `packages/*/src` and `apps/*/{src,server}`, other than `kept-files`
itself, that import `fetchLink`, `keepBytes` and `releaseForAttach`: three lists, all empty.

**The boundary between workspaces, with a control.** In 60, 77a and 77b: the call with B's id through A's database
changes nothing of B; the same call then made in B, for B's owner, succeeds (so the refusal is the boundary's). In 75: `keepBytes` in A with B's id
leaves B's row and bytes as they were and gives A a file of its own (the key starts with `tenant_id`); in B it is `ok`, 0 writes.

## Rules of this step
- Each red test calls the part it judges before it can fail for another reason, and its failure message contains
  `kept-files: not built` (show the caught error's message in the assertion). A control comes after the call it controls.
  Shared set-up uses only code that exists, so that no test is skipped and each step can turn its own labels green.
- `scanKept` has no parameter for a scanner: replace or count `scanFile` with `vi.mock` of `src/adapters/scan.ts`, the real one behind it.
- Hosts are made-up names on `createTestEgress`. `startTestServer` cannot send an endless body: use a small
  `https` server on the certificate of `packages/egress/src/testing/`, as the patterns above do.
- **World:** `keptFileId` in `TenantIds`, in the world's ids and in `ownIds`: a clean `intake_file` of the owner no
  record holds, inserted with `asTableOwner`, bytes stored. It is no swapped K1 input: `files.pending` lists only
  kind `attachment`, so a swap would prove nothing.
- No migration, feature key, screen, browser test or frozen clause. Do not edit `files.*`
  (`procedures/files.ts`), anything in `packages/server/src/files`, `files.sweep`, the record store
  or the gate; neither create nor import `packages/intake*`, `packages/server/src/intake` or set-up
  code of part 40. No second store, scanner or fetcher. If one of these seems needed: `STATUS:
  BLOCKED` with the reason.
- No test reaches a real host. Shared documents: added lines only.
- First `pg_ctlcluster 16 main start`. One command may wait about ten minutes at most. Stop only
  processes you started.
- **No full verify in this step, for builder and reviewer alike:** do not run it, do not repair it, write no
  `Verify:` line. Red by design after this step, in `isolation/kept-files.test.ts` only: 60, 61a, 61b, 62, 63, 75, 76, 77a, 77b, 78, 79 and 80.

## Done when
- `node autobuild/steps/timpfb-checks.mjs cases red 60 61a 61b 62 63 75 76 77a 77b 78 79 80` exits 0.
- Every row of the table has a test with exactly that result.
- `node autobuild/steps/timpfb-checks.mjs neighbours` exits 0 (the isolation folder without the new file, `ai-eval`, `branding`; about 200 s).
- typecheck, lint, check (`node tools/verify.mjs --only …`) and `node autobuild/steps/timpfb-checks.mjs scope` exit 0 (shared test files only gained lines).
- The report has the lines `Rule 14:` (what was reused), `Red cases:` (label, number of tests, step that turns it green) and `World:`.

## Out of scope
Any behaviour in the four modules; unit tests of the build steps.
