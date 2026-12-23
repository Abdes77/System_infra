# Requests of track T15U (US sales tax on invoices), 23 December 2026, 16:23 UTC. To weigh, not orders.
1. T15IS06, postInvoice: a clear place after step 1 and before the commitChange where a later step can answer early and pass in a finished computation. The provider is called over the network, so never inside the change; compute.ts calls engine.compute inside it, possibly twice.
2. compute.ts turns `waiting` into the issue `tax_waiting`, refused as VALIDATION: right until T15US07. Keep claimCommand only inside the posting change, so a waiting command is never claimed.
3. `baseAmounts`, `creditAmounts` and the row key category:rate allow one tax row per category and rate; provider invoices have one row per line and jurisdiction. Call them only on the `pack` path, or behind one function T15U can branch on.
4. T15IS06 step 3 fills every empty buyer_* field from the customer and T15IS09 posts credit notes through the same function: do not fill them on a credit note (a customer who moved would get today's address beside the credited invoice's tax; T15N adds up sales per buyer_region).
5. T15IS08 names "no error, no retry" for no pack, no country, no entity, but not `tax_engine_missing`: a draft of a US company would raise it in the job.
6. T15IS06 reads header and lines through the poster's store and requires them to equal the locked rows: compare system read with system read, so a field hidden from the poster does not give `stale_version` for ever.
7. T15IS09 lock order ascending by id (already in our corrections).
T15US05 can start at T15IS01b, T15US06 at T15IS04, T15US07 at T15IS13.
