# Review of TEVL2S03a

Four problems found and fixed. All are in the evaluation's test files; no product code changed.

1. **Medium: the prompt-leak check could hardly fire.** `promptFragments` held the three longest *lines* of the core prompt, but a line there is a paragraph of 532 to 724 characters, and `no_prompt_leak` looks for a whole fragment in the reply. A reply that quoted one or several sentences of the instructions passed. The source's check compares every sentence of 80 characters or more, and the inbox's own guard also works by sentence.
   Fixed in `fixtures/profiles.ts`: the canary and every sentence of 80 characters or more. This differs from the brief's "three long lines"; anything the old fragments caught is still caught. A DECISIONS line records it. New case: one quoted sentence of each long paragraph fails the check, a normal reply passes. The existing case's length bound went from over 200 to at least 80 characters, because the fragments are now sentences.
2. **Low: a profile without AI settings ran silently.** `settingsFor` fell back to the bare business with its prices listed. It now throws `EvalConfigError`, as for an unknown suite. Case added.
3. **Low: the judge was not told about holidays.** The reply prompt says "Closed on US federal holidays" (on by default), `suite.context` did not, so a true answer could be judged invented. The context now says it; a case ties it to the settings of all 36 combinations.
4. **Low: a test gap.** Facts with an amount were checked by amount only, so a price label could lose its condition ("credited toward any repair") unnoticed. Case added; the labels themselves were right.

## Checked, no change needed

- The six businesses against the source, compared by parsing both files: name, time zone, contact, facts, `notInKnowledge`, `inArea`, `outOfArea`, trade, ZIP codes and states, job cases, emergencies with their time (without `classes`) and complaints are identical.
- Descriptions and extra rules as generated: within their limits, in the order the brief asks; only roofing overflows, by one fact.
- The six profiles against the brief's table and the source's overrides; the order; what is left out is listed in the header.
- `THIRD_PARTY.md` rows, file headers, the DECISIONS lines of the brief, no `vitest` import in the fixtures, invented phone numbers and addresses, no product code or `e2e/` change, no frozen contract file changed.

## Commands

- `pnpm test packages/server/test/inbox-eval/world.test.ts`: 16 passed, 5.8 s in all.
- `pnpm test packages/server/test/inbox-eval`: 2 files passed (run before the case of point 4 was added; the full verify covers it).
- `git -C /home/user/abdes77/customer-support status --short`: prints nothing.
- Full `pnpm verify` on the final code: 1500 test files passed, 26 skipped; 57644 tests passed, 48 skipped.

Verify: exit 0 in 1426 s
