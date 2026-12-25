# Review of TWEMS05

No behavioural fault found. One comment corrected; no code or test changed.

## Found

1. **Trivial, corrected.** The head comment of `packages/inbox-widget-client/src/input.ts` still named section 1 of `TWEM-wire.md` as the rule without a word about lengths, where that page is wrong (JavaScript `length`). It now says that lengths are code points and points to the lines `contract drift:` of `docs/DECISIONS.md`, as `src/wire.ts` already does. A comment only, so no test.
2. **Trivial, left as it is.** `lengthOf` copies the text into an array, so a very long paste is no longer refused at no cost: 23 ms and about 20 MB for 2 million characters, 250 ms and about 180 MB for 20 million (measured in Node). It is the visitor's own browser and the text is refused all the same.

## Checked

- **The seven differences, against the server's source** (`contract.ts`, `service.ts`, `limits.ts`, `token.ts`, `routes/inbox-widget.ts`, `client-ip.ts`): code points in text, name and `after`; no count without an address; a readable cursor given back while there is no conversation; `content-type` not looked at; any text of 1 to 2,000 characters as an offered token; a name measured before its spaces are joined. Each is what the server does, in the client or the fake as the report says, with its line in `docs/DECISIONS.md`.
- **No case loosened.** The one sample that moved from refused to accepted (1,000 emoji and a letter) is what the server takes; the new bounds stand on both sides (2,000 and 2,001, 80 and 81, 200 and 201). Each of the seven has a `bite:` server of the old kind.
- **The test is real.** Routes, service, database and the per-address limiter are the server's own; only the clock is given. A reply goes through `queueOutbound`, a visitor's message through `ingestStaged`. The constants are compared with the server's exports, the shapes with `WidgetSessionBody` and `WidgetMessageBody`.
- **Drift proof run again**, each of the six changes alone and the file put back from a copy: all six red, with exactly the titles the report names. `git status --porcelain packages/server/src packages/db` prints nothing.
- **Scope:** only owned files; no server source, migration, TINB2 test or helper changed; no frozen contract file changed; no copied code. `pnpm-lock.yaml` (written by hand) is accepted by `pnpm install --frozen-lockfile --offline`.
- **The builder's full run:** the record in `.tmp/twem/TWEMS05.json` says exit 0, 1,561 files, 58,546 tests, nothing red, as the report says. The report has no `outside red` line.
- The plan change for TWEMS08 (no `maxlength` or `value.length` on the text and the name) is right.

## Commands run

After the correction, all exit 0:

- `node autobuild/steps/twem-checks.mjs code TWEMS05` (409 tests in 10 files)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `pnpm test packages/server/test/inbox/widget` (82 tests in 5 files)

No full `pnpm verify`, as `TWEM-verify.md` tells reviewers. The builder's record of the full run is from before the corrected comment.
