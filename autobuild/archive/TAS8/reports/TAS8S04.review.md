# Review of TAS8S04: Rows, first half: `ai` to `knowledge`

Four problems found and repaired. All are in rows; no class, `grounds` or title was wrong.

## Problems found

1. **Medium: `inbox.conversations.release` was `repeat: 'safe'`.** `safe` lets a killed call run again by itself (design D10). The procedure takes no expected version and clears whatever holds the lead has at that moment, then queues the AI's reply again. A repeat could end a hold a colleague set in between and let the AI answer the customer. Now `once`, for the reason TAS8S03 gave for `workflows.cancel`.
2. **Medium: `inbox.leads.markRead` was `repeat: 'safe'`.** It sets the unread count to 0 for everybody, without a version. A repeat would hide messages that arrived after the first call. Now `once`; the class stays `write`.
3. **Low: `emailDomains.check` was `repeat: 'safe'`.** Every call asks the provider, moves the check time and counts against 20 an hour for the domain. By the step's own line in `docs/DECISIONS.md` ("`once` where it ... counts ... or moves a time") it is `once`, like the two connection tests.
4. **Low: the `about` of `knowledge.sources.add` left out the cost.** It has effect `spend` and counts against the same daily limit as `sources.crawl`, whose line says so. A model comparing the two would take adding for free. The line now says it costs money and is limited per day.

## Changed

- `packages/server/src/assistant/rules/inbox.ts`, `emailDomains.ts`, `knowledge.ts`
- `packages/server/test/assistant/rules.test.ts`: two tests, one for the `once` rows and one for the cost line. Both fail with the step's three row files put back. The first stops at `emailDomains.check`, so the two inbox rows were not seen failing one by one.
- `docs/DECISIONS.md`: one line for the three `repeat` values.

No frozen contract file was changed, by the step or by this review. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Checked

- Every class against the brief's table: 94 rows, all equal.
- The `read` rows and the `write` row against their contract and handler, with the inbox, email, domain, connection and knowledge stores behind them. None of the `read` handlers saves, sends or returns a secret or a link that works by itself. `domains.list` and the billing reads ask an outside provider, without a change.
- `grounds`: the four rows that name records name the rows they return, or the record asked for; the four `overflow` rows are right. The `none` rows hold configuration, knowledge facts, member names or counts.
- `repeat` of the `always` rows: the other `safe` ones are refused or change nothing the second time, or set the same values again.
- The pages of the `never` rows exist in the client router; the two English catalogs got the same titles.

Seen and left: `connections.calls` shows the path of a call. Named secrets are removed from it, but a token someone typed into a base URL, which is no secret field, would show, as the contract already gives it to the same administrators. The brief sets this row to `read`.

One departure from the brief: I printed the builder's report together with the brief, so I had seen it before I formed my own findings.

## Commands

- `node tools/checks/assistant-actions.mjs . --only-groups=...` (the 20 groups): exit 0, 94 procedures have a row
- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts`: 4 files, 60 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- One full `pnpm verify` (as `node tools/verify.mjs`), because product code changed; output in `.tmp/verify-TAS8S04-review.log`

Verify: exit 0 in 1605 s
