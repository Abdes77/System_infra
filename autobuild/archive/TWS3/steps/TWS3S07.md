# TWS3S07 · The beacon's address

## Outcome

`POST /_s/v` takes what a page tells of a visit, only from a visitor who may be tracked, and puts one row into the working table; everything else is let go without a word stored.

## Read

- autobuild/SPEC.md: "Contracts" (one event, the message), Q45.305, Q45.303 (row gone), Q45.307, "Contracts" (`standingOf`, `insertBeacon`), Q45.311, Q45.318
- packages/site/src/client/words.ts; packages/db: the signature of `insertBeacon`
- packages/server/src/sites/consent/visitors.ts; sites/door/request.ts (`isFormPost`, `isFromHost`, `readForm`; `readForm` takes its own time limit); sites/visitor.ts (`cutLanding`); middleware/route-limiter.ts (`createMemoryRateLimiter`), client-ip.ts; sites/door/sender.ts (`senderOf`); sites/routes.ts (a route as pattern)
- packages/server/test/sites/ routes.test.ts and consent/reader.test.ts (the pattern of the tests)

## Owns

- packages/server/src/sites/visits/ message.ts, route.ts (new); apps/site/server/routes/visit.ts (new) and one line in routes/index.ts; sites/index.ts (exports)
- packages/server/test/sites/visits/ message.test.ts, route.test.ts (new); packages/server/test/isolation/sites.test.ts (added cases); docs/DECISIONS.md (end)

## Interfaces

From the steps before: `insertBeacon` (S02): `at` is a `Date`; `whole` and `cut` are `{ from, ref }`, each a text or null. A zero character, half a surrogate pair or events over 4,000 bytes are a `TypeError`, an empty list and 501 rows a `RangeError`: drop such a message before the call.

1. The route: `POST`, `needs: 'live'`, feature `sites.tracking`, no `goesOn` (in `pages` it is 403 by itself), a limit of 600 a minute for an address and host (an office behind one address).
2. The order: form and origin; `standingOf`; the visitor's own 60 a minute, then the sender's /56 and /48 at this site (`BEACON.networkPerMinute`), then the site's 3,000, each counted only while the one before holds (all in this process; the address stands in memory only); the message; `insertBeacon`, which looks at the visitor's row again under its lock. Answers: 204 for everything taken and for everything let go (no visitor, a malformed event, too many), so that the answer tells nothing; 400, 403 and 413 without a body for a request that is no message of ours; 200 `{ "do": "ask" }` for the standing `ask`.
3. The standing `gone`, or 0 rows written by `insertBeacon`: 204 that ends `__Host-vs_v` and sets the refusal. A database that does not answer is never "gone": 503 without a cookie.
4. `readMessage(body, visitor)`: `eventOf` of words.ts for each `e`, at most `BEACON.events`, unknown ones dropped; `v` a UUID in lower case, `p` by `KEY_PATTERN`; `source` only with `view`, in both forms `insertBeacon` takes: `cut` by `cutLanding`, `whole` as sent (at most 2,000 characters) only when the visitor has advertising, else null (`insertBeacon` then keeps `cut`); `ref` becomes its host name alone, null for the site's own hosts. `at` is the server's clock. Nothing else of the request is read, and nothing of it is logged.
5. An announced length above 8 kB is refused (`readForm` stops at 64 kB whatever is announced, and is not changed), and the body has 5 s to arrive. A write the tenant's cap refuses is let go with 204.

## Done when

- `pnpm test packages/server/test/sites/visits packages/server/test/sites/consent packages/server/test/isolation/sites.test.ts` passes: a table of messages, good and hostile (a text in a ref, 41 events, a repeated `v`, a NUL, a second `from`, a click id without advertising, `ref` with a path and a user name); every kind of "let go" leaves 0 rows and the same 204; the 61st message in a minute and the 3,001st of a site; **a /56, and a /48, with a hundred visitors that send all they can: a visitor from elsewhere at the same site is still written**; a withdrawal between the reader's memory and the write: 0 rows and the refusal set; a cookie of another site and of another tenant with the same site id: 0 rows; the row holds no address, no host of ours, no value that was not allowed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass.

## Lines for docs/DECISIONS.md

- a page view that cannot be written (too many, the company's cap, no visitor) is let go and answered as if it were taken: a visitor's page must not wait for a figure or show an error.

## For the reviewer

You did not see the work and try to break it. Write a row without a yes. Write a text of your own into any column. Learn from answers or times whether a visitor exists. Make a beacon of one site count at another. Send as another page of the web would, with and without `Origin`.

## Out of scope

Whether version, page and section exist (S09 checks), the script (S08).

## Do not change

packages/server/src/images/**, packages/server/src/knowledge/**, packages/server/src/auth/**, packages/server/src/middleware/stage.ts, packages/server/src/sites/door/** (but what "Owns" names), tools/kpi/sites.mjs, tools/build/site-script.mjs, packages/site/**, docs/contracts/**: other tracks own them. A test that is wrong there is reported under `For the chain session:`, never worked round. TWS1 (steps S11 to S13) and TWS8 (forms) are built at the same time: into a list several tracks share goes one line, in the order of the key; everything else goes into files of our own.

## Proving it

- **Never start `pnpm verify`, as builder or as reviewer.** "Keep `pnpm verify` passing" in your instructions means: break nothing it checks. The orchestrator runs it once, after the review.
- `pg_ctlcluster 16 main start` before any database command. Made-up people and companies under `.example.test`. A new test file that changes process-wide things (environment, modules, clocks) needs the undo block (docs/HOWTO.md, "Write a test that runs beside the whole suite"). Name no vitest project: `--project node` alone leaves out most isolation files. Own experiments use the database `erp_test`, never `erp_dev`.
- Red now and then without a reason of this step (order 1278, the keeper repairs both in main): brand-pictures.test.ts with `picture_broken`, after a file that left `--expose-gc` on; one case at its 5 s limit while door-marks.test.ts holds connections. Run such a file alone and name both results. Never loosen, skip or raise a test, a check or a limit.
- Existing code first (builder rule 14): the table **Used:** of autobuild/reports/TWS3S01.md names what is there; add what you found. Everything here is this product's own; search outside only when a generic piece turns up.
- docs/DECISIONS.md: only new lines at its end, each beginning `- TWS3S07: ` (a `CONTRACT` line as the command prints it). The report has `Used:`, `Deviations:`, `Skipped:` and `For the chain session:`.
- The reviewer runs the step's tests, follows each new function to all its callers, and lists what was run and what was only read. If anything outside autobuild/ and docs/ was changed, the first line of the review report says so.

## After the review

Run once by the orchestrator after the review ended, on the final code (autobuild/SPEC.md, "Gates"): `bash autobuild/handoff/TWS3/after-review.sh TWS3S06 TWS3S07 TWS3S08`, one shared run of these steps when the last of them is reviewed (order 1214), always with the whole `pnpm verify` in place of the package tests below. **Neither builder nor reviewer runs these or writes their line `Package tests: …`**; of the tests of other packages they run what their change can reach.

  - `pnpm test packages/server packages/server-admin apps/admin apps/client apps/portal apps/site apps/worker apps/workspace tools`
