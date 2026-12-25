# TADF2S14 · [after TADR; TADI, TADC, TINB2 if merged] Leads, results and the inbox

Brief to be corrected from TADF2S05a.

## Outcome

Leads come in once and results go out hashed and once with the real wire, and the bell of advertising and the inbox never take each other's messages, in whatever order the tracks are merged.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1513 Q41.1551 Q41.1556`
- `packages/server/test/advertising/platforms/shared/cases/{leads,results}/`; `packages/ads-wire-meta/src/lead-hook.ts`; if they exist: `packages/server/src/advertising/{leads,results}/`, `packages/server/src/routes/inbox-*.ts`

## Owns

- `PT/leads.test.ts`, `PT/results.test.ts`, `PT/inbox.test.ts`, `PT/run/*.ts`, `PT/cases-run/*.json`
- `P/*.ts`, `PT/speaker/*.ts` (repairs only)

## Settled

- What is not in `main` prints its line and passes: `leads: waits for TADI`, `results: waits for TADC`, `inbox: waits for TINB2`. The test looks for the folder, not for a switch, so it starts by itself later.
- Bodies of notifications are real in form and signed with a test secret; the four cases of Q41.1556, 3.
- **No notice of another part is lost** (TADF2S04h; the spec's sentence in Q41.1556, 1 that our app cannot take the inbox's messages away holds only for two apps): with one Page that has the fields of the inbox and of the posts under our app, switching the bell on and off leaves them; with Meta's own sample, a further page and an entry without an id nothing is written, the need `lead_subscription` stands, polling goes on every 5 minutes and leads arrive.
  A lost answer to the write: read again, never sent blindly. With TADI's lock for each Page in `main`, a second writer at the same moment waits; a `leadgen` that another part cut off is back after the daily reading, and the leads of that day came by polling.
- Results with lead ids of 15, 16 and 17 digits in one batch (TADF2S04i): they arrive digit for digit; another tenant's lead, last digit apart, stops the request.
- Nothing of TADI, TADC or TINB2 is edited, and nothing is added to `HOOKED`.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S14.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S14 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Waits for:` (the printed lines, for the closing message, or "none"), `Repairs:`
- each part runs or prints its line; with a part in `main` every shared case of it runs
- two apps, one app for both (no subscription, polling goes on, `one_app_for_both`), a subscription refused for missing rights (no alarm for the tenant); each row of the reading's table through the merged core, with the request that leaves or none
- a dataset that stands on the account already is not taken by itself; tenant B's form, lead and dataset used by tenant A
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the three test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S14` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- When results are sent and with which consent (TADC), reading and storing leads (TADI).
