# Plan review of track TNAV

Three read-only critics on opus at high reviewed the plan: completeness, step design, and model
and cost. Fable is barred until the owner says otherwise (`autobuild/CHAIN.md`, "Fable reviews
wait for the owner"), so the completeness critic also ran on opus. Round 1 is below. After it,
`node autobuild/ab.mjs validate` reports `valid` with 0 errors.

## Round 1

| # | Finding | Verdict |
| --- | --- | --- |
| 1 | `models` should not include fable, or the retry ladder reaches it | Applied: `["haiku","sonnet","opus"]`, as T14P, TK3, TOBS. This departs from CHAIN step 3 ("the four tiers") because the owner bars fable (9 December 2026). |
| 2 | TNAVS03 retries and the duplicate long runs cost too much | Applied: on a retry with no code change the builder reports BLOCKED at once and reuses `.tmp/tnav-*`. It does not run the full e2e (the gate does) and runs K6 once. The committed `kpi.json` is the gate's run. The 87.2 ms "not worse" line is reported, not gated (PLANNING section 11); the gate prints navP95Ms against it. |
| 3 | Vitest re-runs in the checks duplicate verify; skipped cases go unnoticed | Applied: the checks run only the TNAV test files, plus a grep that refuses `.skip`, `.todo`, `.only`, `.fails`, `xit` and `xdescribe` in them. |
| 4 | Source paths in the briefs are wrong | Applied: `apps/client/node_modules/@tanstack/react-router/src/…`, router-core 1.172.0 `router.ts` `navigate` (about lines 2366-2400), and `history.push` in client `shell.tsx` (about lines 64 and 113). The root `Outlet` Suspense is at `Match.tsx` lines 319-325 as installed, not 335-345; the brief cites the measured lines. |
| 5 | TNAVS01 e2e subset misses client specs that go through `RuntimeShell` | Applied: added `skeleton`, `crm`, `rtl`, `home`; timeout 1500 s. |
| 6 | The phone sidebar sheet stays open after an in-app click | Applied: `AppShell` calls `useSidebar().setOpenMobile(false)` after `onNavigate`. `RuntimeShell` passes its `/p/` navigation as `onNavigate` too. New case `closes the mobile sidebar after an in-app click`, checked by title. |
| 7 | `RuntimeShell` compares the raw href; server paths must never be routed | Applied: `RuntimeShell` tests the resolved path for `/p/`, with the new case `opens an absolute same-origin page link in the app`. `inAppHref` callers never route `/api/` or other server paths. The QNAV.3 text-block line in TNAVS02 is updated to match. |
| 8 | happy-dom 21 follows an unprevented anchor click | Applied: the briefs prescribe a bubbling `document` listener that records `defaultPrevented` and then prevents; `afterEach` resets the URL with `history.replaceState`; assertions use `onNavigate` and the recorded flag. |
| 9 | Navigation cases must cover all five lazy pages, check real visibility, and go away and back | Applied: all five paths, a visibility assertion, the case `keeps the shell and the page when going to a lazy page, away and back`, and a check that greps each `/settings/<page>` in the test file. |
| 10 | The loader must call `preload?.()`; the `isAppHost()` choice must stay | Applied: only a loader (calling `X.preload?.()` on an `Object.assign` wrapper, or awaiting the page's own `import()`). The "component is the lazy component itself" option is removed. Checks: `isAppHost()` count is at least 18 and equals HEAD. New case `shows NotFound for a settings page on the app host`. |
| 11 | No pending component or `pendingMs` on either router | Applied: in the brief, and a check greps both routers. |
| 12 | The QNAV.4 guard should cover more paths and ignore comment lines | Applied: the check reads `git diff -U0 HEAD` over `apps/*/src`, `packages/{runtime,ui,blocks}/src`, test files excluded and comment lines dropped. The planner ran it: it ignores a comment and a test edit, and catches a code line naming `grants`. The brief says to leave `router.tsx`'s header comment unchanged. |
| 13 | A failed chunk in a loader must still raise `refresh-required` | Applied: in the brief (`lazyRouteComponent` swallows import errors in `preload`, and reloads the document once at render on a missing module), with the case `raises refresh-required when a page chunk cannot be loaded`. `pnpm test:pwa` passed at HEAD (9 tests, 30 s; planner's run), so it is a check of TNAVS03 and also of TNAVS02, where it is cheap and nearer the change. |
| 14 | TNAVS02 e2e subset is too narrow | Applied: added `signin`, `nonpayment`, `seats`, `builder-roles` and the a11y specs `email-settings`, `connections`, `org-units`, `admin`; timeout 1800 s. |
| 15 | TNAVS02 has no navigation-speed check | Applied: `pnpm test:perf`, then `parseResult` and `k6Reading` from `tools/kpi/k6.mjs`, requiring navigation p95 at most 150 ms. It does not run `kpi:k6`. |
| 16 | The QNAV.3 report is not checked | Applied: a check requires `autobuild/reports/TNAVS02.md` to name `search.tsx`, `RuntimeShell`, `isSafeHref`, `window.location.assign` and `known gap`. |
| 17 | Pages that render nothing until their data arrives | Applied: out of scope, with a note added to `autobuild/SPEC.md` and the list in TNAVS02 (admin `if (!data) return null` pages, client loading-text pages; loaders there would sit beside `beforeLoad`, a QNAV.4 risk). TNAVS03 records it as a known gap in BUILD_REPORT and in a DECISIONS line (checked). |
| 18 | The ARCHITECTURE check requires all three terms on one line | Applied: the check now looks for them across all added lines together. |
| 19 | DECISIONS should allow more than one TNAVS03 line | Applied: at least one `- TNAVS03:` line names `K6` and one names `known gap`. |
| 20 | The full e2e run is not timed against its cap | Applied: the gate times it and fails above 2,100 s. It uses `date +%s`, because the checks run under `sh` (dash), which has no `$SECONDS`. BUILD_REPORT gets a row saying the gate ran it. |
| 21 | KNAV.1 misses the client sidebar proof | Applied: `packages/runtime/test/render/nav.test.tsx` added to the KNAV.1 `how`, to TNAVS03 item 1 and to the KPI_LOG row. |

## Warnings left

- "no step of kind harden": accepted. This is a three-step repair of navigation behaviour, with
  no new data, procedure or permission. QNAV.4 (no change to sign-in, host rules or permissions)
  is guarded by a diff check in TNAVS01 and TNAVS02, by the opus reviews at high, and by the
  instruction to stop with BLOCKED when a change there seems needed. Such a change would get the
  independent review of `docs/REQUIREMENTS.md` section 12.

Completeness critic ran on opus at high instead of fable (owner, 9 December 2026: no fable agent until the owner says so).
