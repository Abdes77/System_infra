# Counting lost loads (main's service worker)

From the root of the repository, with a production build in `apps/client/dist` (`pnpm bundle:report` builds it):

1. A copy of the build with the forcing in front of the worker: `cp -r apps/client/dist /tmp/dist-gc && cat autobuild/handoff/TUI05/blank-page/force-gc.js apps/client/dist/sw.js > /tmp/dist-gc/sw.js`
2. Serve it: `node autobuild/handoff/TUI05/blank-page/stat.mjs 4801=/tmp/dist-gc` (any `<port>=<folder>` pairs; `/api` answers 401), in the background.
3. Count: `GC=1 node autobuild/handoff/TUI05/blank-page/st.mjs gc 4801 60 allow` (label, port, seconds, `block` for no worker). It prints loads, `failed` (loads with a lost file) and `blank`; `st.jsonl` in the working directory lists them. Without `GC=1` nothing is forced.

As it was: main 28 of 135 loads lost a file; with the body read whole first 0 of 339. REPORT.md says the rest.
