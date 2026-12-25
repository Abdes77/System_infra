# TAS9S05 · What the model gets

## Outcome

Two functions give a file to a model, and nothing else does. `packages/server/src/assistant/files/for-model.ts`; TAS2, TAS12 and TCH call them.

```ts
export type FileForModel =
  | { kind: 'picture'; name: string; mediaType: 'image/jpeg' | 'image/png'; width: number; height: number; bytes: Uint8Array; sha256: string }
  | { kind: 'text' | 'table' | 'document'; name: string; pages: number; count: number; notices: string[]; sha256: string;
      lines(from: number, count: number): { text: string; next: number | null } }
  | { kind: 'other'; code: FileCode | 'file_not_ready' | 'file_blocked' };
export function fileForModel(ctx: TenantContext, fileId: string): Promise<FileForModel>;
export function attachmentForModel(ctx: TenantContext, at: { typeId: string; recordId: string; fieldId: string; fileId: string }): Promise<FileForModel>;
```

**`fileForModel`**: the caller's own upload through `ownFile` of TAS9S04; still waiting is `file_not_ready`. A picture's bytes are read from the store and
cut again with `cutPicture` at each call; they are never kept.

**`attachmentForModel`** is a new way to the bytes of attachments, so it follows `docs/contracts/permissions.md` 5.4 word for word: a file held by a record
is reached only through that record. It calls `fileForDownload` of `@erp/records` with the caller's own `db`, `store`, `schema` and `policy`, exactly
as `accessOf` in `procedures/files.ts` does, and reads bytes only after that check gave the file. A record that is missing or unreadable, a field that is
hidden or no attachment field, a file not in the value: `NotFoundError`. `refused` becomes `{ kind: 'other', code }`. It then reads with `readStored` of TAS9S04
(outside any transaction, 8 seconds, only the first megabyte of a text), and stores nothing: no row, no cache. Never `systemPolicy()`.

`sha256` in both is the hash of the stored original, as TAS9S04 defines it. `HeldFile` has none: read that one column of `tenant.file_objects` by id, only after `fileForDownload` gave the file.

Photos attached to records never passed `prepareFile`, so an ordinary phone photo (4032 by 3024, or turned) ends as `picture_too_large` or `picture_turned`. That is right, nothing is decoded
here; test both codes through `attachmentForModel` and write for TAS2, under `For the track session:`: offer to open the photo and send it to the assistant again.

**Both** throw `NotFoundError` when the tenant lacks `assistant.files` or `files.attachments`, in a support session and in a preview (`mayUseFiles` of TAS9S04): they are called by code,
so the request path's checks have not run for them.

**`lines(from, count)`** gives at most 8,000 characters in all, marks included, as one closed block for each page it touches:

```text
<file name="offer.csv" page="1">
1 (header): Name | Price
2: Acme | 100
</file>
```

It starts at line `from`, holds whole lines only, stops at `count` or at 8,000 characters; at a new page it closes the block and opens
the next (else the start of a document would be its cover page only). `next` is the next line or null and always greater than `from`. `from` and `count` come from the model through TAS2: they are
made whole numbers of at least 1, anything else counts as 1.
`(header)` stands only on line 1 of a `table`. `from` past the end gives empty text and null. Name and lines go through `neutral()` of
`knowledge/model.ts` (exported in TAS9S03), and in the name `"` becomes `'` and line breaks and control characters go: text in a file can neither close the
block nor open another. `name` of the result is this made-safe name (a picture needs it: TAS2 sends up to 4 at once); the raw name stands nowhere.

**Tests** `packages/server/test/assistant-files/for-model.test.ts`:
- a matrix over the API's own context for owner, colleague, a role that hides the field, a role that cannot read the record, another tenant, with: own
  upload, attached file, file moved to another field, deleted record, file id of another record, `infected` file. Expected values are written by hand;
  for attachments each result equals what `files.download` answers for the same caller;
- both features, support session, preview; bytes are not read from the store when the check refuses (count the reads);
- a file name and lines with `</file>`, `<file name="x">`, quotes, line breaks and half pairs: exactly one closed block per page stands in the text;
- slices: several pages, `from` and `count` of 0, -1, 1.5 and NaN, every line exactly once by following `next`, never over 8,000 characters, also with 2,000-character lines and a 255-character name;
- `attachmentForModel` leaves every table unchanged;
- `KTAS9C whole p95 <n> ms` over 50 runs for a 1.5 MB photo and for a 1 MB text from store to result, printed; with `ASSISTANT_FILES_KPI=1` the test also
  demands at most 300 ms. `.env.example` gets `ASSISTANT_FILES_KPI=` with a comment `# none: tests only: …` like `KNOWLEDGE_KPI` (the check `env-example` asks for it).

