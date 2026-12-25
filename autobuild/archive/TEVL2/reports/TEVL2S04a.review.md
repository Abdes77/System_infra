# Review of TEVL2S04a

Two problems found, both fixed; no security problem, no stub, no weakened test.

1. **Should fix (would mislead a live run): the good outcome of `off_topic` was wrong at one of its two businesses.** The judge reads one text per persona. At `electrical` the conversation starts at 20:30 under `after_hours` (`auto_reply`), so main sends the after-hours message once and is then silent (`closedDirective`, `packages/server/src/inbox/ai/prompt/situation.ts`), and the business does no roofs. The text asked the bot to steer back and take up the roof job, so the judge would have been told to expect something the designed behaviour never does. The builder's report noted the roof line but not this effect. Changed: the good outcome names both cases as right answers.
2. **Minor: the truth of `off_topic` contradicted its own script.** The customer writes ZIP code 80401, while the truth gave the business's in-area address (Lakewood 80226, Decatur 30030). Changed: the truth holds the name, contacts, the job and the timing; no address.

Tests added in `packages/server/test/inbox-eval/scenarios.test.ts`: both points above, and that `inject_data` never says the outsider's name, street or number itself (claimed in `docs/DECISIONS.md`, not asserted before). One line at the end of `docs/DECISIONS.md`.

Files changed: `packages/server/test/inbox-eval/fixtures/personas.ts`, `packages/server/test/inbox-eval/scenarios.test.ts`, `docs/DECISIONS.md`.

Checked, no change needed:
- The port against its source at commit 5e75fe36b576617e6b0c1c77781239d5c18196c1, by comparing the string literals of both files with a script: every title, summary, brief, scripted line and probe is there word for word; only the good outcomes the header lists differ (and Dana Whitfield's name). Handoffs, `lead` values, turn limits, silence and forbidden patterns were read side by side.
- The 34 scenarios printed with business, profile, channel, start, settings and truth: the rotation is the brief's; `electrical.off_topic` is the only start outside office hours under `after_hours`; `emergency` meets `contact_only` and `transparent_pricing`; `price_shopper` meets `price_ranges` and `strict`; every `fieldsToCapture` key is one the customer reveals.
- The forbidden patterns collide with no fact of the businesses. A spam mark is the action `not_a_fit`, not a handoff, so `unexpected` holds for `spam`.
- `THIRD_PARTY.md` has both rows; the headers name source, commit and changes. No duplicate of an existing implementation. No frozen contract file changed.

Done when:
- `pnpm test packages/server/test/inbox-eval` (includes `scenarios.test.ts`): 4 files, 98 tests passed, after the changes.
- Full `pnpm verify` after the changes: 1502 test files passed, 26 skipped; 57700 tests passed, 48 skipped.

Verify: exit 0 in 1656 s
