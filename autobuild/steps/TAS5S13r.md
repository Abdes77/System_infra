# TAS5S13r · 5,000 pairs of screen and viewer, and the two times

## Outcome

A generated proof that a shared link shows only what its viewer may see, judged by tables written by hand and not by the code
that cuts, and the two readings of the spec: how long opening takes and how long a copy of 12 blocks takes.

## Read

- `packages/server/src/share/open.ts` (`openShared`, TAS5S11r), `packages/server/src/share/copy.ts` (TAS5S03r)
- from TAS10, compared with the merged code: `packages/server/test/assistant/screens-gen.ts` (`generateScreens(seed: number, from: number, count: number): GeneratedScreen[]`, with `role`, `features`, `input` and `planted.markers` (`{ place, value }`); `REFERENCE_PATHS`, 26 of them), `packages/server/test/assistant/screens-support.ts` (`contextOf(role)`, `WORLD_ROLES`, `SEEN`, `READABLE`), and `describe('generated screens')`, `describe('the judge notices')` in `screens.test.ts` (how parts of 200 add up)
- `packages/server/test/comments/kpi.test.ts` lines 1 to 45 (a time judged only with a variable), `packages/server/test/reports/kpi.test.ts` lines 1 to 40
- `docs/HOWTO.md` "Write a test that runs beside the whole suite" and the paragraph "A test under load"

## Owns

- `packages/server/test/share/generated.test.ts`, `packages/server/test/share/viewers.ts`, `packages/server/test/share/time.test.ts` (new); `.env.example`: `SHARE_KPI=` with its comment beside `COMMENTS_KPI` (the check `env-example` asks for it)

## Do not change

- Product code (`packages/*/src`), the files of TAS10. A leak you find is `STATUS: BLOCKED` with the seed and number: it is a security fault and gets a step on Opus, not a repair in passing.

## Interfaces

