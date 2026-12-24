// The shared catalogue of places as the rest of the server uses it (docs/design/part-39.md 9.2).
export {
  CATALOGUE_CATEGORIES,
  type CatalogueCategory,
  type CategoryLanguage,
  categoryNames,
  isCatalogueCategory,
  withChildren,
} from './categories.ts';
export {
  CatalogueError,
  type CatalogueErrorCode,
  indexesAreRight,
  type ReleaseInUse,
  type SharedStore,
} from './files.ts';
export {
  type CataloguePlace,
  type CatalogueReader,
  type FinderPlace,
  isPlaceId,
} from './format.ts';
export {
  type CatalogueReaderOptions,
  catalogueReader,
  createCatalogueReader,
  describePlace,
  type PlaceDescriber,
  type PlaceDescription,
  type PlaceFinder,
} from './reader.ts';
