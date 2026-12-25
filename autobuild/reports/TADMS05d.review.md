# TADMS05d · Review

No fault in the two migrations, nothing in them was changed. One test proved less than it said and is mended. Five things the table cannot say for the
later steps are listed under "For later steps".

No frozen contract file changed, nothing was copied, no package was added.

## Found and mended

1. **Low: the attack case "the client role reads no new column" could not fail for one column.** `erp_client` has no right on the schema `platform`, so
   every read is refused there, and a grant on a single column changed nothing in `ads-daily-look.test.ts`. It now asks for the right on each column
   itself (`has_column_privilege`). Red with `grant select (accepted_note) … to erp_client`, green without. The frozen `client-role.test.ts` caught that
   grant before too, so there was no hole in the gate.

Changed: packages/db/test/ads-daily-look.test.ts

## The questions

(a) Columns for the later free steps: every column and value that TADMS16d, 18d, 20d, 20e, 25a, 25b and 26a name is there, and no check refuses one that
they must write. All snake_case names in the briefs of the track and in the spec of TADM2 were also held against the migrations by a script: no column is
missing. The 21 readings of 18d fit in 4 KiB in their longest form; the 11 codes of `InvoiceWhy` fit the form and the limit of 20. What a writer has to
decide itself before the write stands under "For later steps", 1 to 5.

(b) `outside` needs `sent_at`: right to refuse. The only planned writer is `insertRow` of 18d, used by 20d and 20c; it has the entry, whose `at` is never
missing (the wire refuses a list with an entry without a readable time). Settling such a row (20d, 27) does not touch `sent_at`. No writer makes an
`outside` row without an entry: `transaction_id` was demanded before.

(c) Signs of `net_minor`: right for money in, money back, tax on top (59.50 went, 50.00 arrived) and tax inside (50.00 went, less arrived); 0, the other
sign and more than `moved_minor` are refused in both directions. The wire rounds both amounts the same way, so rounding cannot turn them round.

(d) No row is quoted to the client role: tried as `erp_client` with a note in the refused row of `ads_deposits`: the error names the check and has no
detail, because row security is on. No function of `erp_client` writes `ads_invoice_lines`. Of the functions in 4123 that write `ads_slots` or the
settings, each input that a check of the table could refuse is refused before the write.

(e) Compared with the old files: no check, comment or grant was lost or loosened. Two old checks demand more than before
(`identity_absent`, `compared_check`); `-- The staff user.` was replaced by a longer comment. All old constraint names stand.

(f) The lock file: three lines, in the right place and in the form of the entry of `@erp/ads-text`; `pnpm install --frozen-lockfile --offline
--lockfile-only` accepts it and leaves it as it is.

Agreed with the builder: `ok` true beside a code in `why` is not refused, because the plan does not say whether `not_booked` alone makes a line wrong.
Also not refused: `ok` false without a code. The rule (25a) has to prove both.

## For later steps

1. **TADMS18d, 20d: an entry whose amount without tax is 0** (only tax moved; the wire lets it pass) cannot be written as it is: `delta_minor` is never 0.
   **One whose amount without tax is larger than the whole** is refused by `ads_deposits_net_range`, one with a whole of 0 by `moved_sign`. Any of them,
   written as `net_minor` = the entry's `deltaMinor`, fails the whole list at every read. Decide it before the write: the table takes `delta_minor` = the
   whole amount and `net_minor` null.
2. **TADMS19b: at most 4 deposits in a day.** An `outside` row now has a `sent_at` and is `done`: leave `outside` and `loss` out of the count.
3. **TADMS25b: another currency.** The line has one `currency`. Counted or booked amounts in another one must not go into `counted_minor` or
   `ledger_minor`: null, with the code `currency` in `why`. No check can see that.
4. **TADMS25b: a line that is replaced** must set `accepted_by`, `accepted_at` and `accepted_note` to null, unless what was accepted is unchanged. The
   table keeps an old acceptance beside new amounts.
5. **TADMS16d: asked once.** `identity_asked_at` is cleared when a Page is replaced (contract section 6, point 18), so a customer who names Page A, then B,
   then A again in one round makes us ask A's owner twice, and no column remembers it. Setting the same Page again should at least change nothing.

## Checked

Planted faults, each taken out again; both files are byte for byte as before, and the databases of the lane were made anew from them:

- **Loosened, 13 checks in one round, each one named by a failing case:** `net_found` without `transaction_id`; `net_range` letting 0 in, and one unit too
  much back; `outside_dated` for done rows only; `identity_absent` without `identity_looked_at`; `looks_finite` for one column only; `readings` of 4,097
  bytes; a reading of 0.5; a fee one above the invoice; `counted_minor` without a comparison; 21 codes; an endless `accepted_at`; an empty note;
  version 0.
- **Tightened, 9 in one round:** `net_range` by one at each end, `identity_absent` with `look_asked_at`, `readings` of 4,096 bytes, a wrong default of
  `readings` and of `version`, and the note counted in bytes were named by a failing case. A fee equal to the invoice and 20 codes were not seen by
  themselves: they stand in the same test as the note, which failed first.
- **`beginAgain`:** `look_asked_at` cleared: 2 tests red; `identity_looked_at` kept as well: 4 red.
- **Types:** `ads_watch_next` back to `string`: typecheck red at both cases.
- **A right on one column for `erp_client`:** see 1.

Not done again: the comparison of an empty database with one migrated from `main` (nothing in the migrations changed since the builder's), all of
`packages/db/test`, and the planted fault in the rule of imports.

Ran: `rebuild.sh` (5 times, exit 0, the last with the files as they stand); `phases.sh`: typecheck, lint and check exit 0; `ads-managed-tables`, `ads-daily-look`, `client-role` (both), `tenant-tables`, `request`, `free-half`, `client-functions` and the folder `export-delete`: 319 of 320 green, one test of `export-delete.test.ts` over its limit of 5 s under load, that file alone: exit 0; `pnpm db:migrate --target test` once more: exit 0; `needs tadh tadk`, `apart`, `contract`, `scope TADMS05d`: ok; `pnpm kpi:k1 --gate`: 0 leaks in 3,912 cases, 134 of 134 tenant tables; the lock file check; the refused insert as `erp_client`.
Read: 4120 and 4123 whole; the tables of 4121 and the checks of 4122 and 4126; the whole diff; the briefs TADMS05d, 16d, 18d, 20d, 20e, 25a, 25b, 26a, 26c whole, 16e and 19b in part; the contract, sections 3 to 5, points 6.10, 6.13, 6.14, 6.16 to 6.18, 6.22, 6.27, 6.29 to 6.31, 6.33, 6.34, 6.36, 6.37 and the parts of section 7 about deposits, invoices, identities and views; Q41.1201, 1202, 1230 to 1232, 1234, 1262; the spec of TADM2 where it names invoices; `deposit-match.ts`; `transactions.ts` of TikTok's wire and its research note; `request.ts` in the diff.
