# TIMPVAS02 · review

One test proved less than its name said; it is repaired. The connector itself (`airtable.ts`) is unchanged.
Two faults outside the step were seen in a run, both in files closed to it (O1, O2 below).

The full `pnpm verify` was not run here, as ordered. `airtable-connector.test.ts` is in the gate's hash and changed,
so `.tmp/va-verify-TIMPVAS02.sha` has to be written anew before the next full run.

## Found and changed

| # | Severity | Problem | Change |
| --- | --- | --- | --- |
| 1 | low (test) | `sign-in`, "refreshes at the same address with Basic, and reads with the new token" did not prove its second half. The fake of the sign-in keeps the access token of before alive, so a read with the old one passed as well; the comment "The vendor ends the pair it was given" was true of the refresh token only. | The test compares the `authorization` header of both reads with the new token, and the comment says why. With a gate that sends the old token: the test as built passes, the new one fails. |

No frozen contract file was changed, by the step or by me.

## For the orchestrator: closed files, not changed

- **O1 · medium · one page through `airtable_signin` holds the server's one thread for seconds.**
  `connectors/call.ts` 662 cleans an output with `cleanJson(answer, clean)`, which builds its search anew for every
  text and member name. For a signed-in connection there is always something to clean (the refresh token), and this
  is the first one whose output is whole pages. Measured once, from the vendor's answer to the end of
  `callConnector`, 100 records a page, with the short tokens of the fake:

  | Cells a record | Answer | `airtable_signin` | `airtable` |
  | --- | --- | --- | --- |
  | 50 | 0.13 MB | 158 ms | 8 ms |
  | 500 | 1.25 MB | 1,412 ms | 59 ms |
  | 1,500 | 3.75 MB | 4,618 ms | 178 ms |

  What I would change: `cleanData(answer, clean)` in that line; it exists in the same file for this reason. Not tried.
- **O2 · medium · a sound connection is reported as `signed_out` when its token is refreshed during a call.**
  Airtable ends the previous access token at a refresh, and the job `connections.oauth.refresh` refreshes a token of
  60 minutes at every tick of 30 minutes. Seen in a probe that refreshed between the reading of the token and the
  request, and ended the old token as Airtable's page says: `callConnector` answers `http_401`, the runner
  `signed_out`; the next call works. `signed_out` ends a read, so an import can stop without anybody's doing.
  What I would change: after a 401 of an OAuth connector, `call.ts` reads the connection again and tries once more
  if the token has changed since. Belongs to row H11 of TIMPVAS04a ("a token that dies in the middle of a read");
  `oauth-fake.ts` does not end the old access token, so a test there has to do it itself.

## The earlier reading (`fable-reading-s02.md`)

I opened it in the same call as some of the last code I read (the end of `flow.ts`, the dialects, design section 4).
By then I had read the connector, its test and the call path, but had run nothing. So it was not strictly after my
own reading. O1 and O2 are its points B3 and B1: I had noted the first myself, the second I have from there.

- **A1** (token written back in `\u` escapes): not a fault against this brief. It is known limit 2 of the sources in
  docs/THREAT_MODEL.md, for every connector, with `call.ts` as the place to close it, and pinned for Pipedrive in
  `harden.test.ts`. The test here covers the forms the gate cleans. The remedy named there (`cleanSecrets`) would
  bring O1 to the token entry too.
- **A2** (a pasted token that can write): the test it proposes cannot work as written; by the facts of TIMPVAS01
  `whoami` names scopes for a sign-in only.
- **A3** (the test of a connection passes on any 2xx): confirmed in a run, with a page of HTML and with `{}`:
  `ok: true, status: 200`. The brief fixes `readAnswer` for `current_user`, and Pipedrive does the same. For TIMPVAS04a.
- **A4** (the account's id has no pattern or length): right by reading. For TIMPVAS04a.
- **A5, A6, B2, B4, B5**: not tried. B5 is the known gap the brief asks to pin, and it is pinned.

## What I tried to break

- **Another host, a path out of an id**: one place builds the address, from constants, two anchored patterns and
  `URLSearchParams`; redirects are not followed.
- **A write**: every operation is a GET without a body.
- **A scope too many**: exactly the two that read, no extra parameters, no entry in `dialects.ts`.
- **Every caller, by reading**: runner, workflow step, data sources and scheduled imports (both refuse an operation
  without `rows`), `connections.test`, the refresh job, removal (no revoke address, nothing sent), the lists of
  connector types for customers and staff. Only the direct call with `intake.airtable_token` alone is open, as the
  brief says; the test `known gap:` holds it.
- **The brief, item by item**: keys and their place, entries, operations, refusals, head of the file against the
  facts of TIMPVAS01, labels, DECISIONS lines, `.env.example`, added lines only in the shared tests,
  `kpi.test.ts` is blob `70c6a3ad1`.
- **The builder's deviations**: all acceptable.

**25 faults planted in `airtable.ts`, one at a time, all red**, the file back to blob `802e3570b` after them:
hosts turned round; base id in any case; no upper length of a base id; table id without its start anchor; a timeout
of a minute; redirects followed; every 422 an expired cursor; every 403 `not_allowed`; `offset: null` as the end;
table ids not judged; the sign-in under the token's key; `rows` set; `raw` set; the connection's test passing below
500; tables cut at an offset; a third scope; closed bases left out; `empty` not said; an empty account id; records
that are no objects; no `readError`; records judged by their id; only the later entries of `errors` read; a size as
text; the token in the query.

## Runs, after my change

| What | Result |
| --- | --- |
| The gate's four test files | exit 0, 162 of 162 passed, none skipped |
| All of `test/intake/sources` and `test/connectors`, and the Calendly tests | 37 files, 1,589 tests, all passed |
| The gate's `tsc` line for the test file | exit 0 |
| typecheck and lint side by side | exit 0 both |
| `node tools/verify.mjs --only check` | exit 0, 81.8 s |

Before my change I also ran `tools/seed/crm-profiles.test.ts` with the four files: passed. My probe files are
removed, and no server or test of mine is running.

## Added by the track session

This review ran before the repeat of the full verify and before the step was committed, so that one run covers its change; the changes it made are in the step's build commit. After it: full verify exit 0, 97,002 tests, 0 failed (autobuild/reports/TIMPVAS02.md). No file of the gate's hash changed since.
O1 and O2 are repaired on `claude/chain-f-repairs-7`, by the chain session's word of 25 December 2026.
