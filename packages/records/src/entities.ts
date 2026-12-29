// @erp/records/entities: the legal entity helpers (design part 14, D16 and 4.2). Server only.
// Not exported through `@erp/records/system` nor through the root index.
export {
  defaultEntity,
  ensureDefaultEntity,
  entitiesIn,
  getEntity,
  type LegalEntity,
  listEntities,
  lockEntitiesIn,
  lockEntityCurrency,
} from './store/entities.ts';
