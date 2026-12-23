Mark: **after TADH, TADS, TADM**. Needs everything before it. Merged code wins over the names here and in the spec (contract section
3).

# TADOS18 · Break it

- Requirements, in full: `node autobuild/steps/tado-checks.mjs req Q41.1904 Q41.1950 Q41.1942`
- After: TADOS17

## Outcome

The track was attacked as a whole, and what was found is repaired at its cause with a test.

## Read

- `autobuild/steps/TADO-contract.md`
- `git diff --stat origin/main...HEAD -- packages tools`, then the files of this track in it
- the reports `autobuild/reports/TADOS*.md` only under `Hand-over:` and `For the chain session:`
- `docs/design/part-41.md` section 10.1, the row TADO

## Owns

- files of this track (spec, "Folders of this track") and its lines in shared files
- `packages/server-admin/test/advertising/overview/attacks.test.ts`
- `docs/THREAT_MODEL.md`: one row

## Do not change

- Code of other tracks; checks and limits.

## Interfaces and what is settled

- You did not build any of this: read it as somebody who wants a wrong number, a foreign tenant's data or a silent failure.
- **The Fable review of TADOS14 looked at permissions only.** Read `git show` of the commit `TADOS14: Changing procedures` and of
  its review for ordinary correctness: audit rows, the reasons of `CONFLICT`, `renewTenant` after the commit, tests that prove what
  they say.
- Last, `node autobuild/steps/tado-checks.mjs since` prints what changed in money and permission files after the two Fable reviews;
  the report names each file on one line `Since the Fable reviews: <path>, …`, or `nothing`. The session has such a diff read again.

## Done when

- marks in every text column of the tenant tables and in the platform's own free fields: none in our seven tables, in an answer, a
  log line, an error or an audit row
- ticks mixed over tenants, tenants deleted, closed and restored in the middle of a page: rows of A only from A, nothing of a
  deleted one comes back
- each of the thirteen with one right short, without a second factor, with a tenant's session, with an API key: refused; the
  client's contract does not know them
- the client role is refused on all seven tables; staff code is in staff packages only (`pnpm check`)
- each fault found is in the report with cause, repair and test, or "none" with what was tried
- `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` pass
- the gate's other commands exit 0 (contract section 1), and last, builder only, `node autobuild/steps/tado-checks.mjs save
  TADOS18`: the full `pnpm verify` ended with exit 0 and its line `Verify: exit 0 in <s> s` is in the report

## Out of scope

- New features.

## Review

By an agent that did not see the work, on Opus at high. Which attack is missing? Try the two you think likeliest to work. No full
`pnpm verify` unless you changed product code.
