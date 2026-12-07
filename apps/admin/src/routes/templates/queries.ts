// The queries of the template screens (`templates.*` of the staff API).
import { queryOptions } from '@tanstack/react-query';
import { api } from '../../api';

export const templatesQuery = () =>
  queryOptions({ queryKey: ['templates', 'list'], queryFn: () => api.templates.list() });
export const templateQuery = (templateId: string) =>
  queryOptions({
    queryKey: ['templates', 'get', templateId],
    queryFn: () => api.templates.get({ templateId }),
  });
export const templateVersionsQuery = (templateId: string) =>
  queryOptions({
    queryKey: ['templates', 'versions', templateId],
    queryFn: () => api.templates.versions({ templateId }),
  });
