# Plan review of track TNAV2

Completeness critic ran on opus at high instead of fable (owner, 9 December 2026).

Before relying on TanStack behaviour, the planner read the installed source:

- `@tanstack/router-core` 1.172.0, `src/load-client.ts`:
  - `createLoaderTask`: a cached success match reloads in the background unless the reload is
    blocking;
  - the commit's cache loop: a match with a loader is kept only while `now - updatedAt < gcTime`,
    default 300 000 ms, so `gcTime: 0` caches nothing;
  - `offerPending`: a pending component only when one is set, after `pendingMs`; the router
    defaults are 1000 ms and `pendingMinMs` 500.
- `@tanstack/query-core` 5.108.5:
  - `ensureQueryData` does not refetch stale data unless `revalidateIfStale`, and then does not
    await it;
  - `shouldLoadOnMount` refetches an errored query without data unless `retryOnMount: false`;
  - `fetchState` clears the error while fetching.
- Radix Tabs switches on `mousedown` and on focus.
- Vitest's factory-mock proxy has only a `get` trap, so `in` is safe on a mocked module.

## Round 1

| # | Finding | Verdict |
| --- | --- | --- |
| D1 | Pending component after the router's delay | Applied. A client route whose page has a loading text gets a `pendingComponent` drawing that same text (same key, element and classes), at the router's default delays. Admin pages have no loading text, so they get none (it would be new UI). The added-line guard and the pending grep now forbid only `pendingMs`/`pendingMinMs` (any setting, which covers 0 and lowered values), ignoring comment lines and tests. The "no pending component" DECISIONS line, its check word and the UI_DEFERRED line are dropped. S02 has a case for "only after the router's pending delay"; the other tests release their gates within the delay. |
| D2 | FABLE_OWED | Applied: no lines. Loaders call only procedures the pages already call, the server enforces permissions, and no authorization code changes (proved by the QNAV2.2 checks), so these are not Fable-class reviews. The opus reviews at high stay. |
| 1 | A second visit commits at once with stale or no data | Applied, confirmed in router-core (above). Rule 1 in S01 ("The rules"): `gcTime: 0` on every route with a data loader, so every visit waits for its loader. S02 hands the draft over one-shot from the loader run that just finished, never through `loaderData`. New grepped cases in S01, S03 and S04: `waits again for the data on a second visit`. In S02: `waits again for a fresh draft on a second visit and never shows the previous one`. S01 records the rule in DECISIONS. |
| 2 | An UNAUTHENTICATED answer in a cold-start loader reaches no listener | Applied. Rule 3: on `UNAUTHENTICATED` the loader removes that query from the cache (S02: leaves the hand-off slot empty), so the page asks again once `Root` listens. The S01 claim is corrected (it holds only for in-app navigation). New grepped case in S01 to S04: `sends a cold start to the sign-in page when …`. |
| 3 | S02: "never fetch me" contradicts `tenantSource().load()` | Applied. The loader decides only from the cached `me`. The draft load's own `api.me.get()` is allowed because it runs after the decision, as today. `grantsNow` must not be edited. The once-test counts `builder.draftGet` once and `me.get` no more often than today. |
| 4 | Holder module | Applied. S02 must move `pageChunk` to `apps/client/src/page-chunk.tsx` (outside `pwa/`). S03 and S04 own it. S04 may extend it backward-compatibly only. |
| 5 | S05 early stop | Applied. Any failed command, including the gate's (timed e2e, the 2,100 s cap, `kpi:k6 --gate`, PWA), with an empty code diff means BLOCKED at once, quoting the failure. |
| 6 | Freshness | Applied as rule 2 in S01. The loader awaits fresh data (`prefetchQuery`, or `fetchQuery` in a catch) and the page's use site says `refetchOnMount: false`. Recorded once by S01. |
| 7 | `retryOnMount: false` on tabs makes errors stick | Applied as rule 4. Only page-level queries use `retryOnMount: false`. Tabs (admin plan and billing, email domains) keep the default and ask again when reopened; the email domains tab also has `refetchOnMount: false`. Cases: `asks again when a tab is reopened after an error` (S01) and `asks again when the email domains tab is reopened after an error` (S04). |
| 8 | S02 failed draft goes back to loading | Applied. `DraftSource` gets `initialError`, so the store starts `failed`. The error case asserts no loading text and one `draftGet`. New store case: `starts failed with a preloaded load error and loads nothing on mount`. |
| 9 | S02 test against a mock | Applied. The real `@erp/builder` is used with only its import gated (`vi.doMock` plus `vi.importActual`). New case: `hands the preloaded draft over once under StrictMode`. S04 uses the same technique for the page modules. |
| 10 | Vitest mocks throw on missing exports | Applied in S04: the holder tests with `'loadData' in mod` / `Reflect.has` and never reads a missing export (confirmed in vitest's mock proxy). |
| 11 | Builders cannot see their checks | Applied. Every Done-when says to run the step's `checks` (except the browser suites) before reporting, with a `node -e` line that prints them. S01's Done-when holds the QNAV2.2 guard and the pending grep verbatim. S01 says which lines count: lines starting with `//`, `*` or `/*` do not. |
| 12 | Guard misses untracked files | Applied. The guard also greps `git ls-files --others --exclude-standard` over the six folders, listed explicitly (no brace expansion), tests and comment lines excluded. Tried in a scratch clone: it catches a new file calling `isAppHost()` and passes a comment. |
| 13 | S01 forbidden/not-found per page | Applied. A table of failing call and expected text: FORBIDDEN for the two staff pages only, `billingTab.failed` for the billing tab, `tenant.notFound` for the tenant. That case no longer loops over all six. |
| 14 | Radix tabs switch on mousedown | Applied in S01 (confirmed in `@radix-ui/react-tabs`). |
| 15 | Tenant loader waits for three requests | Rejected: the spec lists the plan and billing tabs as pages that must never draw empty, and a tab opened before unawaited data arrives would draw `null`. The three reads run in parallel, so the wait is the slowest of three small reads, not their sum. S01 records the cost in DECISIONS. |
| 16 | Shared 1 kB shell budget | Applied. Ceilings: S02 at most 298.25 kB, S03 at most 298.55 kB, S04 and S05 at most 298.79 kB (checks and K6 `how`). S02 and S03 report `shellKb`. If S04 is over and its own additions are not the cause, it reports BLOCKED with each step's growth. |
| 17 | S05 timed e2e | Applied. `kpi:k6 --gate` runs before the full suite. Check A runs the suite, writes the seconds to `.tmp/tnav2-e2e-seconds` and exits with the suite's code. Check B reads the file and requires at most 2,100 s (tried: 2200 fails, 1900 passes). K6 is said to take about 2 minutes. |
| 18 | S02 e2e subset | Applied: added `admin/overrides`, `builder-schema`, `builder-theme`, `builder-many-roles`, `extras/puck` and `a11y/role-apps` (all exist); timeout raised to 3,300 s. |
| 19 | `pnpm verify` takes 12 to 14 minutes | Applied. Every Done-when says to run it in the background and wait. The new test files load the router once per test, and each report gives the file's duration. |
| 20 | S05: `/` and `/p/` are not "unchanged and fine" | Applied. Both are recorded as left under QNAV2.2 with reasons: `home.tsx` line 24 would need a `redirect(`; `/p/` blocks show their own loading texts, take data only through the `@erp/blocks` hooks, and the runtime is protected. There is a `- TNAV2S05:` DECISIONS line (its check now greps `/p/` instead of `pending component`), and the BUILD_REPORT check keeps `/` and `/p/`. |

## Planner's notes

- `models` is `["haiku","sonnet","opus"]`: the owner bars every agent on fable, and `ab.mjs`'s
  retry ladder would run attempt 4 on fable if it were listed (as in TNAV, T14P, TK3, TOBS).
- Five steps instead of the outline's three:
  - the six admin pages (S01, which also fixes "The rules");
  - the builder as client exemplar (S02: chunk, draft, store, holder move);
  - four shell-chunk pages on sonnet following it (S03);
  - five lazy-chunk pages with the K6 and protected-test constraints (S04);
  - acceptance (S05).
- QNAV2.2 is guarded by commands, which the planner ran in a scratch clone. Every
  `beforeLoad` block and `hasSession` of both routers must equal HEAD. No removed or changed line
  may name guard or refusal code. No added line, and no new file, may name `beforeLoad`,
  `redirect(`, `hasSession`, `isAppHost`, `pendingMs` or `pendingMinMs`. The `isAppHost()` count
  is unchanged. TNAV's guard pathspec `'apps/*/src'` matches no file in git; this plan names the
  folders explicitly.
- Loaders read `me` only from the cache that `beforeLoad` filled and copy each page's own check
  without moving it. S01 to S04 each get an opus review at high by an agent that did not see the
  work, and each brief says what that reviewer checks. No FABLE_OWED lines (D2).
- K6 baseline: `main` reads 57 ms and 297.79 kB (`autobuild/kpi.json` at the plan commit). The
  shell ceiling is staged (finding 16); navigation p95 85.5 ms is reported, not gated.

## Warnings left

- "no step of kind harden": accepted. This is a repair of page loading with no new data,
  procedure or permission. QNAV2.2 is guarded by the commands above in S01 to S04 and by the
  opus reviews at high.
- "brief is over 140 lines" (TNAV2S01, TNAV2S02, TNAV2S05): accepted. The extra lines are the
  round-1 additions, which are not more work. S01 carries the shared rules and the verbatim guard
  commands (finding 11). S02 carries the hand-off and StrictMode detail (findings 1, 3, 8, 9). S05
  carries the retry and `/`, `/p/` instructions (findings 5, 20). Splitting any of them would put
  the same decisions in two briefs.
