STATUS: DONE

# TADMS14a · What an answer means: making, paying in, closing

Built in lane 6 on `302290ea9` (TADMS05d). Two new files, nothing else changed, nothing committed.

## Done when

- **Every line by name; every `WireErrorClass` with both outcomes for each of the three; every reason of `not_sent`**:
  `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed/answers.test.ts` → exit 0, `Tests 67 passed (67)`.
  Groups "every class that certainly did nothing" (11 classes, three tables, making at all five platforms), "what may have happened"
  (11 classes with outcome `unknown`, and `lost`), "nothing was sent" (the seven reasons, and a build that refused).
- **A test reads the sources of the five wires**: "every code stands in the source of a wire" (without comments and `notes.ts`;
  `account_limit` must stand in Meta's). With `close_refused` misspelt in the table it fails.
- **Properties**: "what may have happened is never ready, failed or a place back"; "a transfer goes out again only when it certainly
  never did"; "what the store and the tasks demand of a line holds" (a place back only with `refused`, a reason only with `waiting`,
  a wait above 0 and at most a day with `ready`). 100 drawn answers each.
- **Attack cases**: codes `constructor`, `__proto__`, `toString`, `hasOwnProperty`, empty, a space; classes, reasons, kinds and
  outcomes nobody foresaw, also undefined; a message "not applied" beside `unknown`; a message that throws when it is read. The
  folder `attacks/` has no case for TADMS14a.
- **Planted faults** (each put into `answers.ts`, the test run, the file put back): 12 of 12 were caught. The outcome not looked at; a code
  before a class in doubt; a transfer's `conflict` as failed; a closing's `notFound` as again; `in` for `hasOwn` (class, reason); an
  unknown kind as not sent; a place back after `invalid`; `account_limit` of every platform; no cap on the wait; a code no wire has;
  the table's own object given out.
- **The plan's commands**: `tadm-checks.mjs needs tadh tadt` exit 0; `apart` exit 0 (46 files read); `contract` exit 0 (5 copies).
- **Phases** (`autobuild/steps/phases.sh`): typecheck exit 0, lint exit 0, check exit 0. The first lint run was red for three
  `fc.assert` without `await` in the new test; they are awaited now, and the runs above are from after that.
- **`scope TADMS14a`** exit 0. No `save` and no full verify, as the contract says for a lane.

## The tables

`error` counts as certain only with `outcome` `not_applied`. Everything else, `lost`, and any class, reason or kind without a line is
the first row.

| Answer | Making | Paying in | Closing |
| --- | --- | --- | --- |
| in doubt | `unknown`, read back | `unknown` | `read`, at once |
| `not_sent` | `ready` | `ready` | `again` |
| `refused` (the build) | `refused`, `platform_not_possible`, place back | `failed` | `by_hand` |
| `quota` | `waiting` `quota`, `open_by_hand`, 24 h | `failed` | `again`, next day |
| `permission`, `auth` | `waiting` `manager`, `manager_access` | `failed` | `again`, next day |
| `policy` | `refused`, task `refused`, place back | `failed` | `again`, next day |
| `rate`, `transient` | `ready` | `ready` | `again` |
| `billing` | `waiting` `billing`, `attach_billing` | `ready`, `center_empty`, 1 h | `again`, next day |
| `invalid` | `waiting` `mistake`, `our_mistake` | `failed` | `again`, next day |
| `conflict` | `unknown`, read back at once | in doubt | in doubt |
| `notFound` | in doubt | `failed` | in doubt |
| code `account_limit` (Meta) | as `quota` | | |
| code `not_supported` | as a refused build | | `by_hand` |
| code `shared_portfolio`, `payment_portfolio` | | `failed`, `portfolio` | |
| code `close_refused` | | | `again`, next day |

Waits: the time the answer names, at most 24 hours, after `rate`, `transient` and `not_sent`; when it names none, 5 minutes after
`rate`, `transient` and `platform_stopped`, 1 minute after `paced`, 1 hour after the five reasons a person has to end.

Rule 14: not searched: this is the product's own decision table, nothing generic. Used what exists: `SendAnswer`, `WireError` (`transport/`), `RequestReason`, `ListedTaskCode`, `ManagedPlatform`, `DAY_MS` and `HOUR_MS` of `managed/`; `fast-check`, which is installed.

Deviations: three, none against a type of the contract.
- The brief says the tables also answer `failed_how`; the type of contract section 7 has no such member and was kept. `failed` always means `failed_how` `answer`.
- The three tables and the waits are exported as data, beside the three functions, so that the test can read the codes they name.
- `Failed` is not exported, as in the contract.

Also changed: none

Provides: `packages/server/src/advertising/managed/answers.ts`:
- `type NotSentReason`, `type ManagerAnswer<T>` as in contract section 7
- `afterCreate(platform: ManagedPlatform, answer: Failed): { to, reason, task, waitMs, readBack, freeSlot }`
- `afterTransfer(answer: Failed): { to, task, waitMs }`; `afterClose(answer: Failed): { to, waitMs }`
- `CREATE_ANSWERS`, `TRANSFER_ANSWERS`, `CLOSE_ANSWERS`, `NOT_SENT_WAIT` (data, for tests)
- For TADMS14: `waitMs` null with `unknown` means the times of `nextLookAt`, 0 means look now. A move after `not_sent` or `refused` takes `unsent: true`; the table does not say it, the kind does. After `platform_not_possible` `accountsToOpen` runs again.
- For TADMS19b: `failed` is `failed_how` `answer`. Of a `readBalance` ask `afterTransfer` only about `billing`; another error of a read says nothing about a transfer.
- For TADMS23a: `by_hand` is only what can never work through the interface; that ten days of `again` end in the task `close_by_hand` is counted there (`close_tried_since`).

Skipped: none

Lines for docs/DECISIONS.md:
- TADMS14a: `notFound` after making an account is in doubt although the wire says `not_applied`: Q41.1223 gives it no line, and the search by marker costs a day while a second account wastes a place for good. After a transfer it is `failed` by `answer`, because Q41.1241 covers every answer that is certain.
- TADMS14a: `conflict` after a transfer is in doubt whatever the outcome says: "it exists already" can be this very transfer. After a closing `conflict` and `notFound` are read with `getAccount`: the account may be closed already.
- TADMS14a: `billing` without a portfolio after a transfer means that our Business Center has too little (Q41.1244): `ready`, task `center_empty`, again after an hour.
- TADMS14a: a time the platform or the door names counts after `rate`, `transient` and `not_sent` only, at most 24 hours; 0, a negative or a broken number counts as not named. Without one: 5 minutes after `rate`, `transient` and `platform_stopped`, 1 minute after `paced`, 1 hour after the other reasons of `not_sent`.
- TADMS14a: a closing that a build refused or that answers `not_supported` is `by_hand` at once, not after ten days: no later try can work.
- TADMS14a: a code with a line counts whatever its class, but never where the class or the outcome is in doubt.

Lines for autobuild/FINDINGS.md:
- (no number) TADMS14a (open; for TADT2's live check and TADMS19b): no page of TikTok names the code for too little money in our Business Center, and TikTok's wire never gives class `billing` for `moveBalance`. The line `billing` → `center_empty` therefore cannot be reached with the real wire yet: such a refusal will probably come as `invalid` (40002). Then no money is in doubt and the next run computes anew, but staff do not get the task `center_empty`. When the live code is known, the wire has to give it class `billing`; the table needs no change.

Verify: exit 0 in 3038 s (2560 test files, 112859 tests)
