// What strangers send to a website (track TWS8; autobuild/SPEC.md "What a stranger sends is stored
// first"): the functions other tracks call. The table and its rules are those of store.ts.
export { ENTRY_MAX, type EntryAnswer, EntryError, type EntryPerson } from './answers.ts';
export { formRoutes } from './form.ts';
export { closeEntry, type EntryInput, releaseEntry, storeEntry } from './store.ts';
