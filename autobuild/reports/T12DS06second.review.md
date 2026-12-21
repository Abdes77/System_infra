# T12DS06 second review · the exception for a record type the publish itself creates

Independent review of the uncommitted change on top of `122870b9e` (author: the step's first reviewer).

**Verdict: I approve the exception as narrowed here.** As I found it, it had a hole (problem 1), now fixed.
Problem 2 is an older gap that weakens the whole delegation rule. It is still open and needs its own step.

## Problems found

1. **High, fixed. A type no version ever held can still hold another person's records.**
   - The exception assumed that such a type has no record. But a member with `config.publish` can switch on
     "Live actions" in the preview (`x-config-preview: live`, configuration.md §8.3) and write records of a
     type only the draft has. Those records stay when the draft is discarded.
   - Another publisher with `config.edit.data` could then draft the type again under its id and publish a
     role that reads them. The new API test showed this on both storages: 200 where 422 was expected.
   - **Change:** a type counts as new only when, in addition, nobody but the acting user ever wrote a record
     of it. The new `typesWrittenByOthers` (`packages/records/src/store/history.ts`) reads this from
     `tenant.record_versions` in the write's transaction. Every store write leaves a row there and the app
     roles cannot remove one, so deleted records count too. A write without a user counts as somebody else's.
   - A publisher's own trial records do not count, so trying a new type in the preview and then publishing
     it still works.
   - **Cost:** when two members both wrote trial records of an unpublished type, only staff can publish the
     roles on it, or the type is made again.
   - Contract §7.3 and §7.14, the code comments and DECISIONS now say this. §7.14 also says that `export`
     follows `read` and that no other named action is opened.

2. **High, not changed (older, outside this step). The preview goes round the delegation rule.**
   - A member with `config.edit.roles` and `config.publish` can widen their own role in the draft and send
     `x-config-preview: 1`. The preview then answers with the draft's roles.
   - I tried it: `records.list` on a type they may not read is 403 without the header and 200 with `1` or
     `live`. I did not try a write, but §8.3 says `live` allows it.
   - It comes from the frozen §8.3 (T04S03), written before the delegation rule existed. It is recorded in
     DECISIONS for a later step.

3. **Low, fixed (missing tests).** `neverHeld` had no test for an id held only in an earlier version, only in
   a template layer no longer pinned, or before a move between the storages.

## The questions asked

- **Data under the same id.** These cases are judged strictly: a type removed and added again, rolled back,
  held by a template or an upgrade layer, held before a storage move, or stored in a table of its own. A
  tenant restore puts records, their history and the versions back together. Import, inbox, workflows and
  the portal write through the record store, so problem 1's check sees their records.
- **Reaching existing types.** Only the new type's own rules are opened. A `via` rule on an existing type
  still needs the publisher's own equal rule. A computed field or rollup is hidden from a reader who may not
  see its inputs (`effectivePolicy`). A role that mixes in an existing type or a grant is refused.
- **Workflows.** `run_as_exceeds` does not use the exception and stays strict.
- **`neverHeld`.** It names the tenant in every query and runs under the state row's lock, so no other
  publish can slip in. A missing template layer throws and refuses the publish. It also reads an id of
  another kind as held.
- **The grant.** `config.edit.data` is right: it is the grant that adding a record type needs, and it is
  asked per held role, so another role's tag rules are not lost. A publisher with that grant can still give
  their own role access to a type a colleague drafted, as the first review says, but no longer when the
  colleague wrote records in it.
- **The two existing tests.** `access-scopes.test.ts` is identical to its text before the step. In
  `workflows/permissions.test.ts` the draft-only type case is back to its original expectation, and the
  other cases still list `exceeds_own_rights`. Neither is loosened.

## Files changed by this review

- Code: `packages/records/src/store/history.ts`, `packages/records/src/index.ts`,
  `packages/server/src/procedures/builder.ts`; comments only in `packages/config/src/delegation-check.ts`
  and `packages/config/src/server/contract.ts`.
- Tests: new `packages/config/test/server/never-held.test.ts` and
  `packages/records/test/history/types-written-by-others.test.ts`; one case added to
  `packages/server/test/procedures/publish-delegation.test.ts`.
- `docs/DECISIONS.md`: two lines and one CONTRACT line at the end.

## Changed frozen files

- `/home/user/System_infra/docs/contracts/configuration.md` (§7.3, §7.14; sha256 `ce27aee5…`)
- `/home/user/System_infra/tools/contract-frozen.json` (the manifest, written by `record.mjs`)
- No frozen test changed.

The CONTRACT line's `review:` member names this report (renamed from `T12DS06.second.review.md`
by the orchestrator, because `tools/checks/frozen.mjs` refuses a file name with a second dot).

## Commands run

- `pnpm typecheck` and `pnpm lint`: ok. `pnpm check`: ok (rerun after the last DECISIONS edit).
- Vitest: all of `packages/config/test`, `packages/server/test/workflows` and
  `packages/server/test/permissions`, `packages/records/test/history`, `publish-delegation`,
  `access-scopes`, `builder` and `packages/server-admin/test/overrides/publish-check.test.ts`: 95 files,
  1,770 passed, 2 skipped, 0 failed.
- Ten deliberate breaks, one at a time, each made at least one test fail: each of the three sources of
  `neverHeld` dropped, `neverHeld` ignored, other people's records ignored, `config.edit.data` not asked,
  table storage accepted, live types accepted, tag rules dropped, the exception removed.
- `pnpm test:e2e e2e/builder-schema.spec.ts`: 2 passed.
- Not run: the whole `pnpm verify` (as instructed) and the other browser tests.
