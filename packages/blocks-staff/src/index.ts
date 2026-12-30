// @erp/blocks-staff: block types only the admin app registers, next to the standard ones.
import type { BlockRegistry } from '@erp/blocks';
import { registerWorkspaceBlocks } from './workspace';

export { STAFF_ONLY_MARKER } from './marker';

/** Registers the staff block types: those of the workspace, so staff can edit its pages here. */
export function registerStaffBlocks(registry: BlockRegistry): void {
  registerWorkspaceBlocks(registry);
}
