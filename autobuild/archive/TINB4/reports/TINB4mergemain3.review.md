VERDICT: REPAIR

# Review of 84778f4dd1: main (3e7bada168) merged into track TINB4 (b0d4e44337)

One finding has to be repaired before this lands (R1). R2 and R3 are small. Nothing of either side was
lost in the merge. Everything below was read, nothing was run; what is only suspected says so.

## Findings

### R1 (high: customer data, what the assistant may do for a user): merging two leads must be `never`

`packages/server/src/assistant/rules/inbox.ts`, rows `leads.merge` and `leads.suggestions.accept`, both
written by this merge with class `always`; the DECISIONS line and the comments that justify them.

**What is wrong.** The merge decided that a merge of two people nobody proved to be one may be confirmed
on the card, because "the card names both leads and has a line of its own that says so". That is true
of one case only:

- The line is there only when the input itself holds `strangersConfirmed`. The card
  (`assistant/card.ts`, `otherRows`) prints the members of the input; it asks nothing about the pair.
- The server demands `strangersConfirmed` only when `betweenStrangers` (`inbox/leads/merge.ts`) says so,
  and that is narrower than "nobody proved it". It is false for a pair nobody suggested (it looks at
  suggestions of the pair, and there is none), and for a suggestion from a typed or merely mentioned
  address when one of the two leads has no proven person. In both cases the merge runs, and the card
  holds two names and no warning at all.
- What the card shows cannot carry the decision. It names a lead by its label. Two leads that may be
  one person usually have the same label, and the label often comes from what the customer typed. The
  card does not show the reason of the suggestion, the channels, the addresses or `betweenStrangers`,
  all of which `inbox.leads.suggestions.list` gives a screen. With two equal names it does not even say
  which one is kept.
- `peopleKey` is meant to bind a confirmation to the people the member saw (TINB4S08b). Through the
  assistant the model fetches it and sends it back; the member sees a hash under the label "People on
  the two leads". The guard then proves what the model read, not what the person saw.

**How hard a wrong merge is to undo.** There is no undo (SPEC of TINB4: un-merging is later). Identities,
conversations and bookings move to the kept lead, and the member's word is stored in
`inbox_identity_confirmations`, from which `SCOPE_IDENTITIES_SQL` (`inbox/lead-scope.ts`) lets the AI read
both people's messages when it answers either of them, and `cancel_meeting` acts on the bookings of both.
So a wrong merge can tell one customer what another one wrote.

**The right class is `never`, for both.** Pairs that are proven are merged without a member
(`shared_channel_key`, `autoMergeableSql`). What is left for a member is therefore, but for a pair somebody
dismissed, exactly the pairs nobody proved. The convenient, safe part of these two actions hardly exists.
There is a precedent in the same table: `payments.refund` is `never` because it cannot be taken back and
"no card here can name the payment and payer". Hiding the card only when `strangersConfirmed` is set
would not do: the two silent cases above would stay.

**The repair.**
1. `rules/inbox.ts`: both rows `{ class: 'never', why: 'It joins two customers for good; no card here can
   show whether they are one person.' }`. No `page`: no route of the client has the merge yet.
2. Take the titles `actions.inbox.leads.merge` and `actions.inbox.leads.suggestions.accept` out of the three
   catalogs (`packages/server/src/assistant/locales/en.json`, `packages/i18n/locales/en.json`, `ar-XB.json`;
   `texts.test.ts` wants a title for offered rows only), with the card labels nothing else uses then:
   `keepId`, `mergeId`, `strangersConfirmed`, `peopleKey`. `map` stays (`settings.bindLeads`), the kind
   `suggestion` and its label stay (`suggestions.dismiss`).
3. `test/assistant/card.test.ts`, the new case: keep the names of `suggestions.dismiss` and its hidden card
   for `limited`; the two merges are HIDDEN for the owner as well.
4. `test/assistant/rules.test.ts`: a case of its own that the two are `never`, with the reason, so that a
   later merge cannot loosen them without a sign.
5. Correct the second of the three new lines of `docs/DECISIONS.md` (this merge wrote it) and say that
   this is stricter than the table of design part 46, D4 ("every change in `inbox.*`" is `always`), and why.

If it is wanted on a card later, the card needs a function of its own that reads the pair: reason,
channels and addresses of both leads, and an end of the card wherever nothing proves the pair.

The other seven rows are right: `settings.bindLeads`, `leads.settings.set`, `leads.assessNow` and
`leads.suggestions.dismiss` `always`; `leads.settings.get`, `leads.assessment.get` and
`leads.suggestions.list` `read`. A dismissal may stay on the card: it moves nothing, and a member can still
merge the pair afterwards. `grounds` are right too: `overflow` for the assessment, both leads of each pair
for the list, whose cursor names a suggestion the caller was shown and no lead.

### R2 (low): the new card test claims more than it proves

