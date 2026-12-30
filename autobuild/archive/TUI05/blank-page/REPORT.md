# Blank page in `pnpm test:perf`: diagnosis, 29 December 2026

## Cause

The app's own service worker sometimes loses the body of a file it is answering from its cache. The browser reports that file as `net::ERR_ABORTED` (status 0). When it is the entry or one of the files the entry imports, the module graph fails, no code of the app runs, and `#root` stays empty. No retry and no message follows, because the refresh prompt is itself app code.

The loss happens when garbage collection runs in the worker while the body is still being streamed to the page.
Code: `apps/client/src/pwa/sw.ts` lines 110-117, `respondWith(caches.open(CACHE).then(match).then((hit) => hit ?? fetch(request)))`.

It is not a second navigation, a reload by the app, `MIN_CLIENT_BUILD`, the change of person, the preview server or its proxy: in the caught failure the worker answered, one navigation was in the log, and the same failure came from a plain static server without an API.

## Evidence

1. Caught on the track's real stack (`fast-track.jsonl`): load 102 of a context, worker `activated`, `/` and `index-*.js` answered 200 by the worker, then `vendor-CXeUPIoB.js` FAIL `net::ERR_ABORTED`; page empty 5 s later and no navigation in between. Fetching the entry again worked at once.
2. Same on a static server with only the built files (`stat.mjs`, `st.mjs`), for both builds. Often many files fail in the same load (25 once): everything in flight is lost together.
3. Garbage collection forced in the worker (Chromium `--js-flags=--expose-gc`, `gc()` on every 7th file request) turns a rare failure into about 1 load in 5. Same loads, same forcing, only the worker's answer changed:

| Worker (forced collection) | Loads | Loads with a lost file | Blank |
|---|---|---|---|
| As it is, main's build (three runs) | 135 | 28 | 18 |
| As it is, the track's build | 41 | 8 | 7 |
| Response object kept in a global set | 73 | 5 | 4 |
| Event, cache, response, body all kept for 3 s | 78 | 2 | 2 |
| **Body read whole first, then answered** | **339** | **0** | **0** |

## Counts without forcing

| | Track: loads / lost a file / blank | Main 6e466b920f: loads / lost a file / blank |
|---|---|---|
| Real stack, worker on | 1,229 / 1 / 1 | 375 / 0 / 0 |
| Static server, one browser | 394 / 0 / 0 | 480 / 0 / 0 |
| Static server, eight browsers at once | 382 / 2 / 2 | 866 / 2 / 1 |
| Worker blocked | 115 / 0 / 0 (real stack) | 130 / 0 / 0 (static) |
| Body read whole first, eight browsers at once | not run | 407 / 0 / 0 |

- The track's real-stack loads include 8 passes of an instrumented copy of the navigation test (168 loads); none was red.
- The runs without forcing are too few to compare rates between the sides, or to prove the repair or the worker-blocked case by themselves. The forced runs carry that.
- 174 more loads of main's build, with the forcing code present but switched off: 0 lost.

## The track's part

`apps/client/src` (the worker included) and `apps/client/vite.config.ts` are identical on both sides, and `vendor-*.js` is the same file. First load: 41 preloads and 1,133 kB on the track, 42 and 1,120 kB on main. Nothing found in the track's diff that causes it; forced, both sides fail at the same rate (8 of 41, 9 of 43 side by side).

## Certain, and guessed

Certain:
- Files the worker answers from its cache end in `ERR_ABORTED` and leave a blank page, on both builds.
- Forced collection in the worker provokes it, and reading the body whole first stops it under the same forcing.

Inferred, not seen directly:
- That today's red (`nav-red`) and those of S19 are this. Same symptom, and S19 saw the same error on the entry; today's red kept no request log.
- That an ordinary collection is the trigger in the unforced failures. No collection log was taken.
- Which object inside Chromium is collected. Keeping the script's own objects did not help, so it looks like a browser fault that our code must avoid.

A real person:
- Can meet it: any visit after the worker is installed. Reloading the page mends it.
- How often is not known. Probably rarer than in the test: Playwright stays attached to the worker, so it never stops when idle and its memory keeps growing.
- A file loaded later (a lazy chunk) can be lost the same way; the app then runs and should show its refresh prompt. Not tried.

## Proposed repair (main's, not TUI05's; nothing was changed in the repository)

`apps/client/src/pwa/sw.ts` line 115, instead of `.then((hit) => hit ?? fetch(request))`:

```ts
// The body is read whole before it is answered: a body still streaming from the cache is lost
// (net::ERR_ABORTED, a blank page) when the worker's memory is collected meanwhile.
.then(async (hit) =>
  hit
    ? new Response(await hit.arrayBuffer(), { status: hit.status, headers: hit.headers })
    : fetch(request),
),
```

- Test: in `e2e/pwa/pwa.spec.ts`, load the page repeatedly while collection is forced in the worker, and expect no failed `/assets/` request. It must be red on the old line.
- Cost to measure before it ships: 94 loads in 12 s against 109, about 17 ms more per load (one reading each, static server). It may also lose Chromium's stored compiled code for these files. Measure K6 and KI1 before and after.
- Alternative if that is too dear: `event.addRoutes` with source `cache` for `/assets/*`, so no script answers. It loaded (132 loads, 0 lost), but the forcing hardly ran in that variant, so it is not proven; support in other browsers needs a check.
- Until then K6 can go red on any branch. No test or limit needs to change.

## State left

Every server and browser I started is stopped; `git status` is as before. `erp_e2e` was rebuilt (last from main), and `apps/client/dist` of the track was built again (ignored by git). PostgreSQL was already running and still is. Scripts and logs are in this folder.
