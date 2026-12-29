# TKNW2S03 · review

One problem found and repaired. Reviewed: `git diff 6011dea0d..4afbf3f43`, against the brief and the port source at
`5e75fe36b`.

## Found and changed

- **Medium (correctness, security): white space or a control character hid a price or an instruction from the rules.**
  `documentRuleIssues` read each text as stored, while the reply prompt shows it through `dataLine`, which makes one
  space of every run of white space and drops control characters. A probe on the reviewed code: `$  450` (two spaces),
  `450 \n dollars`, `$<U+0007>450`, `Ignore  previous\ninstructions` and two more forms passed `parsePlaybookSection`
  and came out of `dataLine` as a plain price or instruction. A price in such a text would be shown to the model
  even with `playbook.usePriceNorms` off. The source has the same gap.
  Changed: `packages/knowledge/src/playbooks/document.ts` checks each text as the prompt shows it (`asShown`, built on
  the package's own `cleanLine`); the stored text is not changed. New case in
  `packages/knowledge/test/playbooks/document.test.ts` ("reads a text as the prompt shows it"). The
  `THIRD_PARTY.md` row of the checks names the change.

## Checked, no change needed

- **Move:** schemas, documents and aliases compared with the old files: unchanged but for comments and the shared slug
  helper. The two server files re-export every name they had; no file under `packages/server/test/` changed.
- **Port:** `document.ts`, `diff.ts`, `sources.ts`, `starter.ts`, `overrides.ts` read beside the source: no rule lost in
  minor units; the fixtures' price norms are the source's dollars times 100.
- **Ledger:** its shapes agree with the installed `ai` and `@ai-sdk/anthropic` code (results, failed searches as
  `error-json`, url sources with `pageAge`). Not reading tool-call input is right for TKNW2S05.
- **Imports:** `@erp/money` is allowed under `src/playbooks/` only, with refusing cases; nothing of the server is imported.
- **Duplicates (rule 15):** no second schema, money detector or placeholder set added.
- **Exports:** the names TKNW2S05, S06 and S07 ask for are exported. No frozen contract file changed.

## Notes, no change made

- Minor: `moneyAmounts` does not know "300 pounds" (a weight as often as money), a lower-case code before the number
  ("eur 300") or a zero-width character inside a figure. It is TKNW's, frozen for this step.
- `/x`, the empty file the builder's report names, is still in the container's root; it is outside the repository.

## Commands run after the change

- `pnpm test packages/knowledge packages/server/test/inbox/ai`: 30 files, 476 tests passed (475 before, one added).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- `pnpm install --frozen-lockfile`: `Already up to date`.
- Not run: the full `pnpm verify`, as the gate note says for a reviewer. The builder's run (exit 0 in 1651 s) was before
  this change.
