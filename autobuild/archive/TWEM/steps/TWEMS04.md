# TWEMS04 · The script: `pnpm build:widget`

## Outcome

`pnpm build:widget` writes one minified script for a customer's website that defines `window.VanyreWidget` with `createClient` and nothing else (KW2:
at most 15 KiB gzipped). No route serves it yet; that comes with the screen.

**Group A.** Needs nothing of TINB2 in the tree: it bundles this package only and runs the script in an empty JavaScript context.

## Read

- autobuild/steps/TWEM-common.md and TWEM-verify.md (its part for builders)
- packages/inbox-widget-client/src/{index,client,ports}.ts
- port source `bundler/bundle.ts`, `bundler/write.ts`, `bundler/bundle.test.ts`
- tools/build/functions.mjs, lines 1 to 45 and its command at the end (how a tool here uses the installed `esbuild`); tools/build/test/functions.test.ts, lines 1 to 40
- tools/checks/egress-allow.json

## Owns

- packages/inbox-widget-client/src/browser.ts, tools/build/widget.mjs, tools/build/test/widget.test.ts, package.json (the script `build:widget`),
  tools/checks/egress-allow.json (one entry, `packages/inbox-widget-client/src/browser.ts`), the tests of TWEMS01 that name `src/browser.ts` as the exempt file, THIRD_PARTY.md (rows), docs/DECISIONS.md (lines), autobuild/FINDINGS.md (only as TWEM-verify.md says)

## Do not change

- pnpm-workspace.yaml and pnpm-lock.yaml: `esbuild` 0.28.2 (MIT) is already a pinned development dependency of the root; add none
- packages/server, packages/db, apps, templates, e2e, autobuild/steps/twem-checks.mjs; the client's behaviour

## Rules

- `src/browser.ts` exports only `createClient({ baseUrl, key })`: `createWidgetClient` with the page's `localStorage` (reading the property itself can throw: then a storage in memory), `fetch` called with the right
  `this`, the page's timers, `Date.now` as the clock (`performance.now()` alone can stand still while a laptop sleeps; the client copes with a clock that is set back) and its random numbers. It is the only file of the package that names a global. It starts nothing by itself: loading the script makes no request.
- `tools/build/widget.mjs`: exports `bundleWidget()` (`code`, `rawBytes`, `gzipBytes`, `sha256`, no file written) and, as a command, writes `packages/inbox-widget-client/dist/widget.js` (`dist/` is git-ignored: nothing generated is committed) and prints
  `KW2: <n> bytes gzipped of 15360`; over the budget it exits 1. esbuild: `format: 'iife'`, `globalName: 'VanyreWidget'`, `platform: 'browser'`, `target: ['es2022']`, `minify`, `legalComments: 'none'`. This was tried: the script adds exactly the one global with the one member.
- Raw and gzip sizes are measured with `gzipSync(code, { level: 9 })`.
- The egress check stays as it is for every other file: one allow entry with its reason (runs in the visitor's browser and calls only the given API), never a new browser package.

## Done when

- `pnpm build:widget` exits 0 and prints the KW2 line
- `pnpm test tools/build/test/widget.test.ts` passes, with these tags in the titles: `bundle-size:`, `bundle-one-global:` (`node:vm`, the global names before and after), `bundle-only-create-client:`, `bundle-runs:` (in that context with fakes: start, send and one list against the fake server through `browserFetch`),
  `bundle-quiet:` (loading calls nothing), `bundle-no-storage:` (a `localStorage` that throws), `bundle-self-contained:` (no import, `require(`, `eval`, `innerHTML`, `document`), `bundle-same-twice:`
- `node tools/checks/egress-only.mjs` and `pnpm check:licences` exit 0
- `node autobuild/steps/twem-checks.mjs code TWEMS04` exits 0
- this step closes group A: the package's parts fit together (exports, both entries, no leftover) and the report has `Plan changes needed: pause until main with TINB2 is merged, then compare TWEMS05 to TWEMS08 with the code (autobuild/PLAN_REVIEW.md, "The pause")`, plus anything group B should know
- the report has the lines `KW2:` with the size, `Copied files:` and the `Verify:` line or lines of TWEM-verify.md

## Out of scope

- A route or a CDN for the script, an embed snippet, a version in the address (with the screen)
