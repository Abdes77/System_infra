// The configuration formats of docs/contracts/configuration.md §1 to §4 and §11: parsing,
// migration, layers and the rules on a stack. Browser-safe.
export { parseConfigDoc } from './document.ts';
export { isPatchEntry } from './issues.ts';
export { migrateConfigDoc } from './migrate.ts';
export { conditionFields, referencedIds, type ViewFieldRef, viewFieldRefs } from './refs.ts';
export {
  actionSchema,
  bodySchemas,
  configDocShape,
  dataSourceObjectBodySchema,
  entryHeadSchema,
  localizedTextSchema,
  pageHeadSchema,
  viewObjectBodySchema,
  workflowObjectBodySchema,
} from './schema.ts';
export { changeIssues, effectiveConfig, rolesOf, stackIssues, toSchemaView } from './stack.ts';
