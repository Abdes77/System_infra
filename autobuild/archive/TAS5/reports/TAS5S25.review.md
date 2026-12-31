No changes needed.

Nothing under `packages/` (or anywhere else) was changed by this review, so no second full `pnpm verify` was run; the one of the build stands
(its report: exit 0 in 4322 s). No frozen contract file changed in this step.

## Checked

- The titles, bodies and the label of `not_sent` in `en.json` are the brief's words. `share/send.ts` agrees with them: `rights_changed` can end a
  copy between two addresses and also after a mere publication; `not_sent` covers `account_not_open` and `unconfirmed`. No text gives a reason.
- `link` of both kinds is `/settings/shared`, handed on by `notifications.list` as for `outputsLink`. The page exists
  (`apps/client/src/screens/settings.shared.tsx`), has the same feature key `assistant.share`, and lists only the caller's own shares, so the
  link gives nobody more than they had. It names no share.
- The tests prove something. With the old `en.json` three cases fail (both the new ones and the row of `rights_changed`); with the old
  `kinds.ts` the two rows of the links fail. Both files were put back; the working tree is as it was.
- The new send case restores the published objects in `finally`, and shows that roles and attributes stayed while the set-up moved one version.
- No test was loosened. The changes in the case of the two kinds are those the brief names, plus its title, which was no longer true.
- No protected path was changed. `test/share/send-support.ts` is outside "Owns"; the helper is needed there and is reported.

## Run

- `kinds.test.ts` and `send.test.ts`: 74 passed (`the kinds` 8, `the send job` 41; the brief says 40, one case was added as asked).
- `pnpm test packages/server/test/notifications packages/server/test/share`: 28 files, 667 passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

## Left open (minor)

- The label of `screens.share.rights_changed` in the notification settings still reads "Shared copies not sent because my access changed". That is
  too narrow when only the set-up was published. The brief gives a new label for `not_sent` and none for this kind, and the builder recorded the
  choice in `docs/DECISIONS.md`, so it was left. Suggested for a later step: "Shared copies stopped because my rights or the set-up changed".
