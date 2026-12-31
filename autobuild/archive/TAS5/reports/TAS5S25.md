STATUS: DONE

# TAS5S25: The two notifications lead to one's own shares

Both kinds `screens.share.rights_changed` and `screens.share.not_sent` now have `link: () => '/settings/shared'`. The page behind that link is
`apps/client/src/screens/settings.shared.tsx` (not changed). The texts are the brief's, word for word.

Verify: exit 0 in 4322 s

## Done when

- `pnpm test packages/server/test/notifications/kinds.test.ts`: 13 passed; with `-t "the kinds"` 8 passed (`describe('the kinds')`). The case of
  the two kinds asks for the link `/settings/shared` and for `/rights or the set-up.*was not sent.*Share it again/`. The new case
  "claims of no share more than is known about its mails" covers the texts of `not_sent` and `rights_changed`.
- `send.test.ts`: new case "ends a copy rights_changed after a label was published, and claims no lost right" in `describe('the send job')`.
  A renamed label is published between asking and sending: nothing is sent, the share is `rights_changed`, the sender's roles and attributes are
  the same and only the version of the set-up moved, and title and body of the notice name no lost right. The describe now runs 41 tests, not
  the brief's 40 (`--reporter=verbose`; `it.each` rows count one each).
- The page of the link: `apps/client/src/screens/settings.shared.tsx`.
- `pnpm test packages/server/test/notifications packages/server/test/share`: 28 files, 667 passed, no other case edited.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `pnpm verify`: exit 0 in 4322 s (`verify: pnpm test ok`, `verify: ok in 4321.7 s`), run on the final code.

Rule 14: no package search; product texts, two links and tests only.
Reuse: the form of `outputsLink`, the existing page of own shares, `republish` and the send suite's set-up.

Deviations:
- `packages/server/test/share/send-support.ts` (not listed under Owns) has a new helper `publishBranchLabel`, because the published objects are
  private to that file. Nothing else in it changed.
- In `kinds.test.ts` the title of the case of the two kinds says "leading to own shares" instead of "without a link", which was no longer true.
- Not changed: the label `screens.share.rights_changed.label` ("Shared copies not sent because my access changed"), which the brief does not name.
  It names a row of the notification settings, but "my access changed" is narrower than what the body now says. A later step may want to reword
  it (noted in `docs/DECISIONS.md`).

Skipped: none.

Reviewer: files under `packages/` changed, so run the step's tests and one full `pnpm verify` and write your own `Verify:` line.
