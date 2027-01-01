No changes needed.

Review of the merge of main a2562ec47d (track T15I, invoicing) at branch commit c4d9233538, read only; nothing was run, the gate and GitHub run the suites.

- The merge itself: the three conflicts keep both sides. The four hashes in `tools/contract-frozen.json` equal the files under `docs/contracts/` at the merge; the test of the feature keys names `invoicing.core` and this track's keys once each. The rename to `apps/client/src/views/can-open-builder.ts` moves no code and the two lines of `docs/ARCHITECTURE.md` follow it.
- `packages/server/src/procedures/audit.ts`: the row of a posting has a record as its object, so the reader must be able to read the invoice, `changes` goes through the reader's own visible fields, and `vatCheck` is kept only while the field on `buyer_vat_number` is visible to them (`audit-detail.ts`, `cut`); a field hidden by a tag rule is not visible there. Payments, credits and the recalculation put amounts only in `changes`, besides ids. Sound.
- `feature-keys.ts`, `features.ts`, `testing.ts`, `test/billing/support.ts`: one new key, off unless granted, left out of the test plan as the other granted keys are. Nothing of this track's keys changed.
- Named actions `post` and `pay`: the engine gives nothing for an absent key and never more than reading (`RecordStore.allows`); `post.ts` and `payments.ts` ask it on the type and on the record under the lock. The role editor lists both for every role because two template roles hold them, with "no rule means not allowed"; a plain allow or refuse is not governed by `access.rules`, a condition with a role variable or a link is. `access.explain` lists every named key a live role has and judges it with the same rule.
- Tag `financial`: set on the template's amount fields only; the editor, `effective.ts`, `access.explain` and `access.viewers` read it through the expanded tag rules as any tag. The write paths that act as the system (`recalc.ts`, the reader of a service's place) return no value to a caller.

For TUI02S16 (small, none gives access away):
1. The role editor shows `post` and `pay` by their keys: the catalog has no `builder.roles.action.post` or `.pay`, and the hint above them speaks of exporting only.
2. The audit page has no words for `invoicing.document.post`, `invoicing.document.credit`, `invoicing.line.place`, `invoicing.payment.*` and `invoicing.settings.set`; they are shown as codes.
3. `access.explain` says that a member may `pay` where voiding a payment is still refused because the paid amount is hidden from them, and that a member may `post` where a credit note also needs `create`: narrower than said, never wider.
