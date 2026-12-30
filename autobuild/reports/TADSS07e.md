STATUS: DONE

# TADSS07e: the two reads that leave without the features

Both parts are built: `read-back.ts` (part 1, tests green before part 2) and `figures-read.ts` (part 2), asked at one place in `sendForRow`. No existing case or assertion changed; "a read and a start stay in" stands as it was.

Verify: exit 0 in 5797 s (3385 test files, 148928 tests)

## Commands

| Command | Result |
| --- | --- |
| `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/transport packages/server/test/advertising/attacks` | exit 0: 21 files, 1744 tests passed |
| `node autobuild/steps/tads-checks.mjs only TADSS07e` | exit 0: "12 files, all its own" |
| `node autobuild/steps/tads-checks.mjs scope` | exit 0 |
| `node autobuild/steps/tads-checks.mjs attacks --step TADSS07e` | exit 0: "asked for 4" |
| `node autobuild/steps/tads-checks.mjs needs tadk tadh` | exit 0 |
| `node autobuild/steps/phases.mjs pnpm kpi:k1 --gate` (last, after the final change) | exit 0: typecheck, lint, check, K1 "0 leaks (4753 cases, 0 failed)" |

`git diff --numstat` of the two test files:

```
323  1  packages/server/test/advertising/transport/managed.test.ts
795  1  packages/server/test/advertising/transport/send-wire.test.ts
```

The one removed line of each is the import `import { createHmac } from 'node:crypto';`, which now also imports `randomInt`.

## Done when, part 1

The cases stand in `send-wire.test.ts` under "the read-back of a pause under way" and in `managed.test.ts` under "the read-back of a pause, and the figures".

- **The read-back leaves**: "leaves, once" (both stages without the features, five platforms; paused, removed, `unknown`); managed: "the read-back leaves with our credential".
- **Stays in, `feature_off`, nothing sent, no alarm**: "every other read, start and write stays in" has every variant of the brief, at both stages and five platforms.
- **`owned` says no, or another account is named**: "not of what is not the account's own", `wrong_account` and one alarm each. For Meta the foreign account comes from `accountOf` alone, because its request names only the campaign.
- **With the features there**: "with the features every read leaves as before, and nobody asks the journal", 0 reads of `ads_changes`.
- **Stop, availability, token**: "not while it is stopped or not available" (with a stop between the first look and the sending) and "with a token that has run out it stays in, and no token is asked for".
- **`read-back.test.ts`** (85 tests): all `build*.json` of the five wires against the list, one thing more of each accepted request, and the three planted faults, each of which makes named cases come out wrong.

## Done when, part 2

- **The figures leave**: "leave at both levels, every page" and "the three requests of a report leave in turn" (connected); "the figures leave, a closed account's too" (managed, open and with its route kept). LinkedIn and Microsoft have no next page. The managed cases use first pages only.
- **Four attack cases**, A4-23 to A4-26, written before `figures-read.ts` and run by `attackCase` in both test files, at five platforms.
- **Stays in**: "every other read stays in" and, for Microsoft, "not with the report of another account or without its id".
- **Stop, availability, token**: "not while it is stopped or not available", "with a token that has run out they stay in, and no token is asked for".
- **With the features there**: "nobody asks for routes or reports", 0 calls of `ads_routes_of`, 0 reads of `ads_reads`.
- **`figures-read.test.ts`** (128 tests): all `build*.json` against the list, one thing more of each accepted request, and the three planted faults. One recorded request beyond the brief is on the list: see Deviations, first point.

Beyond the brief, four faults were put into the source for a moment and taken out again. `send-wire.test.ts` went red for each: the stop skipped for a proven read, a Page allowed, the route not asked, the report not asked.

Deviations:

- **The wire's `placesFile` passes the pure list as a Microsoft download, though the brief wants all others out.** Its recorded request has the same form as `downloadReport`: a `GET` at `*.blob.core.windows.net` with no header, secret or body. No page of Microsoft names a host or path that would tell them apart. The test names it as an exception. At the door it still needs `readsFigures`, a held account and a report of that account under way, and it carries no credential.
- A request with two accounts in its list (LinkedIn, Microsoft): with a foreign one it is `wrong_account` with the alarm, as the attack case asks; with its own account twice it is `feature_off`. For the first, `isFiguresRead` answers true and `checkAccount` refuses. That refusal is the only thing that holds this one form back, so the reviewer should look at it.
- Sizes: `read-back.ts` has 174 lines (about 150 asked), `figures-read.ts` 269 (about 250 asked).
- `docs/ARCHITECTURE.md` got a short section of its own beside the two places, and six lines went into `docs/DECISIONS.md`.
- The loader of recorded requests stands in each of the four test files, because the step may add no helper file.
- `tools/test/count-baseline.json`: the entries of the four test files were put in from their own report (148500 to 148886 tests, none lost or renamed).

Skipped: none. No request has reached a real platform; that is so for the whole door.

Rule 14: no search made; the lists are of this door's own requests. Used from the repository: `addressParts`, `bodyText`, `isDownloadHost`, `routeText`, `addDays`, `ads_routes_of`.

Provides: `SendInput.readBackOf` (the id of our change) and `SendInput.readsFigures` (`true`) at `sendWire`, for TADSS10b to hand on.

Size: 465 lines of code (174 + 269 new, 22 added in `index.ts` and `connected.ts`) + 1995 lines of tests and attack cases

`autobuild/state.json` was already changed when the step began and was not touched.
