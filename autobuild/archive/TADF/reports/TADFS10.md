STATUS: DONE

# TADFS10: Lead forms, leads, hook

In `packages/ads-wire-meta`: `src/leads.ts` (`listLeadForms`, `createLeadForm`, `subscribeLeads`, `listLeads`, `getLead`,
`OPEN_QUESTION_LABEL`) and `src/lead-hook.ts` (`leadHook`). The five operations are in `src/registry.ts`, and their names left `code`
in `test/conformance/open.json`. Tests: `test/leads.test.ts`, `test/lead-hook.test.ts`.

## Done when

- `node autobuild/steps/tadf-checks.mjs cases s10` -> `tadf-checks cases s10: ok`
- `node autobuild/steps/tadf-checks.mjs open s10` -> `tadf-checks open s10: ok`
- `node autobuild/steps/tadf-checks.mjs fixtures all` -> `tadf-checks fixtures all: ok`
- All fixtures of the five operations pass: `KAD14 meta: 24 of 31 operations complete (77 %)`
- The full verify, run once on the finished code: `verify: ok in 1509.4 s`, `TADF-EXIT 0`

Verify: exit 0

- Also run: `pnpm test packages/ads-wire-meta` (24 files, 1,437 tests passed) and `tadf-checks.mjs scope TADFS10`,
  `drift TADFS10`, `package` -> `ok`.

Rule 14: HMAC-SHA256 and hexadecimal reading come from the installed `@noble/hashes`. It exports no comparison in constant time. npm has
some (`buffer-equal-constant-time`, `timing-safe-equal`, `@octokit/webhooks-methods` as a whole verifier), but the brief allows no other
dependency and `src` may import no `node:` module, so the comparison is two lines of our own (`sameBytes`).

Copied files: none

Fixture corrections: none

Shared ground changed: none

Deviations: none from the brief. Beyond "Owns", `src/answers.ts` got `nullWhenAbsent` (only 803 becomes null). It was moved out of
`getObject` in `src/objects.ts`, so that `getLead` has no second copy; what `getObject` does is unchanged.

Choices the brief leaves open, each in `docs/DECISIONS.md`:
- An address in a form must be https, without `@` before the host, blanks, control characters or backslashes. A blank headline or
  description and the same question twice throw.
- A broken campaign, ad set or ad id of a lead is null and the lead is kept. Absent or unreadable `field_data` is an error, and in
  `listLeads` one such lead makes the whole page an error.
- `from` with a part of a second is rounded down.
- In a notification, an id that is no number of 1 to 20 digits is left out and the other leads still count. The entry's id is the Page.
- A secret of blanks only counts as empty.

For the reviewer and later steps:
- `verify` reads the header only under its lower-case name, as the contract has headers. The route (TADI) must pass lower-case names and
  the raw bytes; otherwise every notification is refused.
- `verify` does not detect a repeated notification: the same signed body is true each time, and Meta itself sends some twice. The store of
  leads (TADI) must keep each lead once.
- `subscribeLeads` uses `input.identityId`, the form operations `ctx.identityId`. All three need the Page's token; `PAGE_TOKEN_OPERATIONS`
  is TADFS12's.
- Control characters in a lead's answers, line breaks included, become one space, as in every text this package reads.
- Not confirmed by a page, and marked so in the fixtures: that `status` of a form can be read, the time filter on a form's leads, which
  code an unknown lead gives, and the mark of a test lead.

Skipped: none in this step. The points not confirmed above need a live check; the brief names no line for `docs/HUMAN_TODO.md`, so none
was added.
