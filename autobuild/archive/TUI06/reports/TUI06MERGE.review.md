# Review of the merge of main into TUI06

Verdict: the merge is sound after the small repairs below; no line of code of either side is lost.
**One gate will be red as it stands: the size of the first load, 326.87 kB, is over the track's own limit of 324.35 kB** (finding 1; not repaired).

Base `f4948a84c`, track `a891d40c5`, main `8a8fd3a7b`, result `4221a9a81`. The changes are in the working tree, not committed.

## Read

- The 37 files both sides changed, each against both parents: a comparison of line counts by script, then the overlapping places by eye. Catalogs (en, ar-XB) and `block-catalogue.json` compared three ways as JSON: 3,800 keys, the union of both sides, no key twice. Files only one side changed equal that side.
- By meaning: routes, menu entries and page data of the client; the runtime provider, cache and keys; the standard blocks; the settings form of the builder; the assistant's screen references; the seed, the gallery, `suites.json`, the e2e files.

## Found

1. **First load (K6), open.** Built with `vite build` and summed with `buildReport`: main alone 323.38 kB (recorded: 323.35), track alone 321.21 (recorded: the same), merged **326.87**. The hard limit of 350 holds; the track's "at most 1 kB over main" (324.35) does not, by 2.5 kB. Cause: each side got `"sideEffects": false` in `packages/blocks` on its own. It saves the track 6.07 kB and main 4.13 kB, and in the track it hid what the track adds. Main now has the line too, so the track's additions show: `data-in-pages` 1.72 kB, `AppRuntime` 0.46, `RuntimeDataProvider` 0.42, the stylesheet 0.36, `cache` 0.15, the rest small. No module is in the first load that was in neither parent's. Not repaired: it is the track's own content, not a fault of the join, and needs a decision on what to load later. First place to look: `apps/client/src/views/settings/data-in-pages.tsx`, which the router imports at the start.
2. `apps/client/src/router.tsx`: an import (`useTranslation`) came back that the track had moved away with its only use. Repaired.
3. `docs/BLOCKS.md`: the sentence with the standard set stood there in both versions, one after the other. Repaired: 15 blocks.
4. `docs/OPEN_QUESTIONS.md`: a comma lost between two questions. `docs/ARCHITECTURE.md`, `docs/HOWTO.md`: the blank line before the track's heading lost. Repaired.
5. In order: every route, block, catalogue entry and access member is registered once. Main's three blocks are in the catalogue and need no screen references (the list of block types with references is closed and does not hold them). Main's inbox and meetings keys carry workspace and user, and kept texts are dropped when another user signs in. The `['connections']` entry is shared by three screens with the same call and shape.

## The red test (part A)

The six lines are harmless. `memo(function …)` only wraps a component. The three `let` get a first value on import and are read and changed only by functions of their own module. In a build with source maps each of the modules is in exactly one chunk, and no module under `packages/` is in two, so the list and the conversation share one `opened`.

`tools/bundle/test/blocks-side-effects.test.ts`:

- `memo(` directly followed by `function` is read as that function; `memo(register('x'))` stays an effect, on one line and on several.
- The three `let` are allowed as exact lines, each in its own file only. `let count = 0;` elsewhere stays an effect. A new test holds this, and that each listed line still exists.
- The self-test got more cases and lost none.

Planted and taken out again: a listener and a `let count = 0;` in `src/inbox/opened.ts`, `memo(clockOf('en') as never)` in `MessageItem.tsx`. Each turned "no module does anything" red with its own line.

The only other test file changed is `apps/client/test/page-data-chunks.test.tsx`: a comment, "six pages" is now "seven". No test was added for findings 2 to 4: they are an unused import and text.

## Run

- `pnpm test` on the tests of client, blocks, builder, runtime, i18n, print, ui, `tools/bundle`, `tools/ai`, `tools/seed`, the CRM templates and the server's packs, money, assistant and finance: 408 files, 7,522 tests, all passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm install --frozen-lockfile --lockfile-only --offline`: the lockfile fits.

## Not checked

- No browser test, no `kpi:` command, no full verify. The navigation time of K6 was not measured.
- The rest of the server's tests; the server files only main changed were compared, not reviewed.
- Whether main's dialogs return the focus as the track's do; they have their own handling.

## Faults of main (not repaired)

- `apps/client/src/views/settings/scheduling.tsx`, `save()`: after a conflict it reads and may send a second `set` without asking whether the same user is still signed in, so that save could go out in the next user's name. Late answers there (`cache`, `cacheCalendly`) and in `scheduling/Calendly.tsx:79` are written to the cache without that question too. Read in the code, not reproduced. The track's rule for this is `ownCache(queryClient)` and `mine()` (`docs/HOWTO.md`).
- `docs/OPEN_QUESTIONS.md`, line 11: the count and the list leave out C41-1.
