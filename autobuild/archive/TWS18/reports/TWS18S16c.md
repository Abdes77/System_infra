STATUS: DONE

# TWS18S16c · Acceptance of the rebuilt track

One full verify is green on the final tree. The browser suite, K1, K2, K4 and KWS9 were not run here: the gate runs them, and nothing below claims them.

Verify: exit 0 in 1649 s

(`Test Files 1637 passed | 26 skipped`, `Tests 63992 passed | 48 skipped`.)

**A first run was red** (`Verify: exit 1 in 1611 s`, `Tests 2 failed | 63990 passed`), both by the 5,000 ms limit of a test; this step changed no code. Run alone, both files passed (`Test Files 2 passed (2)`, `Tests 42 passed (42)`), and the second full run was green.

- `packages/db/test/door-marks.test.ts`, "cancels the query and gives its connection back, for more calls than the pool has": 5,010 ms. **This is the track's own test.** Earlier full runs of the track read 335, 336 and 1,067 ms. Why it took so long once was not found; it can turn a later verify red again.
- `packages/server/test/procedures/builder.test.ts`, "publishes for everyone, then a rollback restores the earlier configuration": 5,005 ms; not the track's.

## Done when

| Command | Output |
| --- | --- |
| `tws18-checks.mjs verify TWS18S16c` | `Verify: exit 0 in 1649 s`, `tws18-checks verify: ok` |
| `node tools/checks/frozen.mjs --reviewed` | `frozen ok: 53 frozen files match the manifest and are reviewed`, exit 0 |
| `node tools/checks/e2e-gate.mjs --reviewed` | `e2e-gate ok: 0 recorded exceptions are reviewed`, exit 0 |
| `tws18-checks.mjs scope`, `docs`, `kept` | each `ok`, exit 0 |
| `tws18-checks.mjs ticket` | `Tests 7 passed (7)`, `tws18-checks ticket: ok`, exit 0 |
| `tws18-checks.mjs verified TWS18S16c` and `says TWS18S16c 'Deploy:' 'Deleted files:' 'For the chain session:'` | run in the call that wrote this report: they read it |

## Deploy, deleted files, chain

Deploy: platform migrations 4578 (`4578_door_marks.sql`) and 4579 (`4579_door_count_all.sql`) before the release; no variable is needed to start; the websites' project needs `SITES_SIGNING_KEY` (at least 32 characters) when TWS1 creates it, or every public endpoint answers `door_closed`; from the release on the cron of the client app runs the job `door-clean`.

Deleted files: 40 against the merge base ff1486ad0, all of them TWS7's run files, which the merges of TWS7 left out ("without its run files"); no code, test or document of anyone is deleted. `main` holds these files moved to `autobuild/archive/TWS7/`. The list (`git diff --name-status --diff-filter=D ff1486ad0 -- . ':!autobuild/archive'`):

```
D	autobuild/reports/TWS7S01.md
D	autobuild/reports/TWS7S01.review.md
D	autobuild/reports/TWS7S02.md
D	autobuild/reports/TWS7S02.review.md
D	autobuild/reports/TWS7S03.md
D	autobuild/reports/TWS7S03.review.md
D	autobuild/reports/TWS7S04.md
D	autobuild/reports/TWS7S04.review.md
D	autobuild/reports/TWS7S05a.md
D	autobuild/reports/TWS7S05a.review.md
D	autobuild/reports/TWS7S05b.md
D	autobuild/reports/TWS7S05b.review.md
D	autobuild/reports/TWS7S06.md
D	autobuild/reports/TWS7S06.review.md
D	autobuild/reports/TWS7S07.md
D	autobuild/reports/TWS7S07.review.md
D	autobuild/reports/TWS7S08.md
D	autobuild/reports/TWS7S08.review.md
D	autobuild/reports/TWS7S09.md
D	autobuild/reports/TWS7S09.review.md
D	autobuild/reports/TWS7S12a.md
D	autobuild/reports/TWS7S12a.review.md
D	autobuild/reports/TWS7S12b.md
D	autobuild/reports/TWS7S12b.review.md
D	autobuild/steps/TWS7S01.md
D	autobuild/steps/TWS7S02.md
D	autobuild/steps/TWS7S03.md
D	autobuild/steps/TWS7S04.md
D	autobuild/steps/TWS7S05a.md
D	autobuild/steps/TWS7S05b.md
D	autobuild/steps/TWS7S06.md
D	autobuild/steps/TWS7S07.md
D	autobuild/steps/TWS7S08.md
D	autobuild/steps/TWS7S09.md
D	autobuild/steps/TWS7S10.md
D	autobuild/steps/TWS7S11.md
D	autobuild/steps/TWS7S12a.md
D	autobuild/steps/TWS7S12b.md
D	autobuild/steps/TWS7S13a.md
D	autobuild/steps/TWS7S13b.md
```

