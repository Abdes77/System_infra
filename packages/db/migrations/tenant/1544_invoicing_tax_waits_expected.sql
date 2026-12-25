-- The total the poster was shown when the posting began to wait for the tax provider (part 15, design
-- R5; Q15.133; track T15U): the retry posts only at that total. In minor units with its currency,
-- both null when the posting named none.
alter table tenant.invoicing_tax_waits
  add column expected_total_minor bigint,
  add column expected_total_currency text,
  add constraint invoicing_tax_waits_expected_total_currency_check
    check (expected_total_currency ~ '^[A-Z]{3}$'),
  add constraint invoicing_tax_waits_expected_total_pair
    check ((expected_total_minor is null) = (expected_total_currency is null));
