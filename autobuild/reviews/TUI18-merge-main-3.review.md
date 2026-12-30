# TUI18: independent review of the third merge of main (d594e51bc, main 5067f0a71)

Verdict: ACCEPTED. No MUST, two SHOULD. By an agent that did not see the work (Opus, high), read-only: no test, build or check was run by it.

- Nothing lost, by a script over 21,155 paths: 19,326 unchanged, 1,531 changed by main only (all main's), 278 by the track only (277 the track's), 20 by both. The one exception is `BusinessTab.tsx`, the declared repair. Catalogs by value: 5,441 merged keys, 0 exceptions, no duplicates. `pnpm-lock.yaml` is main's plus 22 lines for `lucide-react` and `inbox-widget-chat`.
- No check, test, floor or limit weakened against either side. `tools/contract-frozen.json` is main's; the track changed no frozen file.
- The `PLAIN = 'en'` repair is right: 62 languages x 176 currencies, 392,832 comparisons of old and new, 0 differences; 130,944 round trips exact.
- Isolation, sign-in, permissions: 602 changed paths matched; only `api.ts`, `router.tsx`, `knowledge.ts` and `BusinessTab.tsx` equal neither parent, and there the merge only joins both sides.

SHOULD 1: "2,500" in AI replies (`BusinessTab.tsx` `parseAmount`, both amount inputs; `HandoffTab.tsx` high-value threshold). In currencies of 3 or 4 decimals the text has two readings (2,500 or 2.5 KWD), and the AI could quote a price 1,000 times too high. Repair: export `hasTwoReadings` from `@erp/blocks`; in the amount inputs store no amount for such a text and show the words of `records:field.twoReadings`; tests with KWD and USD in `en` and `de`. Not inside `parseAmount` (`MoreTab.wholeNumber` uses it with JPY). `formatAmount` writes "2,500" for JPY and a change of currency reads that text again: write amounts without grouping first.

SHOULD 2: `packages/server/src/assistant/rules/inbox.ts`, `channels.create` and `channels.update` are `never`, "typed in the channel settings only", and have no page; the merge brings it. Repair: `page: '/settings/channels'` in both.

Main's own gap, not the track's: `account_not_active` and `inbox_send_cut_off` fall to the general sentence in `packages/blocks/src/inbox/not-sent.ts`.
