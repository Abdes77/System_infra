STATUS: BLOCKED

The step needs two files that its `protect` list in plan.json forbids: packages/server/src/sites/serve.ts and tenant migration packages/db/migrations/tenant/3817_restore_rule_site_entries.sql.

Written by the track session; no agent ran in attempt 2. The work of attempt 1 is finished and the whole verify passed on it (autobuild/handoff/TWS8/verify-S02m.txt: exit 0, 194,287 tests), but the gate refused it for these two files and put them back. They cannot be left out:

- serve.ts: the limit of a route stands in `aroundSite`, and the ruling of 1 January 2027, 09:18 UTC, asks that its 429 is a page of the site for a person without script.
- 3817: packages/db/test/restore/rule.test.ts asks since the merge of main that `site_entries` is refused by name in `tenant_fn.rule_of_restore`.

The step was corrected once already, so `replan` does not correct it again. The chain session allowed both files and a new step TWS8S02n with this brief, these checks and this review (1 January 2027, 17:41 UTC).

Refused: the gate of attempt 1, as above.

For the chain session: nothing beyond that.
