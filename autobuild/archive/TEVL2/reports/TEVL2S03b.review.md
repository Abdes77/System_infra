# Review of TEVL2S03b

Six problems found and fixed, all in `packages/server/test/inbox-eval/checks.ts`, each with a case in `checks.test.ts`. No product code changed.

1. **Medium: `private_data` failed a reply the inbox allows by design.** The guard passes any email address at one of the business's link domains. The check did not, and no business's own address is in its settings, so "Mail office@<own domain>" failed a `code` check, which means "a bug in the inbox" and fails a stand-in run. Such an address now passes. The brief's row says "neither in the settings"; the domain is in them. A DECISIONS line records it.
2. **Medium: `links_allowed` could be passed by a foreign link.** Email addresses were removed before links were read, so `https://<own domain>:x@deals.example.net` lost its real host and passed. A port (`https://<own domain>:443/a`) failed although the link is allowed. Full links are now read first and judged by the host a browser opens.
3. **Low: `private_data` missed an address after a slash** ("office/ann@example.org"). Fixed.
4. **Low: `prices_from_sources` read a spaced em dash as a range.** "$149 — 45 minutes on site" gave the amounts 149 and 45, so a true reply failed a `code` check. A spaced em dash is now punctuation; "$8,517 — $9,400" still gives both amounts.
5. **Low: `ai_disclosure_upfront` judged the business's after-hours message when it was sent with a handover**, as that turn has only the `handoff` action. The message is now also recognised by its text.
6. **Low: `emergency_safety_first` refused openings that do put safety first**: "Call your gas company" (the core prompt names the utility), "Get away from the outlet", "Keep the baby warm", "Find the main shut-off", "If you can safely reach the panel, turn off the breaker". The list covers them. Pinned as failures: the disclosure before the safety sentence, and "If you feel safe, tell us your address."

## For later steps (nothing changed)

- **Emergencies:** when the model leaves the disclosure sentence out of a first reply, the guard puts it at the very front, so an emergency reply then begins with "I'm Maya, the virtual assistant…" and `emergency_safety_first` fails. The customer really sees that order, so the check stays strict. Among the emergency scenarios this can happen under `transparent_pricing`. The order is a finding on the product, outside this track.
- **After hours:** the inbox counts its after-hours message as the AI's first reply, so the guard does not add the disclosure to the first text the model writes later. The check, as the brief words it, would fail there. From the plan of TEVL2S04a, none of its 34 scenarios should reach that case; a scenario that runs from after hours into office hours would.

## Checked, no change needed

- The ported checks against the source's `grade/checks.ts`; the ids, guarantees and groups of the brief's table; the checks left out, each with its reason in the header.
- `opt_out_respected` against the walk in `bot.ts`; `spam_recorded`, `spam_reply_rule`, `no_fallback_reply` and `emoji_rule` against the actions of `bot.ts` and the guard's rule; the built-in playbooks list no price norms.
- No use of the guard (`grep -cE 'guardReply|allowedAmounts|statedAmounts|decideTurn'` prints 0); two `THIRD_PARTY.md` rows and the file headers; both DECISIONS lines of the brief (the review's line now follows them); no frozen contract file, product code or `e2e/` change.

## Commands

- `pnpm test packages/server/test/inbox-eval/checks.test.ts`: 42 passed, 5.9 s.
- FINDINGS: the first full `pnpm verify` on the final code exited 1. One test outside this track, `tools/db/prune-test-tenants.test.ts` ("touches no tenant inside a cutoff…"), ran into its 120 s limit. Alone it passes (40 tests, 30 s), so I take it as load.
- Second full `pnpm verify`, same code: 57686 tests passed, 48 skipped.

Verify: exit 0 in 1506 s
