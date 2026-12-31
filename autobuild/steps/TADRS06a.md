# TADRS06a · [free] The door's one edit: a test learns whose Page's token would be used

## Outcome

The stand-in for the platforms gets a third argument that says as which Page a request is sent, and the door's rate becomes readable for others. What the door decides, sends and answers is unchanged.

## Read

- **A first version of this step is already in the working tree** (uncommitted, tested by its builder, no gate run yet): read `autobuild/handoff/TADR/OPEN-06a.md`, section "TADRS06a", judge the files as they are against this brief, and finish what is missing. `main` was merged since; its section "Going on" is done.
- `autobuild/steps/TADR-common.md`; `C req Q41.2203.2`
- `packages/server/src/advertising/transport/fake.ts`, `page.ts`, `index.ts` (all of the three); `grep -rn "fakeAnswer\|setFakeWire" packages tools --include=*.ts --include=*.mjs` (every caller)
- `packages/server/test/advertising/transport/fake.test.ts`; in `page.test.ts` how a Page call is made

## Owns

- `packages/server/src/advertising/transport/fake.ts`, `packages/server/src/advertising/transport/page.ts`, `packages/server/src/advertising/transport/index.ts`
- `packages/server/src/advertising/transport/connected.ts`, `packages/server/src/advertising/transport/managed.ts`, `packages/server/src/advertising/transport/discovery.ts` (only where a call of `fakeAnswer` stands)
- `packages/server/test/advertising/transport/fake.test.ts`, `packages/server/test/advertising/transport/managed.test.ts` (only the expectation of `fake.mock.calls` near line 1133)
- `packages/server/src/index.ts` (the one export below)

## Interfaces

```ts
// fake.ts
/** As whom the door would have sent it. Never a token, never a secret. */
export interface FakeAt { asPage: string | null }
export function setFakeWire(fake: ((platform: AdsPlatform, request: WireRequest, at: FakeAt) => Promise<SendAnswer>) | null): void;
export function fakeAnswer(platform: BuiltAdsPlatform, request: WireRequest, at?: FakeAt): Promise<SendAnswer> | null;   // left out: { asPage: null }
// index.ts: one more re-export beside `noteRate`, and the type
export { ADS_APP_RATE, noteRate } from './pacing.ts';
export type { FakeAt } from './fake.ts';
// packages/server/src/index.ts, for the staff's alert of TADRS12a
export { ADS_APP_RATE } from './advertising/transport/index.ts';
```

**Settled**

- `sendAsPage` alone passes the Page's id; it has been checked before (`isOwn`). Every other caller passes null.
- `at` is a new frozen object for each request. Fakes with two arguments work on, by type and at run time.
- `setFakeWire` still throws outside `APP_ENV=test`, and a fake that was set does not outlive it.
- `ADS_APP_RATE` is a frozen constant; the import rules of `importers.test.ts` allow it through `index.ts` and still refuse `pacing.ts`.
- Expectations of existing tests that compare **all** arguments of the fake get the third one (`{ asPage: null }`, and the Page's id in the Page case): two places in `fake.test.ts`, one in `managed.test.ts`. No other line of an existing test changes, and none is removed.
- **TADS (chain C) changes the same door** (board orders 1024 and 1027, 29 December 2026): in `connected.ts`, function `closedFor`, what a workspace without the feature keys may still read. Touch neither `closedFor` nor the lines around it, and keep the edit of `connected.ts` to the one call of `fakeAnswer`, so that both merge. The report says it under `Beside TADS:`. Whoever lands second joins the two and has the joined door reviewed on its own.

## Done when

- new cases in `fake.test.ts`: the third argument at `sendWire`, `sendDiscovery`, `sendManager` (null) and `sendWireAsPage` (the id); **for every sample of `requests.ts` the answer, the kind of refusal, the alarms and the request the fake gets are equal with and without a fake that reads the argument**; a Page call that is refused before the fake never shows an id; no value of `at` holds a placeholder of a secret; a fake that changes `at` changes nothing for the next request
- `git diff` of `src` shows no line that decides or sends; the report quotes the whole diff of `src` (`Diff:`), for the reviewer and TADRS15
- `C quick packages/server/test/advertising/transport packages/server/test/connectors`, `C scope TADRS06a`, `C free` pass; the run of the packages (`C start TADRS06a packages`; TADR-common, section 3) ended with exit 0
- the report has `Packages: exit 0`, `Rule 14:`, `Provides:`, `Diff:`

## Out of scope

- Anything that uses the argument (TADRS06b). A new entry in `reach.ts` or `accounts.ts`.

## Review

By an agent that did not see the work (tenant isolation, `CLAUDE.md`): can the argument change what leaves, or show a token? TADRS15 asks the same again on Fable, over the state the branch then has.
