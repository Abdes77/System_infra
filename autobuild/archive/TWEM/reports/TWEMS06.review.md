# TWEMS06: review

Two problems found, both brought in by this step's own repairs, both repaired with a test. Nothing of critical or high severity.

## Found and changed

1. **Medium, repaired: the repair of TWEM-06-2 doubled the calls of a page whose sessions end again and again.** The first list of a new session goes out without a pause, and a good list also resets the wait of the session check. A session that works for one list and then dies (a key turned repeatedly, a server that forgets sessions) so cost 2,402 calls an hour and 40 a minute; before this step it was 1,202 and 21. `attack-flood:` allows no more than a healthy page, and its tests only had failures that never stop. The server's 10 new sessions an hour per address bound the hour, not the minute.
   - Repair in `packages/inbox-widget-client/src/client.ts` (`check`, `recover`, `endList`): after a check that made a new session, the next recovery waits 6 s before its session call, once. Now about 1,204 an hour and 23 in the worst minute. The immediate first list, and with it the repair of TWEM-06-2, stays.
   - Tests: `attack-flood: sessions that end again and again after they worked ...` (1, 2 and 3 lists, `401` readable and not) and `attack-flood: a list under way when a check has to wait ...`.
2. **Low, repaired: a `start` that failed on something the page did ended a conversation it had not begun.** A start form whose property throws, given while the chat was live, stopped the run without telling the listeners: they still showed `live`, and every send was `not_started`. Before this step only that call failed. `start` now ends only the run it began itself. Test: `start-input: a start form that throws ...` in `packages/inbox-widget-client/test/client.test.ts`.

Both have a line `TWEMS06 (review)` in `docs/DECISIONS.md`; the first changes rule 5 of TWEMS03.

## Seen, not changed

- **A readable `401` on every second list, with the session alive,** costs 1,802 calls an hour. It was so before this step. The real server's `401` has no CORS headers, so a page on another site never reads one.
- **A send still under way when another tab has begun a new session, with nothing listed here yet:** by reading, its late answer can leave the visitor's own message below the new conversation. TWEM-06-5 covers the neighbouring cases, not this one. Only the visitor's own words, in their own browser; not tested.

## Checked

- **The nine attacks bite.** I planted nine faults one at a time, eight in `client.ts` and one in `transport.ts` (redirects followed, no cap on pages, a long cursor kept, no immediate first list, a check for a session that never worked, a `429` not waited out, and the three parts of my own repairs). Each turned at least one test red. The files are back as they were. I planted none in the script; its watch on the built-ins is shown to see a change by its own test.
- **`Early revocation:` kept, low: agreed.** Only a member with `customize` causes it, nothing leaks, the words stay on the page, the calls stay about one a minute. The only call that tells a dead session from being offline makes a second new session, which the brief forbids. F-TWEM-1 says the same in the register, its lock, `docs/HUMAN_TODO.md` item 11.5 and `docs/BUILD_REPORT.md`.
- **The other changes under `src`:** the page cap, the cursor limit, the `local:` ids, `answered` and `decide`, the 6 s for a `429`. Right as built, apart from the case above. `tools/build/widget.mjs` did not change.
- **Rule 15:** a search of `packages`, `apps`, `tools` and `e2e` for the two routes and the package's name finds no second client.
- **Scope:** owned files only; no server source, frozen contract file or contract case changed; no copied code. The builder changed no existing test, only added a field to the helper `client-world.ts`.
- **The builder's full run:** the record in `.tmp/twem/TWEMS06.json` says exit 0, 1,562 files, 58,593 tests. It has no `outside red` line.

## Commands run

After my changes, all exit 0:

- `node autobuild/steps/twem-checks.mjs code TWEMS06` (459 tests in 11 files) and `report TWEMS06`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `node tools/checks/findings.mjs --schema` and `--report`, `node tools/checks/egress-only.mjs`
- `pnpm build:widget` (5,638 bytes gzipped of 15,360)

No full `pnpm verify`, as `TWEM-verify.md` tells reviewers: the builder's full run is from before my two repairs. I used `git checkout` on one file, `packages/inbox-widget-client/src/transport.ts`, to take back my own planted fault.
