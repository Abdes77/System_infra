// The reads of the legal-entities page, in the app's query client (where the page's `loadData` puts
// them).
import { api } from '../../../api';

export const ENTITIES_KEY = ['money', 'entities'] as const;

export const entitiesQuery = () => ({
  queryKey: ENTITIES_KEY,
  queryFn: () => api.money.entities.list(),
});

export type EntityList = Awaited<ReturnType<typeof api.money.entities.list>>;
export type LegalEntity = EntityList['entities'][number];
