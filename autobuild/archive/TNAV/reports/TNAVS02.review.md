No changes needed.

What was checked (diff 0af5f60c..ea0505a2):

- `apps/client/src/router.tsx` `pageChunk`: the import promise is cached, so `use()` gets the same
  promise on every render. A failed import clears the cache, raises `refresh-required` only for a
  chunk error, and rethrows. The route's loader error is drawn by `defaultErrorComponent`
  (`ErrorView`) in the content area, as a `React.lazy` rejection was before. There is no
  `lazyRouteComponent`, so no silent document reload. Each of the five routes keeps
  `isAppHost() ? <NotFound /> : <Page />`. `isAppHost()` is called 18 times at HEAD and 18 times
  now. There is no `fallback={null}`, no pending component and no `pendingMs`, and the header
  comment is unchanged. `beforeLoad`, `redirect`, `hasSession` and the other QNAV.4 code are
  untouched.
- Minor, accepted: in a production build a failed page chunk raises `refresh-required` twice, once
  through `vite:preloadError` and once through the holder. The prompt is a flag, so this is
  harmless. The builder reported it under Deviations.
- `packages/ui/src/layout/app-shell.tsx`: `<Suspense fallback={null}>` sits only around the
  children of `<main>`. No other caller of `AppShell` relies on a suspension reaching a boundary
  above the shell. The `Suspense` uses in the apps are all inside pages.
- `apps/client/src/views/search.tsx`: the result link now uses `inAppHref`. A plain click is still
  prevented and opened through `router.history.push` with the path. A modified click, `target`,
  `download` or another origin is left to the browser.
- Tests:
  - `navigation.test.tsx` uses the real router and the real shell. It covers all five paths,
    written out, in every case. Chunks are held back by gates. Visibility is checked through every
    ancestor (`hidden` and `display: none`, inline and computed). The shell must be the same DOM
    node throughout. The refresh case checks that `reload` is never called and that the prompt is
    visible.
  - `search-links.test.tsx` checks `defaultPrevented` through a `document` listener.
  - The app-shell case checks that the shell is drawn while `main` is empty and that the content
    arrives in the same shell node.
  - All titles match the brief exactly and none are skipped. Nothing was weakened, and TNAVS01's
    test files are unchanged.
- QNAV.3: I re-ran the survey grep. The builder's list covers every hit. The report also has the
  known gap of out-of-scope pages.
- Scope: no frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`). No
  dependency was added and nothing was copied, so `THIRD_PARTY.md` needs no row. `docs/DECISIONS.md`
  only gained lines at its end.
- Commands I ran:
  - `pnpm vitest run` on `navigation.test.tsx`, `search-links.test.tsx`, `app-shell.test.tsx` and
    `device.test.ts`: 21 passed.
  - `pnpm verify`: 706 test files passed, 14 skipped; `verify: ok`, exit 0.
- Not re-run: the bundle, perf, PWA and e2e results. I relied on the builder's report for those
  (shellKb 296.34, nav p95 63.3 ms, PWA 9 passed, e2e 49 passed).
