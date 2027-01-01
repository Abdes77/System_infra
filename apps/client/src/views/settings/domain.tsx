// `/settings/domain`: the custom domain of the workspace; an active domain answers for the workspace.
// The page is `domain-page.tsx`, for who holds `customize` in a workspace that has the feature
// `domains.custom`. Data comes only from `api.domains.*`.
import { api } from '../../api';
import { domainPage } from './domain-page';

export const { DomainPage, loadData } = domainPage({
  feature: 'domains.custom',
  grant: 'customize',
  queryKey: ['domains'],
  api: api.domains,
  namespace: 'shell',
  prefix: 'domain',
  titleId: 'domain-title',
});
