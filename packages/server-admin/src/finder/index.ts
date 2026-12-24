// The staff side of lead finding (track TLFC): the place catalogue in use, the businesses taken out of
// it, and the platform's record of the changes that hold for every tenant, with undo.

export {
  activateCatalogue,
  CatalogueChangedError,
  CatalogueFilesError,
  checkCatalogueFiles,
  contentOf,
} from './catalogue.ts';
export * from './changes.ts';
export { FINDER_CHANGE_KINDS, finderChangeKind } from './kinds.ts';
export {
  addRemoval,
  type FinderRemovalRow,
  isPlaceInUse,
  listRemovals,
  type PlacePosition,
  RemovalCannotJoinError,
  RemovalExistsError,
  type RemovedPlace,
} from './removals.ts';
