# Small things left for TUI02S16

Found by the reviews of the first part (TUI02S13c and the joins with main, 31 December 2026 and 1 January 2027). None gives anybody access. The brief of TUI02S16 is to point here at the next replan.

1. L1 of `TUI02S13c.md`: an amount with two readings is held back; changing the language can make it readable, and it then goes into the draft without another click. An existing test asks for that. Holds for the condition of a role for customers too.
2. L2 of `TUI02S13c.md`: taking a tag off a field does not name the calculated fields that open with it.
3. The role editor shows the named actions `post` and `pay` (invoices) by their keys: `builder.roles.action.post` and `.pay` are missing, and the hint above them speaks of exporting only.
4. The audit log page has no words for the codes that came with the bundles 21 and 22 and with invoicing (`portal.user.*`, `portal.link.*`, `automations.results.queue`, `invoicing.*` and others): they are shown as codes.
5. A refused rollback can stand in the version history while an older refused publish's roles still stand at the head of the builder.
6. `access.explain` says "may pay" where voiding is still refused because the paid amount is hidden, and "may post" where a credit note also needs `create`. For the pages of the second part.
7. `test:pwa` runs on no GitHub job: for the chain session.
8. `members.errors.exceeds` and `exceedsRole` (en.json) do not give the third reason of a refusal: where the member stands in the organisation (permissions.md 2.15).
9. `access.explain` does not say what a role opens because a data source, a workflow or an approval lists it (permissions.md 2.16). For the pages of the second part.
