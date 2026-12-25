# TINB2S13a · The staff Connectors page wraps long host and operation lists

## Outcome

`e2e/admin/connectors.spec.ts` passes again, unchanged. The rows `whatsapp_cloud` and
`meta_messaging` this track added hold long lists; `TableCell` never wraps, so the table became wider
than its container, which then scrolls without keyboard access (axe `scrollable-region-focusable`,
serious, in `en` and `ar-XB`). Found by the acceptance run of 22 December 2026.

In `apps/admin/src/routes/connectors.tsx` the hosts cell and the operations cell get
`className="whitespace-normal"`; format the file with the repository's formatter. That change was
tried and the test passed with it. It repairs an existing page this track's data broke
(`autobuild/RULES.md` rule 16); it is no new UI.

Add one line to `docs/DECISIONS.md`: the cause, the repair, and that a focusable container in
`packages/ui/src/components/ui/table.tsx` would settle it for every table and is left to the UI work.

## Read

- `apps/admin/src/routes/connectors.tsx`; `e2e/admin/connectors.spec.ts`

## Owns

- `apps/admin/src/routes/connectors.tsx`, `docs/DECISIONS.md` (one line)

## Do not change

- `e2e/**`, `packages/**`, `tools/**`, any other page or test.

## Done when

- `pnpm test:e2e e2e/admin/connectors.spec.ts` passes; `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- No full `pnpm verify` here: TINB2S13b runs it on this code.

## For the reviewer

The two cells are the whole change; no test, limit or shared component was touched.