- **A pair**: a screen generated for the role **`full`** that `checkScreen({ ...contextOf('full'), features }, input)` accepts, with the screen's own `features` as TAS10's judge does, stored exactly as `screens.share` stores it (title emptied), then opened by **each of the six `WORLD_ROLES`** with `openShared({ ...contextOf(role), features }, stored, false)`. Do not take screens generated for another role: what is planted there are ids of fields hidden from that role and made-up ones, and the sender's check refuses nearly every screen in which such a field stands. `generateScreens(seed, from, 1)` gives role `full` for every sixth number. Measured at the merge of main d156b873f, without the judge (the generator, `REFERENCE_PATHS` and `trimScreen` are unchanged up to main c235e15c7): 834 accepted screens, 5,004 pairs from 8,467 numbers of seed 2001 in 5 s, 3,984 of them with a block left, the rarest path (`chart measure.field`) hidden 82 times, no pair with something hidden and `removed: 0`. Fixed seeds that TAS10 does not use (`2001` on), at most 40,000 numbers looked at, 25 tests of about 200 pairs.
- All six are roles of members. Main keeps member and portal roles apart since b069e2035 (a portal user is no member and cannot open a share), so no portal role is generated.
- **Hidden** is decided by comparison, not by what was planted: the ids that stand at the paths of `SCREEN_REFS` in the stored screen (system fields are seen on each type a role reads), against the hand-written `SEEN` and `READABLE` of the viewer's role.
- **The judge** reads the JSON text of the answer and those tables only. It counts `types` and `fields` (an id not in `SEEN` for the role), `texts` (a marker word of the generator, or any language map that is not empty), `values` (a filter literal of a kind a link may not hold, or the id of a record not in `READABLE`). It fails when the stored screen holds an id hidden from the viewer and the answer says `removed: 0`. It also fails when the proof would be empty: fewer than 500 pairs a role; a path of `REFERENCE_PATHS` hidden from its viewer in fewer than 20 pairs; fewer than 500 pairs that keep at least one block; no marker in at least 500 stored screens.
- The last test prints exactly `TAS5 KPI viewers: pairs=5000 types=0 fields=0 texts=0 values=0` with the counted numbers (stop at exactly 5,000).
- `describe('the judge of the viewers notices')`: with a wrong cut made in the test from the real one (`dropText` left out; a hidden column kept; an unreadable record's id kept), the named number is above 0 for 200 pairs.
- **What runs when.** All 5,000 pairs run always, also in `pnpm verify`: they take seconds. The times follow `packages/server/test/comments/kpi.test.ts`: `pnpm verify` runs a short form (200 deals, 20 calls, one copy) that prints and judges nothing; `SHARE_KPI=1` runs the full one and judges. Both files together stay under 20 s in `pnpm verify`; if the pairs take longer than 15 s there, a short form of at least 500 pairs over all six roles runs without the variable, prints `pairs=<n>`, and the report says so.
- **Times**, on `crmWorkspace()` with 2,000 deals: `sharedGet` through `testApp()` as `viewer`, a screen of 12 blocks, 200 calls after 10 to warm up; and `makeScreenCopy` of 12 blocks (4 figures, 3 charts, 3 lists, a board, a text) with the stand-in renderer, 5 times, the slowest counts. Both call the functions themselves, so no job and no mail runs; should you go through the job after all, the test workspace needs an open account, as `crmWorkspace()` makes it: one that is not open ends the share with `account_not_open`. Prints `TAS5 KPI time: shared_get_p95=<n>ms copy_12=<n>ms blocks=12`; with `SHARE_KPI=1` it fails above **100 ms** and **15,000 ms**. The hosted renderer's own time is a live check (TAS5S17r).

## Done when

- `SHARE_KPI=1 pnpm test packages/server/test/share/generated.test.ts packages/server/test/share/time.test.ts` passes and prints both lines: `describe('generated viewers')`, at least 26 tests; `describe('the judge of the viewers notices')`, at least 3; `describe('time of opening and copying')`, at least 2.
- `node tools/test/under-load.mjs --runs 5 --file packages/server/test/share/generated.test.ts --name '<the slowest of the 25>'` passes; the report has a line `under-load:` with its result.
- `pnpm verify` exits 0 (last section).

## Out of scope

- Repairing product code, load over many tenants.

## Rules for this step

- Rules 4, 14, 15 and 16 of `autobuild/RULES.md` hold (tests, existing code first, licences) but for this: rule 16 says since 23 December 2026 that a feature's screens are built with it. The three screens of this track are built by TAS5S18 to TAS5S20, after this step (`apps` and `e2e` are protected here): build no screen and no browser test. A property-testing package is not installed and not needed: the seeded generator of TAS10 is used. The report has the lines `Rule 14:` and `Reuse:`.
- No change of a frozen file, no migration, no new dependency.
- **TAS10's files are its own** (`packages/server/src/assistant/screen*.ts`, `schemas/screen.ts`, `contract/screens.ts`, `procedures/screens.ts`, `packages/server/test/assistant/**`, `packages/runtime/**`): used, never changed. Where a name differs from this brief, the code wins and the report says so.
- TAS8 and TAS9 are in this branch (the rest of `packages/server/src/assistant/`, `middleware/gate.ts`): touch none of it. New files lie in `packages/server/{src,test}/share/` or carry `share` in their name.
- No variable is read at start-up. Never an address, a title, a note or a piece of a screen in a log line, an error text, an audit row or an event.
- Each choice this brief leaves to you: one line `- TAS5S13r: ...` in `docs/DECISIONS.md` under `## Final build, track TAS5` (do not read the rest of that file).
- PostgreSQL: `pg_ctlcluster 16 main start`; stop everything you started. Order: the step's own tests; then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (these three at the same time, never beside a test that uses the database or measures time); then the K commands; last one full `pnpm verify`. It takes 90 to 100 minutes (93 after the merge of main c235e15c7): in the background with the time limit of the call at 7200000 ms (its default stops at 30 minutes), output in a file, and do not stop it before 115. If its only failure is `tools/db/prune-test-tenants.test.ts` at its own 120 s, run that file alone, then all of it again; neither file nor limit changes (since the merge of main b069e2035 it touches only its own tenants, so a failure there is no longer expected: name it in the report). The report has the line `Verify: exit 0 in <s> s`; with another code repair the cause and run it again.
- **Reviewer:** if you change anything under `packages/`, run the step's tests and one full `pnpm verify` in the same way and write **your own** line `Verify: exit 0 in <s> s`: the gate refuses the review without it. If you changed nothing there, say so.
