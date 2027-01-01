-- erp:no-transaction
-- create index concurrently (in a comment: not read)
create index concurrently orders_note_idx on orders (note);
