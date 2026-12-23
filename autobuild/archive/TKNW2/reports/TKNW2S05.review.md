# TKNW2S05 · review

One minor problem found and repaired, in a comment; no behaviour changed. Reviewed: `git diff 49cb226b8..42354152a`,
against the brief, the port source at `5e75fe36b`, `model.ts` and the installed `ai` 7.1.1 and `@ai-sdk/anthropic` 4.0.115.

## Found and changed

- **Minor (security, a false statement in a comment):** `packages/server/src/adapters/web-search.ts` said that a turn
  with a tenant's data "never gets this tool", because only the default route has web search. That does not follow:
  `routeOf` puts every tenant without `ai.route_eu` on the default route, and nothing refuses the tool there. A later
  step could have relied on it. The comment now says that nothing guards this and to give the tool only to runs without
  tenant data. The one caller, `generatePlaybook`, has none. A comment has no test.

## Checked, no change needed

- **One call, no own harness:** one `runModelSteps` call, no loop, retry or resume beside it; `model.ts` and
  `packages/knowledge/**` are unchanged. The document checks are those of `@erp/knowledge/playbooks`; only the check of
  cited pages against the ledger is here, as the brief asks. No duplicate of code in main found.
- **Nothing unchecked ends `done`:** the document comes only from `run.accepted`, set after schema, rules, completeness
  and sources. A fallback run starts with a new state.
- **Search results reach the model only as `web_search` tool results**; the ledger does not read the model's own text or
  tool input.
- **Probes with a throwaway test (removed), beyond the step's cases:** a search and a submission in one turn (its pages
  do not count yet, the model is told, and the next submission passes); a submission cut off by the output limit (the
  SDK answers it, the run goes on to `done`); a search still pending beside `finish_research_step` (`done`); a declined
  step that holds a complete submission (`playbook_refused`, not run).
- **Strict-subset test:** walks the schema the model is really given, and has its own case showing that it finds
  lengths, ranges, formats, open objects and optional keys. The provider's acceptance is unproven until TKNW2S05b's live check, as
  the builder says.
- **"Done when":** the four DECISIONS lines and the `THIRD_PARTY.md` rows are there; `.tmp/TKNW2S05-verify.log` ends
  `exit 0 in 1511 s`, as reported. No frozen contract file changed.

## Notes, no change made

- For TKNW2S05b and TKNW2S06: `sources` of a `done` result carry the page titles as the search returned them. The rules
  read the titles in the document, not these, so such a title can hold any text. Show them to staff as plain text and never
  put them in a prompt.
- A source title in the document may hold a price ("A new roof costs $12,000"): the rules of TKNW2S03 leave titles out
  of the money check. The reply prompt does not render sources, so it reaches no customer.
- The builder's note stands: `playbook_model_failed` hides the cause, so a refused request looks like an outage.

## Commands run after the change

- `pnpm test packages/server-admin/test/playbooks.test.ts packages/server/test/ai packages/server/test/inbox/ai`: 31
  files, 726 tests passed; `KK5 documents 3 of 3 pass; money figures outside price norms 0`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.
- `pnpm install --frozen-lockfile`: passes. The full `pnpm verify` was not run again (gate note).
