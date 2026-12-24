// The staff side of lead finding (track TLFC): the place catalogue in use, and the platform's
// record of the changes that hold for every tenant, with undo.

export { activateCatalogue } from './catalogue.ts';
export * from './changes.ts';
export { FINDER_CHANGE_KINDS, finderChangeKind } from './kinds.ts';