`packages/server/test/assistant/card.test.ts`, "a merge of leads names both, and says when nobody proved that
they are one person". It sends `strangersConfirmed: true` and finds it on the card. The world's pair is
between strangers, and the second half of the same test makes a card for it without the flag: that card
has no warning, and the test does not look. The two names differ only because the world names them so.
It goes with R1.

### R3 (low, documentation): a comment that is no longer true after R1

`packages/server/src/assistant/rules/inbox.ts`, "That two people nobody proved to be one are merged all the same
is a line of the card." Remove it with the row.

## Tests to run

After the full verify that is running, and after R1:

- `pnpm test packages/server/test/assistant` (rules, card, texts, grounds, parity, find, decide)
- `pnpm check` (`assistant-actions`, catalogs)
- `pnpm test packages/server/test/csv packages/server/test/jobs/accounts.test.ts packages/db/test/tenant-tables.test.ts packages/api-contract/test/contract.test.ts`
- `pnpm test packages/server/test/isolation packages/server/test/inbox/leads packages/server-admin/test/restore/inbox-leads.test.ts`

Test to add with R1, in `rules.test.ts`:

```ts
// No card can show whether two leads are one person, and a merge is not undone.
it('leave the merging of leads to people', () => {
  for (const path of ['inbox.leads.merge', 'inbox.leads.suggestions.accept']) {
    expect(ruleOf(path)?.class, path).toBe('never');
  }
  expect(ruleOf('inbox.leads.suggestions.dismiss')?.class).toBe('always');
});
```

Worth adding, not required (`test/csv/csv-dry-defaults.test.ts`): a dry create on a type of a document table
with a default on an ordinary field and one on a system field; the first counts, the second does not,
and the real create says the same. It is the one thing in `dryCheck` that neither side could test alone.

## Checked and found right (by reading)

- **Nothing lost.** For the 27 files both sides changed (`autobuild/` left out), every line either side added is in
  the merge, but for the lines the conflicts replaced by their union, and no line a side removed came back.
- **Changed expectations.** Each is the union, none is looser. `tenant-tables.test.ts`: 73 keep, 67 restore,
  9 transient, 7 guard, 2 counter, counted again in the merged `tenant-tables.ts`. Feature keys: both new
  ones, in the same order in `features.ts`, `feature-keys.ts` and the test. `beyond.test.ts` (both),
  `rules.test.ts`, `matrix.test.ts` and `accounts.test.ts` gained entries. The two lists
  `grounds.test.ts` now allows to be empty have true reasons, and the changed cursor follows from the
  world's second lead. The resolution touched no frozen contract file; those that changed came with main.
- **Tenant isolation.** The three tables of the track are protected, start their key with `tenant_id`, and are in
  the restore list, the export columns and the role list; the new columns of old tables are exported too.
  None has a column `version`, so main's version step of a restore asks nothing of them.
  `inbox_settings`, which has one, has its empty form. The isolation inputs still send every id of the other
  tenant; leaving out an unread `peopleKey` weakens nothing.
- **`dryCheck` against `create` and `update` of `store/write.ts`.** Same order: rows only the system makes, the
  right, a locked required field that cannot be given, locked, numbered and system values dropped, defaults
  on what was sent, no default for a system field, the default entity, validation, the entity check. Filling
  only `own.fields` is right, because the store drops the system fields again after its defaults.
- **`sweep.ts`.** Both sets of imports; main's record reaction covers the lead type, so the assistant asks before
  it saves a lead.
- **`names.ts`, `suggestion`.** Read with the caller's rights and through their store; a lead they may not read
  hides the card.
- **Lists.** `inbox.ai.leads` is off unless granted; `inbox.leads.assessNow` stands under the AI token quota
  beside main's `intake.files.start`; `inbox.leads.assess` is among the jobs that drop. Catalogs: no key lost,
  none changed against both sides, `en` and `ar-XB` have the same 4,542 keys. Migrations: no number twice within
  a schema; 3630 to 3638 and 3734 only add columns, tables and constraints, and one check is
  replaced by a wider one. DECISIONS, OPEN_QUESTIONS (97, with C36-1) and KPI_LOG hold both sides.

## Not checked

- Nothing was run; the result of the full verify was not read.
- What each side brought (documents, intake, the lead code itself) was read only where the other side meets it.
- `packages/api-contract/openapi/v1.json` was compared for lost lines, not made anew.
- The files under `autobuild/`.

## After reading `TINB4mergemain3.md` and the lines of FINDINGS.md

- The builder names R1 as the doubtful class himself, but says that the person sees the line "Merge although
  nobody proved that they are one person". That holds only for a call with the flag; for a pair nobody
  suggested, and for a pair with a lead nobody has proven, no flag is asked and no line is shown. That
  settles it for `never`. His reason against hiding the card (main's tests want a card for every offered row)
  does not touch `never`: such a row is not offered.
- He says `matrix.test.ts` and `world.ts` were not compared line by line, and `schema/tenant.ts` and
  `tenant-rows.ts` only in part. I compared all four for lost and returned lines: none.
- F-TINB4-mergemain-6 and -7 and the S08i lines change nothing above.
