# Batch writes (T15DS08b), prepared and never run

`t15i-side-batch-T15DS08b.patch` applies to my tree after T15IS15. It needs `writeSystemRows`, so it does not even typecheck before the merge of 6694df5e0. It is to be split into the patches of the steps that own the files.

- `recalc.ts`, `post.ts`: the loop over the lines is one `writeSystemRows` call.
- `post.ts`, credit draft: its lines already went in one `insertSystemRows` call, so only `service_place` is added to what is copied. Without that field in the template nothing is copied.
- `compute.ts`: a rate `numeric(7,4)` cannot hold is `out_of_range` on its line, before any write. Our own engine already refuses a rate above 100; this is for another engine. The base amounts and the exchange rate were already checked.
- Tests: that rate in `compute`, in the job and in a posting, the last two with one such line among 1,000.
- To do after the merge: run it, the 1,000-line times, and a test that a credit note copies `service_place`.
