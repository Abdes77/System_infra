// The block types the portal draws: those with the audience `portal`, from the one list of
// `@erp/blocks` (QU23.14).
import { createRegistry, registerPortalBlocks } from '@erp/blocks';

export const registry = createRegistry();
registerPortalBlocks(registry);
