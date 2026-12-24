STATUS: DONE

# TKNW2S03 · Playbook documents in `@erp/knowledge/playbooks`

Verify: exit 0 in 1651 s

## Done when

- **One full `pnpm verify` exits 0**: run once by `autobuild/steps/tknw2-gate.md`; `.tmp/TKNW2S03-verify.log` ends
  `Test Files 1506 passed | 26 skipped (1532)`, `Tests 57671 passed | 48 skipped (57719)`,
  `verify: ok in 1650.7 s`, `exit 0 in 1651 s`. This step adds no skipped test. No flaky test was met.
  Before it, `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exited 0.
- **`pnpm test packages/knowledge`** and **`pnpm test packages/server/test/inbox/ai`**: run together as
  `pnpm test packages/knowledge packages/server/test/inbox/ai`: `Test Files 30 passed (30)`,
  `Tests 475 passed (475)`. The knowledge package alone, before the last tidying of its tests:
  `14 passed`, `133 passed`. No file under `packages/server/test/` changed, the fingerprint test of
  `prompt/render.test.ts` included. The moved documents compared with `diff` against
  `HEAD:.../placeholder-playbooks.ts`: identical.
- **`pnpm install --frozen-lockfile`**: `Already up to date`, `Done in 1.8s`.
- **`docs/DECISIONS.md`** ends with the three lines of the brief (two more TKNW2S03 lines stand before them).
- **`THIRD_PARTY.md`**: ten rows for the ported and moved files and the tests; the rows of `playbook-block.ts` and
  `placeholder-playbooks.ts` end with "moved to @erp/knowledge/playbooks (TKNW2S03)".

Searched and used (rule 14): nothing generic to search for; zod, `@erp/money` and the package's own `moneyAmounts`
and `looksLikeInstruction` are used, the rest is ported by rule 15.

## Deviations

- `applyOverrides` takes `content: unknown` and checks it with `parsePlaybookSection` itself. In the source its
  reader checked first and passed null for a bad row. TKNW2S07 can pass stored rows as they are.
- `recordSearches` never reads the input of a tool call (`tool-call`, `tool_use`, `server_tool_use`). The source did.
  TKNW2S05 runs it over messages that hold earlier `submit_playbook` calls, so a page the model wrote there as
  `type: 'web_search_result'` would have counted as searched.
- `recordSearches` also reads what the SDK makes of a failed search (`errorCode`, `tool-error`, `error-json`) and
  counts `tool-call` parts of `web_search` as searches; the brief names only results and sources.
- The schema is unchanged, so its currency message is the one word `currency`; the issue made from it carries a
  sentence instead, because the model reads it back.
- "the bot" is "the AI" in two messages.
- `packages/knowledge/src/index.ts`, not under "Owns": only its header comment, which said the package imports no
  `@erp/*` package.

## Notes for later steps

- `unknown_source` is in the code union but nothing here produces it: TKNW2S05's `checkSubmission` does, with
  `findSource`.
- `searches` and `errors` count each time content is recorded. Over the growing `messages` of TKNW2S05, use a new
  ledger for each check; pages count once either way.
- The roofing and pest-control documents in minor units are in `packages/knowledge/test/playbooks/fixtures.ts`.
- The full verify took 1651 s, above the 1,150 to 1,400 s the gate note expects.

## Left on the machine

- An empty file `/x` in the root of the container, outside the repository: a mistyped command of mine made it. The
  safety check refused its removal, so it is still there; it can be deleted by hand.

Skipped: none. UI deferred: none.
