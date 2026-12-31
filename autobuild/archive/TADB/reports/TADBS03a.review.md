# TADBS03a: review

No wrong expected value found. Three small gaps in the loader and in the check of the fixture files, all closed.

## Found and changed

1. **Minor, `test/fixtures.ts`.** A request body sent as bytes with a byte order mark in front passed `runFixtures`:
   `TextDecoder` drops the mark before `JSON.parse` sees it. Now it is "not JSON". Proof: "a byte order mark before the body".
2. **Minor, `test/fixtures.ts`.** The rule "Microsoft's message must stand here" looked only at `response.json`. With the same
   answer written as `text`, a fixture could leave the vendor's message out, and any message would then pass. Now `text` is read
   too, for operations and for `cases.json`. Proof: "a vendor error without its message, the answer written as text".
   No existing fixture was affected.
3. **Minor, `test/fixtures.test.ts`.** The check for real addresses missed `www.…` without `https://` and addresses with
   escaped slashes (`https:\/\/`). Both are found now, each with a proof. No existing file had one.

`test/fixtures/CORRECTIONS.md` has a row for `fixtures.ts`: `tadb-checks.mjs changed` asks for one after the step's commit.
No fixture (JSON file) was changed. No frozen contract file was changed by the step or by this review.

## Checked

- **Attempts to get past `runFixtures`:** a temporary test (deleted) took every `build`, `answer` and `error` file, confirmed that the right
  value passes, then changed it in one place at a time (member missing, added, null, other type, other text, other order): 9,345
  changed requests and answers. All were found but those that only gave a message of our own another text, which the format allows. In lists longer than 12 only the first 12 entries were changed.
- **Expected values:** read by hand against the brief, the "Settled" lists of TADBS04 and TADBS05, Q41.804 to Q41.811, Q41.822 and the research
  document: the files of the eight operations, 58 error cases, 29 change cases, 26 account cases. For the two files with 100
  rows, by script: 100 rows in each, and ids and names in step in that of `listAccounts`. The lengths in `createAccount`
  (90/91, 100/101, 35/36, 10/11, lines of 35) were counted by script.
- **Microsoft's pages** (the copies in `.tmp/ms/`, none fetched), at least one per operation: address, sent members and the name of the answer's
  member of `Accounts/Search`, `User/Query`, `Account/Query`, `Campaigns/QueryByAccountId`, `AdGroups/QueryByCampaignId`, `Ads/QueryByAdGroupId`,
  `Keywords/QueryByAdGroupId` and `Customer/Signup` (its answer too, which the builder had not compared again), and address and sent members
  of the four `QueryByIds`; the address limits; `PauseReason`; the texts of 21 codes (the fixtures shorten some). All agree with the fixtures. Every `page` a fixture names has a copy there.
- The list under `Unconfirmed:` in the builder's report matches the files with `confirmed: false` exactly.

## Left as it is

- A body that names a member twice (`{"AccountId":"1","AccountId":"2"}`) passes, because `JSON.parse` keeps the last. `JSON.stringify` cannot
  make one. Code that puts JSON together by hand would need its own test.
- For TADBS04: `errors/cases.json`, "EditorialErrors without a code", leaves the message open, as the format asks where Microsoft sends none. That
  the message still names the refused text needs a test of that step.
- `runFixtures` checks the account only when `accountOf` is passed (so the brief has it): TADBS05 and later must pass it.

## Commands after the changes

- `pnpm test packages/ads-wire-microsoft`: 4 files, 450 tests passed.
- `node autobuild/checks/tadb-checks.mjs fixtures <the eight operations>`: `tadb fixtures ok`; `scope`, `changed`, `wire`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- The full `pnpm verify` was not run again, as the brief says. Nothing under `src` was changed.
