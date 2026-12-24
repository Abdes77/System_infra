# TPO1S01 · The one sender: move the neutral half

## Outcome

The part of the advertising transport that any vendor needs (token, renewal, pacing, exchange, cleaning, the three answers) lives
in `packages/server/src/connectors/send/`. Advertising imports it from there and sends byte for byte what it sent before; posting
can later send without importing anything of advertising.

## Read

- autobuild/SPEC.md: Q58.101 and "Rules that hold for every step"
- packages/server/src/advertising/transport/: `index.ts`, `connected.ts`, `page.ts`, `pacing.ts`, `request.ts`, `secrets.ts`, `fake.ts`, `platforms.ts` in full; `managed.ts`, `discovery.ts`, `reduces.ts` for what they take from these
- packages/server/test/advertising/transport/support.ts, requests.ts, importers.test.ts, leak.test.ts (what is pinned)

## Owns

- packages/server/src/connectors/send/** (new); packages/server/src/advertising/transport/** (imports, thin re-exports, the arguments below)
- packages/server/test/connectors/send/** (new); the import rules named below

## Do not change

- Every existing test of advertising and of the connectors: they pass unedited and import `connected`, `fake`, `pacing`, `request`,
  `secrets`, `page`, `platforms`, `wire-types` by their old paths, so those files stay and re-export.
- `connectors/oauth/**`, `connectors/registry.ts`, `connectors/index.ts` (it does not export the sender), migrations, `packages/egress`.

## What is true now

The spec says these functions know nothing of advertising but the type of the platform. That is only partly so. Each of these looks
something up by platform today and **gets it as an argument** instead:

| What | Where today |
| --- | --- |
| the connector a token must belong to | `readToken` in `connected.ts` (`ADS_PLATFORMS[..].connector`) |
| app secret and client | `appSecretOf` in `connected.ts`; `secrets.ts` (from the connection's connector, not from the vendor) |
| the features of the renewal | `refresh` reads the tenant's runtime itself. It becomes a **function asked at the renewal**: a list taken earlier would change advertising. TPO2 later passes another one |
| whether a call may leave | `closedFor` (features, availability, `reduces`) stays with advertising and is given as a function |
| the fake; the names of allowed secrets; LinkedIn's upload path; Meta's object window (`changedObject`); the fixed texts and log keys `ads.…`, `advertising transport: …` | `fake.ts`, `secrets.ts`, `request.ts`, `pacing.ts`, `connected.ts` |

`Call.platform` becomes `vendor`, a key of a closed table in code (rates); an unknown one is a `TypeError` before anything is claimed.
**The seal** (`registerPlatformStop`) moves into the neutral half, keyed by vendor: it means a leaked credential of the app, so it holds
**every** sender of that vendor, posting too (DECISIONS line). It is asked twice, as today: at the start and right before the
request leaves, also before the repeat. State of a module (`runtime`, `stopped`, the fake's seam, the pace scope) exists once: old paths
re-export, they never copy.

**Who may import it.** `sendThrough` and `exchange` check no account, host or feature; the caller does. So
`connectors/send/**` may be imported only by `advertising/transport/**` and (from TPO1S07) `posts/transport.ts` and `posts/uploads.ts`;
it imports nothing of `advertising/` or `posts/`. Write the scan as `importers.test.ts` does, with the same kinds of plants: a workflow step,
a procedure, `posts/channels/store.ts`, a namespace import, `export *`, a dynamic import.

**The recording comes first.** Before moving a line, write `packages/server/test/connectors/send/moved.test.ts` from today's code:
every sample of `requests.ts` through `sendWire`, `sendWireAsPage`, `sendDiscovery`, `sendManager`, recorded at the local gate (method, address,
headers in order, body bytes, names of secrets, policy), with the answer, the rows of `ads_pace`, `ads_holds`, `ads_alarms` and the log
lines. Fault rows too: 401 with renewal, 429, timeout, each `EgressErrorCode`, a seal set between the first try and the repeat. Commit nothing;
the report names the commit it was made at and the command that makes it again.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. The gate does not run `pnpm verify` (20 to 35 minutes on 4 CPUs, over its limit of 1,000 s; `autobuild/CHAIN_C.md`, difference 8).
  You run it once, in full, when your work is complete, with the machine to itself, as a background command with a timeout of 3,600,000 ms:
  `mkdir -p .tmp; pnpm verify > .tmp/verify-TPO1S01.log 2>&1; echo "exit $?" >> .tmp/verify-TPO1S01.log`. Wait with foreground commands of under ten minutes until the last line
  starts with `exit`. Only when it is `exit 0`, write the line `Verify: exit 0`, alone on its line, into `autobuild/reports/TPO1S01.md`.
- While you work, independent slow suites may run side by side when they share neither the database nor what they measure; the full run is alone. A test or script of
  yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, is named in the report and the full run repeated. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- Every step may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S01: <choice and why>`.

## For the reviewer

- You have not seen the work. Read the diff against this brief. Make the recording again from the commit before the step (`git worktree` in the scratch folder) and compare it yourself. Ask: can a token, an address with a token or a vendor's text now appear in an answer, log, error or row that it could not before? Is every check asked before **every** attempt?
- If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S01.review.md`: `Verify: exit 0` after a full
  run, else `Verify: not run, <the commands you ran>`. A full `pnpm verify` only when you changed `packages/egress`, `packages/db` or `packages/config`, or when the builder's log is missing and its report leaves doubt.
- List every changed frozen file by its full path, with your verdict.
- When Fable stands above 70 % of its use, this review runs on Opus at high and `autobuild/FABLE_OWED.md` gets a line with the step and its commits.

## Done when

- the recording made before the move and the code after it do not differ (`toStrictEqual`)
- advertising's and the connectors' suites pass unedited
- both paths of `setPaceScopeForTests` and `registerPlatformStop` are the same function, and a scope set by the old path holds for a slot taken by the new one
- the scan finds every plant and nothing in the real tree
- features given by a caller reach the renewal: a caller whose list differs from the tenant's

## Out of scope

- 5801 and new rates (TPO1S02); anything under `packages/server/src/posts/` (TPO1S07); any change of behaviour.
- Side by side: TPO1S03 and TPO1S14 touch none of these files.
