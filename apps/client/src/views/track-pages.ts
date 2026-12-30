// The lazy pages that share what the shell holds, as one chunk. A chunk of its own for each of
// them made the build cut the shared modules into many small files, which made the first load
// larger (`pnpm bundle:report`). Each page stays a module of its own here, so `pageChunk` finds
// its `loadData`. The usage page stays a chunk of its own: a locked workspace opens `/billing` and
// does not download it.
export * as billing from './billing/billing-page';
export * as done from './signup/done';
export * as signup from './signup/signup';
