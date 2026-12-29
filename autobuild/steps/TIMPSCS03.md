# TIMPSCS03 · General parts: `FileDrop`, `StepNav`, sending a file

## Outcome

Any screen can take several files by dropping or choosing them, show numbered steps, and send a file with its progress and a cancel. The first load is measured before anything of the page exists.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md section 4 (the two new parts), section 6 (first load), Q40.722, Q40.723
- packages/ui/src/index.ts, components/, layout/page-actions.tsx, components/ui/tabs.tsx; packages/ui/test/progress.test.tsx; tools/bundle/test/ui-side-effects.test.ts
- packages/runtime/src/assistant/files.ts, packages/runtime/src/index.ts (`loadAssistantFiles`), packages/runtime/test/assistant/files.test.ts
- tools/kpi/k6.mjs, the last K6 rows of docs/KPI_LOG.md

## Owns

- packages/ui/src/components/file-drop.tsx, step-nav.tsx (new), packages/ui/src/index.ts (their exports); packages/ui/test/file-drop.test.tsx, step-nav.test.tsx (new)
- packages/runtime/src/files/send.ts (new), packages/runtime/src/assistant/files.ts, packages/runtime/src/index.ts (one loader); packages/runtime/test/files/send.test.ts (new)
- docs/KPI_LOG.md and autobuild/kpi.json, by the tool only

## Do not change

- `packages/server`, `packages/api-contract`, `packages/intake`. packages/runtime/test/assistant/files.test.ts stays as it is and green.

## Interfaces

**First of all**, before any change: `K6_STEP=TIMPSCS03 pnpm kpi:k6 --gate`, in the background, nothing heavy beside it. The first load of that row is the base of the track; the gate's `load` and `chunks` compare with it. Its navigation time is only said. Do not measure again under this name.

**`FileDrop`** (`@erp/ui`): `{ accept: readonly string[], multiple?, disabled?, texts: { title, hint, choose, … }, onFiles(files: File[]) }`. A real button and a hidden file input, so keyboard and screen reader need no drop; dragging over is shown and said; a drop of a folder or of text gives no file.
It judges nothing: extension, size and number are the caller's rules, so a wrong file still reaches `onFiles` and can be named. No text of its own, no name of a module.

**`StepNav`** (`@erp/ui`): `{ label, steps: { key, label, state: 'done' | 'current' | 'open', render?: link props }[] }`: an ordered list of links in a `nav`, exactly one `aria-current="step"`, done ones marked with an icon and a word for screen readers, a step without an address as plain text. The link component is passed in, as other parts of the package do. Narrow: it wraps or scrolls inside itself, never the page.

**`send.ts`** (`@erp/runtime`, reached only through `loadFileSending()` beside `loadAssistantFiles`): `sha256Hex(blob, signal?)`, `putFile({ url, method, headers, body, onProgress?(sentBytes), signal? }): Promise<void>` on `XMLHttpRequest` (`fetch` tells no progress).
Errors: `SendError` with `code: 'cancelled' | 'refused' | 'network'` and `status`; **never the address, a header or the hash in a message**. `assistant/files.ts` uses both functions and keeps its behaviour and its error text; its tests do not change.

## Done when

- `pnpm test packages/ui/test packages/runtime/test/files packages/runtime/test/assistant tools/bundle/test` passes; tests for: several files dropped and chosen, disabled, keyboard; one `aria-current`; progress in order, cancel in the middle, a refusal without the address in message, stack or log
- `node autobuild/steps/timpsc-gate.mjs load TIMPSCS03` passes (the row is there)
- `pnpm bundle:report`: neither part nor `send.ts` in the shell; `First load:` in the report gives the row's figure and this one (at most 0.3 kB apart)
- typecheck, lint, check pass; the gate's `owns TIMPSCS03`, `untouched` pass
- **This step has its own full run**: report first, then `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS03 --detach`, and end
- Reviewer's faults, each red: the address in an error; progress after a cancel; two current steps; the input not reachable by keyboard

## Out of scope

- Which files an import takes, three at a time, "Try again" (S05). `ImportDialog` and `ThemeEditor` keep their inputs.
