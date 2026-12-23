# Review: TADT2S01, Cases first

The cases follow the brief. One expected result contradicted the spec and is corrected. Eleven cases were missing and are added. There are now 327 cases: 70 `order`, 164 `attacks`, 93 `errors`.

Changed after the full run: /home/user/System_infra/packages/server/test/advertising/platforms/tiktok/cases.ts (one comment), /home/user/System_infra/packages/server/test/advertising/platforms/tiktok/cases.test.ts, /home/user/System_infra/packages/server/test/advertising/platforms/tiktok/attacks/door.json, /home/user/System_infra/packages/server/test/advertising/platforms/tiktok/attacks/identities.json, /home/user/System_infra/packages/server/test/advertising/platforms/tiktok/attacks/transfers.json, /home/user/System_infra/packages/server/test/advertising/platforms/tiktok/errors/approval.json, /home/user/System_infra/packages/server/test/advertising/platforms/tiktok/errors/different.json, /home/user/System_infra/packages/server/test/advertising/platforms/tiktok/errors/portfolio.json, /home/user/System_infra/packages/server/test/advertising/platforms/tiktok/order/create.json, /home/user/System_infra/docs/DECISIONS.md

## Found and changed

1. **Medium, wrong expected result: 40118.** Nine cases (error-31 to error-37, error-42, error-52) gave `platform_approval` as the reason a change waits with. Q41.1519 says a verdict `wait` waits with the reason `account`; `platform_approval` is the need behind it. error-01 and error-39 already used `account`. TADT2S07 and TADT2S10 may not bend a case, so they would have been stuck. Corrected, asserted in `cases.test.ts`, one line in `docs/DECISIONS.md`.
2. **Medium, a gap at the door.** The cases put our Business Center in the query, or at a wrong place of the body, only when the right place was empty. A door that checks the right place and ignores a second mention would have passed. Added attack-155 to attack-158 (managed and connected).
3. **Medium, a gap for identities.** For a connected account only our own Business Center was refused; a stranger's had a case for managed accounts only. Added attack-161.
4. **Low, `/identity/get/` for a managed row.** "Also when `owned` answers true" was there for our Business Center only. Added `TT_USER` and `CUSTOMIZED_USER` (attack-159, attack-160).
5. **Low, swapped accounts.** The brief wants the swap for each operation. `manager.readBalance` and `managedExtras.transferRoom` had none, `managedExtras.listTransfers` only in the answer. Added attack-162 to attack-164, for TADT2S13 (it builds the manager's side of the speaker). A new test compares the swap cases with the wire's own list of operations, the two manager operations, three extras and the four `tiktokAds` operations.
6. **Low, an ad made differently.** Q41.1577 point 5 pauses an ad whose create came back different; only campaigns had a case. Added error-93.
7. **Low, order-05** did not say that the campaign found by its marker is paused. A campaign that is found running must be paused, so the case now states it.

## For later steps

- **TADT2S13:** attack-162 to attack-164 also swap the id in the built request of a read. TADM's Q41.1211 asks for this refusal. I did not run these cases against a door; if the merged door does not see the id in the balance request, that is a finding about the door.
- **TADT2S09:** no case has a budget that reads back **higher** than asked. The brief of TADT2S09 settles that only exactly the asked amount counts. The branch of TADS calls a higher one `changed_outside`; this track's spec names no code, so I added no case.
- **TADT2S15:** `waiting` with the code `rate` or `quota` is the cases' own wording. TADS's present list of wait reasons has neither. What binds is the wait and what is held.

## Checked

- Ten cases worked out from the spec before reading, then compared: a start, a start with a lost look, a start without a readable budget, a lower and a higher budget on one that raises itself, three end days with one lost, the lowest bid, a foreign Business Center, an unowned id, unseen spending at 59 and 61 minutes. All agreed.
- All 316 cases read against contract sections 4 to 6 and the listed requirements. No raise stands in front of another step or leaves after a failed or lost look. No control carries an id of T2.
- The codes in `inAnswer` against the wire's source for accounts, objects, changes, creates, figures and balances.
- The reader and its tests: each planted fault is refused with file and id, and no check was loosened. The line TADT2-5 in `docs/HUMAN_TODO.md` equals the spec's text.
- The new door cases were not run against TADH's branch; their refusals follow the brief of TADT2S06 and the builder's cases of the same kind.

## Commands, after the changes

- `tadt2-checks.mjs tests …/cases.test.ts`: exit 0, 95 tests passed
- `tadt2-checks.mjs cases --complete` (327), `free`, `types`, `contract`, `scope TADT2S01`: exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- The full `pnpm verify` was not run: contract section 1 keeps a reviewer from it. The builder's full run is older than these changes.

No frozen contract file was changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.