For the chain session: the points below, for the specs a step may not change.

**TWS1**
- Put `doorState()` into `/api/health` (Q45.1805 stays open until then).
- `GET /_s/ticket?for=` answers `ticketAnswer` behind a `createMemoryRateLimiter`.
- An instance that makes pictures needs 1 GB. The caller of `safePicture` limits how many pictures a tenant or visitor sends: its queue knows no tenant.

**TWS8**
- `Ticket.digest` with `askAgain` keeps a person's corrected words.
- TWS8's rule (10 an hour for an address, 2,000 and `proofAfter: 30` on the site) against the target "at most 1 % of people without script suspect": read in TWS18S13, **not at target**. All 20 of 20 without script were marked suspect beside the robots, and 15 of 20 without any robot; none was refused. The target holds for the measurement's rule only (`proofAfter: 400`, `addressTrust: 2`). The owner of the design has to settle it; neither rule was changed.
- A caller that needs a sum from everybody sets `proofAfter: 0`. The part one IPv6 network has of `proofAfter` is approximate, and three IPv4 addresses or two /48s can still take all of a site's 30.
- Refusals carry no words: the page for `too_many` says so and leaves the browser's way back to the filled form.

**Every caller of the door**
- A line in `DOOR_RULES` **and a driver** in `packages/server/test/sites/door/drivers.ts`.
- `perSite` only marks as `suspect`, so an endpoint for which that means nothing (a booking, an order, a report, a consent) caps its own writes with `countDoor`.
- `countDoor` counts for one app.
- Answer no status below 500 after the commit, or the page's script drops the ticket.

**Landing**
- TWS18 lands only after TWS7 is in `main`. The local `origin/main` holds TWS7 up to TWS7S13b. Then merge `main` again.
- That merge is not clean. A trial (`git merge-tree --write-tree HEAD origin/main`, which changes no branch or file) named 23 content conflicts (among them `pnpm-lock.yaml`, `packages/db/src/platform-api.ts` and `contract.ts`, `packages/server/src/cron.ts`, `tools/contract-frozen.json`, `vitest.config.ts`, the shared documents), 40 rename/delete conflicts (the TWS7 files above; keep `main`'s archived copies) and 27 file-location conflicts. The verify above is of the tree before that merge.

**For others and for later**
- `docs/RUNBOOK.md` lacks the lines on `platform.door_marks` (alarm over 1 GB and what to do, TWS18-F11) and on a process that stays `DoorUnavailable` after a network fault (start it again, TWS18-F13). The text is in `docs/DECISIONS.md` under TWS18S14b, for whoever merges the track.
- The repair of TWS18-F13 belongs in the connection pool all apps share (`packages/db/src/platform-api.ts`) and needs a step of its own. F11 has no limit in the door; a flood of a day at 200 a second leaves some 3.3 GiB.
- `ACROSS_TENANTS` in `isolation/platform-api.test.ts` is pinned and outside the track, so the isolation entry of `door_clean` shows little (TWS18S09); `client-functions.test.ts` proves what it does.
- The 5 s time limit of the two tests named above.
- An empty file `/x` at the root of the build machine of TWS18S13 was made by a typing mistake and may be deleted by hand.

**Readings, to be read with their limits**
- KWS9 (200 people, 20 without script): at target for the measurement's rule, not for TWS8's (above).
- KWS9 (b): 94 of 10,000 against at most 100, little room; more addresses get more through.
- KWS9 (e), TWS18S13c's run on one 4-core machine: 1.019 and 1.034 against at most 1.05. The door does cost the sign-in 2 to 3 hundredths, the upper end of one interval is 1.054, and the run took 4,615 of its 4,800 s. Earlier runs missed or gave no reading (1.116; 1.060). It was read before TWS18S13b and S14b; the gate reads it again.
- The picture readings are of the first build (slowest 9,517 ms of 10 s, 450 MB of 512 MB).
- Not verified: hosting, a real phone, any caller, sign-in under load on the hosted database, how long a process stays closed after a network swallowed its packets.

Deviations: none from the brief. No file outside `autobuild/reports/` was changed. The first red run is described above.

Skipped: none here; the browser suite, K1, K2, K4 and KWS9 are the gate's by the brief.

Rule 14: nothing built, nothing searched. Rule 16: no screen; nothing for `autobuild/UI_DEFERRED.md`.
