STATUS: DONE

# TWEMS06: Independent review of the client on a stranger's website

I read the client's code before any report of the earlier steps and opened none of those reports. The nine attacks are
36 tests in `packages/inbox-widget-client/test/attacks.test.ts` and 11 in `tools/build/test/widget.test.ts`. Run against the
client as I found it, they were red on the faults below. Of 20 faults then planted in
`src` one at a time, 18 turned `attacks.test.ts` red; the other two are guards that stand double, and with both layers taken
out it is red too. No faults were planted for the 11 tests of the script beyond the check that its watch on the built-ins sees a change.

## Findings

Findings:
- TWEM-06-1 (medium, repaired): `takeList` in `src/client.ts` asked again without a pause as long as the cursor moved, so a server whose cursor never rests (empty pages, two cursors in turn) got calls in an endless loop from the visitor's page. Now at most 50 pages in a row without a pause, then one per usual pause. Test: `attack-answers: a cursor that moves for ever makes no loop without a pause`
- TWEM-06-2 (medium, repaired): `check` in `src/client.ts` waited 6 s (hidden 30 s) before the first list of a new session. `inbox.widget.rotateKey` keeps the public key and ends every session, so a member who turned the key twice within seconds stranded every open page that had just recovered, for up to 12 hours. The first list of a new session now goes out at once. Test: `attack-revoked-early: a key rotated twice within seconds strands no page`
- TWEM-06-3 (low, repaired): a `429` of the session call with `retry-after: 1` was repeated every second, 3,597 calls an hour against 1,200 of a healthy page. It is now waited out for at least 6 s. Test: `attack-flood: an hour of failing session calls ...`
- TWEM-06-4 (low, repaired): a cursor of more than 200 characters was kept and sent, the server refuses it, and every later list failed until a reload. The last good cursor now stays. Test: `attack-answers: a cursor is one parameter, and one the server would refuse is not sent`
- TWEM-06-5 (low, repaired): an answered message of the old session stayed below the new conversation for good when its answer came late, or when another tab had begun the new session and nothing was listed here (`answered` and `decide` in `src/messages.ts`). Tests: `attack-two-visitors: a late answer to a send of the old session ...` and `... the conversation another tab has begun ...`; that a message on its way stays when a tab only renews the session is tested beside them
- TWEM-06-6 (low, repaired): a server id such as `local:1` took the place of the visitor's own unsent message, whose words were gone. Such ids are no longer taken (`src/transport.ts`). Tests: `attack-answers: broken items ...` and `... the id of an unsent message is not believed`
- TWEM-06-7 (low, repaired): on a page whose own `Array.prototype.map` throws, `start` rejected with the page's error and no code, its run went on unseen, and no listener was told anything again. `start` now ends the run and rejects with `unreachable`; a page's `sort` that returns nothing no longer matters. Tests: `attack-globals: fails with a code, and then is quiet ...` and `attack-globals: works on a page with ...`
- TWEM-06-8 (low, open): a session revoked before its first good messages call leaves a page on another site `reconnecting` for up to 12 hours. In the register as F-TWEM-1 (`docs/security/findings.json`, its lock, `docs/HUMAN_TODO.md` item 11.5, `docs/BUILD_REPORT.md`). Tests: `attack-revoked-early:`

Early revocation: kept, low. TWEM-06-2 cut its window; the state itself remains.

- **Who:** a member with the grant `customize` (`inbox.widget.rotateKey`), or someone who changes the session's row. A visitor or the website cannot.
- **When:** between the answer of `POST session` and the first good list or send: one round trip, or longer while those lists fail for another reason.
- **What is then true (tested on a cross-site page):** status `reconnecting`; each send fails with `unreachable`; the words stay in the list as `failed`; in an hour one session call, one new session and at most 75 lists. Nothing reaches the server and nothing leaks.
- **How it ends:** by the renewal after 12 hours or by `stop` and `start`, both with the words kept, or by a reload, where the failed words are lost and must be typed again.
- **Why kept:** on another site a dead session looks the same as being offline. The only call that tells them apart is `POST session` with the dead token, and that makes a second new session, which `attack-flood:` forbids. A full repair needs a refusal the page can read, which is the server's rule.

Verify: exit 0

## Done when

1. `node autobuild/steps/twem-checks.mjs code TWEMS06`: `456 tests in 11 files`, `code TWEMS06 ok`, exit 0.
2. `pnpm build:widget`: `KW2: 5582 bytes gzipped of 15360`, exit 0.
3. The line `Early revocation:` is above.
4. `Findings:` is above, none of critical or high severity. For the open one, `node tools/checks/findings.mjs --schema` and `--report` both say `findings ok`.
5. Code changed outside the tests, so the full verify ran once through the track's script: exit 0 after 1350 s, 1562 test files, 58593 tests, typecheck, lint and check ok.

Also run: `node tools/checks/egress-only.mjs`, ok.

## Judged by reading

- **Races and timers:** I found no way for a poll, a check or a send of a stopped run to change a later one. After `stop` no timer is left; the flood test checks that after each of its simulated hours.
- **D1 to D11:** true of the code. D10 is a condition on where the widget stands; the client does not check it.
- **Duplicate logic (rule 15):** I looked inside the package only and did not search `main` for a second copy. There, `200` as the longest `after` stood only in the fake; it is now one constant in `src/wire.ts`.
- **Lost session answers, not counted as a finding:** if the server makes a session and its answer is lost each time, the client asks again and more than one new session is made without a good call between. It cannot know. The growing pause and the server's limit of 10 an hour bound it (`attack-flood: a server whose session answers never arrive ...`).
- **Two tabs whose session dies at the same moment** can each make a new one. I read this in the code and did not test it; nothing leaks.

Deviations:

- Rule 5 of TWEMS03 is changed by TWEM-06-2 and TWEM-06-3; both are in `docs/DECISIONS.md`.
- `attack-flood:` allows 21 calls in one minute where a healthy page makes 20: the extra one is the list that follows the visitor's own failed message. The hourly total has no such allowance beyond the healthy hour's 1,201.
- `packages/inbox-widget-client/test/client-world.ts` also records each request as the client made it. No existing test was changed.

Rule 14: nothing generic in this step. Copied files: none. No screen was left out, so there is no line for `autobuild/UI_DEFERRED.md`.

Skipped: none.
