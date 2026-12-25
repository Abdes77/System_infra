STATUS: DONE

# TWEMS03: The client: session, sending, polling, recovery

`createWidgetClient` (`packages/inbox-widget-client/src/client.ts`) keeps one visitor's conversation; `src/messages.ts` holds the
ordered list; both are exported, with their types, from `src/index.ts`.

## Done when

- `node autobuild/steps/twem-checks.mjs code TWEMS03`: `349 tests in 8 files`, `code TWEMS03 ok` (tests pass, every tag of the brief
  is there, no server code named, the `THIRD_PARTY.md` row is there). The tests are in `test/client.test.ts` (`start:` to `poll-429:`)
  and `test/client-recovery.test.ts` (`poll-backoff:` to `stop-start:`); each runs through `browserFetch` and the fake server.
- No test waits for real time: the clock is `test/client-world.ts`, moved by the test; between two moments it only lets started calls
  finish (`setImmediate`). `pnpm test packages/inbox-widget-client`: `Test Files 8 passed (8)`, `Tests 349 passed (349)`,
  `Duration 1.07s`.
- `node tools/checks/egress-only.mjs`: `egress-only ok: 3214 files read, 1081 server files checked for outward calls`.
- Beyond the brief: 26 deliberate faults were put into the two files one at a time. The first round let 7 through; tests were added
  and 25 are now caught. The one left (no `run !== r` check after a post) changes nothing that can be seen, because `stop` has
  already settled and emptied the queue; the check stays.

Rule 14: nothing generic in this step
Copied files: packages/inbox-widget-client/src/client.ts, packages/inbox-widget-client/src/messages.ts (owner's own code, rows in THIRD_PARTY.md)
Shared ground changed: none
Verify: exit 0

(`node autobuild/steps/twem-checks.mjs verify TWEMS03`: exit 0 after 1444 s, 1531 test files, 57970 tests; typecheck, lint and check ok.)

Deviations:
- `test/client-world.ts` is a helper of the two test files; its name does not end in `.test.ts` as the pattern under "Owns" does.
- "Never more than one new session without a good messages call" is taken to include the session `start` made. Until a new session has
  worked once, failed lists lead to no session check, and although the status can be `reconnecting` a send then goes out directly
  instead of waiting. The renewal after 12 hours is the one exception. A reviewer should look at this reading first.
- A send or `setVisible(true)` within 3 s after a failed session check moves the next check to the end of those 3 s; the brief says only
  what happens once they have passed.
- What the brief leaves open is in `docs/DECISIONS.md` (nine lines `TWEMS03:`): sending while `starting` and after `refused`,
  `profileTaken` for later calls, the status while only the lists fail, when a list is replaced, matching of lost answers.
- With `random` near 0 the session checks of an hour with the lists down can be slightly more than the 20 the test counts with the
  default 0.5: 300 s less 20 % is 240 s. This was calculated, not measured.

Skipped: none
