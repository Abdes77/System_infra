STATUS: DONE

# TINB2S14 · Documents of track TINB2

Documents only. Added sections and lines; no code, test or tool changed.
(`autobuild/state.json` shows as modified in the working tree; this step did not touch it.)

## Done when

1. `node tools/verify.mjs --only typecheck`, `lint` and `check`: each ended `verify: ok`, exit 0 (lint: 92 warnings and 44 infos, no errors). `check` was run again after the last edit: `verify: ok in 77.1 s`, exit 0.
2. `grep -q '^## Connect a Meta channel' docs/HOWTO.md && grep -q '^## Final build, track TINB2' docs/BUILD_REPORT.md`: both succeed (`headings ok`).
3. `pnpm test packages/api-contract/test/contract.test.ts`: `Test Files 1 passed (1)`, `Tests 18 passed (18)`.
4. `grep`: `docs/ARCHITECTURE.md` names `inbox.widget.rotateKey` and `inbox.thread.human_replied`; `autobuild/UI_DEFERRED.md` names `inbox.whatsapp.templates.list`; `docs/HUMAN_TODO.md` names `inbox-meta`.
5. `node tools/checks/report.mjs --extras`: `report: ok`, exit 0. `owner-docs.mjs`: `owner-docs ok`, exit 0. `findings.mjs --report`: `findings ok`, exit 0. `pnpm check:licences`: `licences ok: 809 packages`, exit 0.
6. `git diff --numstat HEAD -- docs/...`: ARCHITECTURE 60/0, BUILD_REPORT 45/0, HOWTO 11/0, HUMAN_TODO 4/0, RUNBOOK 32/0. No removed line.

## What was added

- `docs/ARCHITECTURE.md`: section "Meta, WhatsApp and website chat channels (track TINB2)", including what the merge with `main` and the review repairs added.
- `docs/HOWTO.md`: "Connect a Meta channel", and line 8 of "Add an inbox channel".
- `docs/RUNBOOK.md`: revoked Meta token (with the F-TINB2-4 advice to remove the old channel), Meta retries and 503, widget key rotation, unverified email channel, personal data of widget sessions.
- `docs/HUMAN_TODO.md`: under 9.TINB2-2, the server variables `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` and the webhook URL, which were missing. 9.TINB2-1 was complete; 2.11 was not touched.
- `docs/BUILD_REPORT.md`: "Final build, track TINB2", and one row `kpi:ai` in the Suites table.
- `autobuild/UI_DEFERRED.md`: "Track TINB2", nine rows.
- `THIRD_PARTY.md`: unchanged. A search of the track's changed files for "ported", "adapted from" and "owner's repository" found three without a row: `inbox/routes.ts` (its header says new code), `inbox/widget/limits.ts` (the ported counters were replaced, and the merge removed its row) and `test/inbox/meta/kpi.test.ts` (uses the ported fixtures, which have rows). No row was missing.
- `findings.mjs --report --write` was not run: the findings did not change.

## Deviations

- `report.mjs --extras` failed with `no row for suite kpi:ai`: `docs/acceptance/suites.json` holds that reading and the report had no row for it (origin/main has the same gap). I added the row, taken from the reading of 22 December; the suite was not run here.
- Section 10 of `docs/ARCHITECTURE.md` was not edited: its `inbox.channels` row already covers the new kinds, and changing the line would have shown as a removed line. The row still names only `inbox.email` and `inbox.test` as kind keys early on, though its later text gives the new ones. The new section says that where it differs from the TINB section (procedure count, create input, kinds), it is the newer one.
- The Meta webhook field names and the dashboard steps in HOWTO describe Meta's side. The code does not do them and they could not be checked from this machine.
- UI_DEFERRED: the rows name procedures the code has (`inbox.leads.timeline`, `files.info`, `files.download`) rather than the spec's shorthand; step TINB2S08 is written as TINB2S08b. One row was added for the review repair (a reply by lead never picks a website chat).
- No line in `docs/DECISIONS.md`: the brief puts it out of scope.
- Full `pnpm verify` not run, as the brief says.

## For the chain session

- No mismatch between code and documents that needs a code repair was found. This step read reports and the named code; it was not a second code review.

## Code reuse

No search: this step writes documents only.

## UI deferred

The nine rows are in `autobuild/UI_DEFERRED.md`.

## Skipped

None for this step. The live Meta check remains as `docs/HUMAN_TODO.md` 9.TINB2-2 (`pnpm test:live inbox-meta`).
