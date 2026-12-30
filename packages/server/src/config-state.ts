// What the product tells the platform of a tenant's published configuration
// (`platform.tenant_config_state`, track T12H): the job `config.state.report` after every publish,
// and `provision` for a new workspace.
import type { VersionInfo } from '@erp/config/server';
import { configStateOf, type PlatformApi } from '@erp/db';

/** Reports `published` as what the tenant has published; null: read, and nothing is published. */
export async function reportPublished(
  platform: Pick<PlatformApi, 'tenant_config_report'>,
  tenantId: string,
  published: VersionInfo | null,
): Promise<void> {
  const { version, pins, publishedAt } = configStateOf(tenantId, published);
  await platform.tenant_config_report(
    tenantId,
    version,
    pins,
    publishedAt === null ? null : new Date(publishedAt),
  );
}