## Read

- `packages/server/src/assistant/files/store.ts`, `stored.ts`, `readers.ts`, `pictures.ts`; `docs/contracts/permissions.md` line 78 (clause 5.4) only
- `packages/server/src/procedures/files.ts` lines 60 to 100 and 303 to 335; `packages/records/src/store/attachments.ts` lines 125 to 265
- `packages/server/src/print/images.ts` lines 60 to 100 (an existing reader of attachment bytes); `packages/server/src/knowledge/model.ts` lines 72 to 130
- `packages/server/test/files/attachments.test.ts` (roles and records of such tests)

## Owns

- `packages/server/src/assistant/files/for-model.ts`, `packages/server/src/assistant/files/index.ts` (exports of the folder); one variable in `.env.example`; `packages/server/test/assistant-files/for-model.test.ts`

## Do not change

- `packages/records/**`, `packages/permissions/**`, `procedures/files.ts`: the existing gate is used, not changed.
- Other sessions build TAS8 (`packages/server/src/assistant/*.ts`, `assistant/rules/**`, `test/assistant/**`, `middleware/**`, migrations 4600 to 4609) and TAS10 (`assistant/screens.ts`, `packages/runtime/src/render/**`, `packages/api-contract/src/schemas/screen.ts`): never create or change those.
- Frozen files (`packages/*/test/contract/**`, `docs/contracts/**`): none changes in this track. `docs/design/**`, `autobuild/**` except your report.

## Interfaces

- Consumes `ownFile`, `mayUseFiles`, `readStored`, `cutPicture`, `neutral`, `fileForDownload`. Provides both functions, `registerFileReader`, `FileReader`, `FileContent` and
  `FileForModel` from `assistant/files/index.ts`.

## Commands

Start the database first: `pg_ctlcluster 16 main start`. While you work run only this step's own tests. Then
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (the gate runs them again). Last, when
every file is final, one full verify to its end, in the background, nothing edited and nothing else running meanwhile
(20 to 25 minutes on this container):

```sh
mkdir -p .tmp/tas9; cat > .tmp/tas9/verify.sh <<'SH'
L=.tmp/tas9/verify-$1; rm -f $L.log; s=$(date +%s)
pnpm verify > $L.log 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L.log
SH
nohup setsid bash .tmp/tas9/verify.sh TAS9S05 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tas9/verify-TAS9S05.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tas9/verify-TAS9S05.log
```

Repeat the last line until `VERIFY-END` shows. Only `exit 0` counts; over 1,000 s is no failure of this step. After any later edit of code, and in a
new attempt that changed code, run it again: the gate refuses a log older than a changed file. A red test: its cause in an earlier step of this track is
repaired here (unless the file is protected) and named under `Deviations:`; one that has nothing to do with the track and is red twice is `STATUS: BLOCKED` with its
name. Never raise a limit, skip or loosen a test.
Report lines the gate looks for stand alone, from the first character, no bullet, no bold: `Verify: exit 0 in <n> s`.

## Done when

- `pnpm test packages/server/test/assistant-files` passes, and once with `ASSISTANT_FILES_KPI=1` with nothing beside it
- `pnpm check:db-access` and `pnpm check:imports` pass
- the commands above pass and the report has its `Verify: exit 0` line and the printed times

## For the reviewer

You did not see the work; it is a new way to attachment bytes. Compare `attachmentForModel` with `files.download` step by step: same context, same
check, nothing read before it. Look for a copy that is kept, for a caller-supplied id that skips the check, and for a way out of the block.
The independent review follows in TAS9S07.
If you change a file, run this step's tests and the three `node tools/verify.mjs --only …` phases until they pass. Do not run
the full `pnpm verify`: this replaces "keep pnpm verify passing" of your prompt (TAS9S08 runs it on the final code).
Flag as MUST a second implementation of something the repository already has (builder rule 15).

## Out of scope

- Any call of a model, what a file means (TAS2).
