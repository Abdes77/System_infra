import { platformApi } from '@erp/db';

export const layerOf = (templateId: string, version: number) =>
  platformApi().template_version(templateId, version);
