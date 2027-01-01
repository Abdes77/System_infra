# TIMPUS06 · Progress, and a page to look at

## Outcome

The person sees how far a reading is and what was left out, and can look at the page, or the place on it, that a value came from. The
drawing itself is behind one function that TIMPUS10 joins to the real one.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/SPEC.md Q40.476; autobuild/CORRECTIONS.md 1, 4, 5; docs/design/part-40-documents.md section 4 (`status`, `page`), section 5 case 9; docs/design/part-40.md 15.4 ("Send a hostile picture")
- packages/server/src/intake/{document-reader,document-store,document-confirm}.ts; `ownProject` and `ownRun` in store.ts; packages/server/src/procedures/intake/documents.ts; packages/server/src/images/header.ts (`readHeader`)
- `countRequest` in packages/server/src/auth/rate-limit.ts and `countDailyKey` in ai-limit.ts, which uses it

## Owns

- packages/server/src/intake/document-page.ts (new: `pageWithReader` and what the procedure needs), `document-store.ts`; procedures/intake/documents.ts, contract/intake/documents.ts, assistant/rules/intake.ts
- packages/server/test/intake/{document-page.test.ts,document-status.test.ts} (new), `document-stand-in.ts`; isolation-inputs/intake.ts; billing-stage/matrix.test.ts; docs/ARCHITECTURE.md

## Do not change

- As TIMPU-common.md says; `images/header.ts` and `auth/rate-limit.ts`

## Interfaces

- `status { projectId, runId }` of a run of kind `extract` only, from the run itself (TIMPUS05), so that the first of two readings of one document still answers its own numbers: pieces done, total and unread, rows, tokens used, `state: 'running' | 'done' | 'stopped'`, `code`; and what the person must be told of the document: unread pages with why, the count of unused lines, marked text left out by page, and the notice `bodies_differ` (nothing was left out for it). Numbers and codes only.
- `page { projectId, sourceId, page, box? }` → `{ mediaType: 'image/jpeg', data (base64), width, height }`. In this order: `ownProject`, the source is of the project, was scanned clean and is a PDF or a picture (`CONFLICT` `no_page`; also for `already_read` and after an erasure), page and box inside the document as read (`VALIDATION`), the rate, a free place, the bytes, the port.
- `pageWithReader({ bytes, page, box?, signal })` is the only caller of the port's `draw`. Whole page: `cut: 'whole'`, its one piece. A place: `cut: 'none'`, `places: [{ box, margin }]`, its one picture. Whatever the answer holds besides, or a page that was not asked for, is `page_unreadable`. The picture is taken only when `readHeader` calls it a JPEG of the stated
  size, and at most 600,000 bytes: a larger one is asked for once more at a smaller `width`, then `page_unreadable`. No decoding, no second encoding, no `sharp`, no `@jsquash`; `cutBands`, `wholeImage` and `cropPlace` are not used, in tests neither.
- `hiddenText` of the answer (`none`, `some`, `unknown`; TIMPUR's Q40.715, `unknown` for a long time yet) does not stop a page shown to a person: it rules only what goes to a model, and this step sends nothing to one. The comment of `pageWithReader` says so.
- No reader, or away: `CONFLICT` `reader_unavailable`. At most two drawings at a time in one process (others: `CONFLICT` `page_busy` with a wait in seconds, never a queue without end) and 60 calls a minute for a person across servers, answered the way this API answers a rate. Nothing is stored or logged; `Cache-Control: no-store` holds for every
  answer already (`middleware/rpc.ts`): a test looks at it. The call ends with the request (`signal`) and after 14 s.

## Done when

- `timpu-gate.mjs tests packages/server/test/intake/document-page.test.ts packages/server/test/intake/document-status.test.ts` passes, all with the stand-in's prepared pictures: a PDF page, a place on it, a photo; page 0, one past the end, a box outside or turned round; a Word file; a file not scanned or infected (port never called); a third drawing at once;
  the 61st call; no reader; a reader that answers a PNG, a truncated JPEG, another size or page, two pictures for one, 601 kB once and always, late, twice; `status` for every ending of TIMPUS05, and of the first of two runs
- `timpu-gate.mjs tests packages/api-contract packages/server/test/billing-stage packages/server/test/assistant/parity.test.ts packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/intake.test.ts` passes
- `node autobuild/steps/timpu-gate.mjs outside`, `fences` and `phases` exit 0
- The report holds `Frozen:`, and under `Not verified:` that no real page was drawn (TIMPUS10)

## Out of scope

- The real drawing (TIMPUS10); the places in the preview (TIMPUS11); a change of `packages/intake-docs`.
