# TPO1S07b · Uploads through the door

## Outcome

A file can be uploaded to the address a network handed out for exactly this target, and to no other; such an address lets anybody upload,
so it is treated like a secret.

## Read

- docs/design/part-58.md 7.2, "An upload to an address the network returned" and "Size and time"
- packages/posts/src/wire.ts (`uploadOf`, `uploadHosts`, `bodyOf`, `Prepared.addresses`); packages/posts/src/files.ts (parts)
- packages/server/src/posts/transport.ts (TPO1S07); packages/server/src/connectors/secret-box.ts; packages/server/src/connectors/send/request.ts (`addressParts`, the check of a body)

## Owns

- packages/server/src/posts/uploads.ts; the branch for `uploadOf` in transport.ts; packages/server/test/posts/uploads.test.ts

## Do not change

- packages/posts/**; tables: TPO2 stores `prepared` (5813). Here the target is an id the caller names and a sealed box it hands in.

## What to build

- `sealAddresses(tenantId, targetId, addresses)` and `openAddresses(…)` with `sealSecrets`, owner `post_target:<target id>`; both check every address with `addressParts`:
  https, port 443, no user, no fragment, no `{{`, at most 8,192 characters, host **exactly** one of the wire's `uploadHosts` (no `*.`, none of its `hosts`), not our own or a tenant's
  domain. What fails is refused **when received**: nothing is stored.
- `sendForChannel` takes a request with `uploadOf: <key>` only with `upload: { targetId, box, bytes }`. The server, not the wire, decides that it is an upload: the address is, sign
  for sign, `addresses[key]` of the opened box, before and after the copy; method and size are bounded; no redirect is followed; no secret goes along,
  except where a fixed table of the server says so (LinkedIn, below `/dms-uploads/`, as advertising's rule has it).
- An upload names no account: it passes check 4 of TPO1S07 by this proof only. All other checks hold.
- `bodyOf`: the sender gets bytes, never `bodyOf`, `uploadOf` or `account`. The bytes come from the caller, who read them by the tenant's handle.
- `before` and `after` of a form in parts that name `access_token`, `method` or `batch` are refused: today's rule reads JSON only.
- No log line, error, report or row holds the address or its path, also not through `EgressError.call.path`.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. A full `pnpm verify` takes **20 to 35 minutes here**, not the four that `autobuild/RULES.md` names, so the gate does not run it (`autobuild/CHAIN_C.md`,
  difference 8). You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S07b.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S07b.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S07b.md`.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S07b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. Try to send bytes, or a token, to a host of your choice: through the box, the key, the copy of the request, a redirect.
- **This brief's rule for the verify command holds, not the one in `autobuild/RULES.md`** (a full run takes 20 to 35 minutes here). If you changed something, run this step's commands and the tests of the packages you
  touched, and write one line into `autobuild/reports/TPO1S07b.review.md`: `Verify: exit 0` after a full run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed
  `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- refused when received: `http:`, port 8443, `user@`, a fragment, `127.0.0.1`, `[::1]`, `169.254.169.254`, `localhost`, `x.internal`, our domain, a tenant's domain, `uploadhost.evil.example`, capitals, a trailing dot, `/a/../b`, `%2e%2e%2f`, a backslash, white space, `{{secret:oauthAccessToken}}`, 100 kB
- refused when sent: one sign more, less or in other case; the key of another file; an address of another target of A or of B; B's box in A's call; `uploadOf` with a secret or on an API host; an API request to an upload host; an emptied box
- 302 to a private address is answered, not followed
- 6,291,456 bytes pass, one more does not
- every `EgressErrorCode` with a marked `call.path`: the mark is in no error (`cause`, `showHidden`), log or report

## Out of scope

- Storing `prepared`, choosing files, making shapes (TPO2).
