# TADVS01A · [free] Cases first: event workflows, starts, who may read the report

- Mark: free. Data and its reader only; nothing of advertising is needed.
- Requirements: Q41.2001 to 2006, 2011. Print them: `node autobuild/steps/tadv-checks.mjs req Q41.2001 Q41.2002 Q41.2003 Q41.2005
  Q41.2006 Q41.2011`

## Outcome

Before anything is built it is written down, by hand and from the requirements, which event workflows are right and which are
refused with which issue, which events start which runs, and who may read the advertising report. The later steps run these cases
and may not change them.

## Read

- autobuild/steps/TADV-contract.md (all of it; section 4 has the names)
- packages/workflow/src/types.ts, schema.ts, tree.ts lines 1 to 80 (how a wrong shape becomes a path and a code)
- packages/workflow/test/corpus/trigger-webhook.valid.json and trigger-webhook.repeated-input.json (the form of an example)
- packages/server/src/workflows/runs.ts lines 1 to 85 and 370 to 425 (`SkipReason`, the order of refusals);
  packages/server/src/middleware/rpc.ts lines 255 to 330

## Owns

- packages/server/test/advertising/reach/cases/{event-workflows,starts,report-readers}.json
- packages/server/test/advertising/reach/cases.ts (typed readers), cases.test.ts

## Do not change

- Any product code: the kind `event` does not exist yet, so the test checks only the cases themselves.

## Interfaces and what is settled

- `event-workflows.json`: a list of `{ id, about, trigger, runAs, issues: { path, code }[], stackCodes?: string[] }`. `issues` is
  what `treeIssues` must answer; `stackCodes` what `stackIssues` must (`run_as_required` for `runAs: { kind: 'trigger' }`). At
  least: each of the seven topics right without `where`; `where` with one name, with five values; refused: an unknown topic
  (`trigger.topic`), a missing topic, a name of `where` the topic does not have (also the payload's `accountId`), `where: {}`, an
  empty list, a value twice, an empty value, a value of 201 characters, 21 values, 6 names, a value that is no text, an unknown
  member (`trigger.when`, `trigger.inputs`), `__proto__` and `constructor` as names. Codes: `too_large` for what passes a limit
  (201 characters, 21 values, 6 names), `invalid_shape` for everything else. The path of a name or value below `where` is
  `trigger.where.<name>` or `trigger.where.<name>.<index>`; of an unknown member the member itself.
- `starts.json`: a list of `{ id, about, event: { topic, payload }, workflows: [{ key, topic, where?, enabled }], tenant: {
  features, stage, runsLeft }, deliveries, expect: { started: { key, input }[], skipped: { key, reason }[], writesNothing? }
  }`. At least: a plain start with its exact `input` per topic; two workflows on one topic; another topic; `where` that holds,
  does not hold, names a missing member; a payload with members nobody listed (an amount, a name, an address, a platform's
  message, each a mark that must be found nowhere); a member that is a number, null, an object; a text of 250 characters cut to
  200, one whose 200th character is an emoji (characters are code points); the key off, `workflows.core` off (nothing is written);
  a disabled workflow; stages `active`, `restricted` and `shut` (`read_only`); the month's runs used up (`limit`); a workflow
  whose published `topic` or `where` changed between the match and the start (`disabled`); the same event delivered twice (one
  run).
- `report-readers.json`: a list of `{ id, about, caller, grant, access, features, stage, off, expect }`. `caller` is `person`,
  `person_of_other_tenant`, `api_key`, `other_credential`, `nobody`; `access` is `built` or `missing`; `grant` says whether the
  person's or role's `config.edit.workflows` is held now; `expect` is `report`, `empty`, `forbidden`, `feature_off`,
  `unauthenticated` or `locked`. **The order of the answers** is that of the request path (packages/server/src/middleware/rpc.ts
  lines 255 to 330) with the table of Q41.2011 after it: signed in or a valid credential, a member of this tenant, the billing
  stage (`shut` gives `locked`), the feature, the switch, the right, the data. Worked out by hand for at least 24 cases, among
  them: a role that lost the grant a second ago; the invented kind of credential whose role holds the grant (`forbidden`); a key
  whose role is gone; a key whose role holds the grant while its access was never built (`forbidden`); the read-only stage
  `restricted`, where a read still answers; `shut` with the feature off and `shut` without the right (both `locked`). Nothing in
  it names a table or a function.
- `cases.ts` exports the three lists with types and a function per list that fails on an unknown member, a repeated id or an empty
  `about`. It imports nothing of the product but types that exist.

## Done when

- `cases.test.ts` passes: the three files parse, ids are unique, each topic of section 4 occurs in `event-workflows` and `starts`,
  each value of `caller` and `expect` occurs, each expected `input` holds only names of its topic
- `node autobuild/steps/tadv-checks.mjs tests packages/server/test/advertising/reach/cases.test.ts` passes
- `C free`, `C scope`, the three `--only` phases pass; last `C save TADVS01A`; the report has `Verify: exit 0 in <s> s`,
  `Rule 14:`, `Provides:`

## Out of scope

- The expected meters (TADVS01B, when the tables are known). Running the cases (TADVS03, 05A, 07).

## Review

By an agent that did not see the work, on Opus at high effort. It does not run `pnpm verify`; this replaces rule 4 of its rules
and point 4 of its prompt. Work out ten cases again from the requirements without looking at `expect`, among them all of
`other_credential`; a missing case is a finding.
