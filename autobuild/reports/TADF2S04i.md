STATUS: DONE

The door reads a lead id of 16 or 17 digits at `data[].user_data.lead_id` of `POST graph.facebook.com/v27.0/<digits>/events`, digit for digit, and lets it out only when that very id is vouched for. `reach.test.ts` knows the two Instagram requests.

## Done when

- **Paper.** `.tmp/tadf2-verify-TADF2S04i.log` ends `TADF2-EXIT 0`: 2,520 test files and 115,383 tests passed; 34 files and 63 tests are skipped by the suite itself, none by this step. `node autobuild/steps/tadf2-checks.mjs paper TADF2S04i .tmp/report-TADF2S04i.md`: `ok`.

Verify: exit 0

  That log is the third start, and the only run that counts. I stopped the first to repair a type error in the new test. My stop missed part of it, so the second ran beside it for 40 minutes. Two tests then failed at about 5 s, their usual limit: "R17: plan lists what changes and what is kept, ..." (5,008 ms) and "cannot strip or raise anybody, ..." (5,203 ms). I stopped both runs, saw that nothing was left, and started one alone; both tests pass there. I did not run the two by themselves, and I put them down to the overlap: no line in `autobuild/FINDINGS.md`.
- **`meta-lead-id.test.ts`** (101 tests, written before the change) goes through `checkAccount`, connected and managed, and `staysInAccount`. It holds every kind of row the brief lists; what passes, another tenant's id, what stays unreadable, objects in the place of the id, TikTok and Google, and `sendWire` with the simulated platform (the body arrives byte for byte; the refused batch never arrives and raises one `wrong_account`). The `sendWire` cases use a connected account only.
- **Every request of the wires' fixtures answers as before.** A script compared the code of `HEAD` with the new one: 624 requests of five wires (Google 231, Meta 111, Microsoft 142, TikTok 81, LinkedIn 59). Only `sendResults/build-lead-id` and `sendResults/build-lead-id-value` changed. For each: ids, centers, the tenant's door with and without objects, one id left out, `owned` false, connected and managed, discovery, manager, `staysInAccount`.
- **Beyond the brief:** 400,000 generated bodies at this path, old against new. 5,921 are read now and were not before; each names exactly what the old code names when the same ids are written as texts. None that was read before is refused or names other ids. The generated bodies seldom hold the case "a second name in other letters", which the test covers.
- **Planted, one at a time, each found by `meta-lead-id.test.ts`** (failed tests of 101): the held ones left over are ignored 16; the comparison with the text is dropped 15; the path is not looked at 11; the id is given on as a number 20. Also: a second name in other letters let through 5; the method not looked at 1; the host 1; the platform 2.
- `tadf2-checks.mjs tests` with the four files: `ok`, 536 tests. `pnpm test packages/server/test/advertising`: 36 files, 5,603 tests passed.
- `needs TADH TADK`, `untouched`, `types`, `scope TADF2S04i`: each `ok`. `verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. After these runs one line of the new test got a type; `biome` and that test ran again, and the full verify covers the rest.

Red before: 20 of the 101 tests of `meta-lead-id.test.ts` failed without the change:
- what passes: 9007199254740992, 9007199254740993, 12345678901234567, 12345678901234568, 99999999999999999, several leads in one batch, the 500 generated ids;
- another tenant's lead: all seven (the door said `unreadable`, not `other_object`);
- the control row of "what stays unreadable"; a long `event_time` that is written back the same; an object in the place of the id, beside a real one; the members at the top beside a long id;
- both of `sendWire`.
The rows of "what stays unreadable" were green before and are green now; the plants show that they can fail. `reach.test.ts` was red in `main`'s form with our wire (`createPageInstagram/build.json`, report of TADF2S04g, B); it is green now.

Readers of the body: none sees a rounded id as an id.
- `transport/accounts.ts:179` (`Look.read`, so `named`, `checkAccount`, `centersAsked`): the exact text of the id, through `withLeadIds` (449).
- `transport/reach.ts:355` (`staysInAccount`): asks `named`, so the same text. `reach.ts:34` (`jsonOf`, used by `meta`, 132): parses anew, looks at the member `fields` at the top alone.
- `transport/accounts.ts:972` (`asksForPageToken`): parses anew, looks at `fields` at the top alone.
- `transport/request.ts:220` (`checkMetaMembers`): parses anew, looks at the names at the top alone.
- `transport/request.ts:158` and `249` (size, `checkBodyForSecrets`): bytes, no numbers.
- `transport/reduces.ts:183` (`jsonOf`, for `onlyReduces`): the body is not written back the same, so it is null and the answer no, as for every request to `events`.
- `transport/accounts.ts:1012` (`searchesByUser`): Microsoft's discovery alone.
- `transport/connected.ts:344`: hands the caller's body on; nothing writes it anew.
- Found beside the brief's list: `packages/ads-wire-meta/src/account-of.ts:73` (`accountOf`, called by the door). It reads with the wire's `parseJson`, which keeps every digit, and looks only at the names of an account. It answers null here.

Rule 14: nothing generic in this step; the engine's own JSON (`JSON.parse` with `source`, `JSON.rawJSON`) does the reading, so nothing was searched or added.

For the screens: none

Not confirmed: none (no request or answer was written).

Provides: nothing exported. `isResults` and `withLeadIds` are private to `transport/accounts.ts`.

Tests changed:
- `meta-lead-id.test.ts`: new.
- `reach.test.ts`: `REFUSED` has the two Meta requests, its comment speaks of four; `built` writes `{"$int":"..."}` as the bare number.
- `reduces.test.ts`: `built`, the same. No other expectation was changed.

Deviations:
- **The number is held only under the member name `lead_id`, not under every name.** Read by the letter, the brief's "How" (every such number becomes raw, any left over is unreadable) contradicts its "As today, and not changed": a body with `event_time` 12345678901234568 names nothing there today and would become unreadable. Held under `lead_id` alone, both sentences are true. Line in `docs/DECISIONS.md`.
- The numbers that are held are known by identity (a `Map` from the raw object to its digits), not by `JSON.isRawJSON`: what is left in it stands at another place, so no second walk is needed.
- "But for letter case or blanks" is taken to include a blank inside the name (`lead _id`).
- The new test imports the wire by its path, as this track's other tests do: on TADL2's branch the server does not list `@erp/ads-wire-meta`.
- The brief has no section for a merge; the one below was asked for by the coordinator.

Skipped: none

Merge notes: tried in a scratch worktree of `5abe8ab44` (TADL2), removed again; nothing was merged or copied from it.
- `transport/accounts.ts`: **applies cleanly**, also with plain `git apply`. One line changed in `Look.read` (`parsed(text)` became `isResults(this.platform, request, at) ? withLeadIds(text) : parsed(text)`), and one block added between `parsed` and `named` (`isResults`, `parseWithSource`, `rawJSON`, `withLeadIds`).
- `transport/reach.ts`: not touched by this step.
- `reduces.test.ts`: plain `git apply` refuses it (neighbouring lines differ); a three-way merge joins it without a conflict.
- `reach.test.ts`: **one conflict**, the comment and list of `REFUSED`, which both tracks rewrite; the change to `built` joins by itself. By hand: keep TADL2's comment and its `'linkedin pageNames/build.json'`, add `'meta createPageInstagram/build.json'` and `'meta readPageInstagram/build.json'`, make "Three requests" into "Five requests", and add our sentence about Meta's two with "each of the five".
- `meta-lead-id.test.ts`: a new file, no conflict.
- With that conflict joined by hand as above, `meta-lead-id`, `reach`, `reduces`, `accounts`, `door`, `request` and `requests` pass there: 7 files, 614 tests, all 101 new ones among them. They ran with a scratch configuration without the global setup, against this checkout's migrated test database, so that TADL2's older migrations did not touch it. No full verify was run there.
